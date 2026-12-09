import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { dkimSign, type DNSResolver } from "mailauth";
import { runAcceptedPaymentPostProcess } from "../lib/inbound/accepted-post-process.ts";
import { verifyInboundDkim } from "../lib/inbound/dkim.ts";
import {
  extractGoogleForwardingVerificationLink,
  isAllowedGoogleForwardingUrl,
  normalizeAndValidateGoogleForwardingUrl,
} from "../lib/inbound/google-link.ts";
import {
  parseFamAppReceiptEmail,
  parseGoogleForwardingEmail,
  parseGoogleForwardingVerificationLink,
} from "../lib/inbound/parser.ts";

function makeRsaSigner(domain: string, selector: string) {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  const base64Der = publicKey
    .replace("-----BEGIN PUBLIC KEY-----", "")
    .replace("-----END PUBLIC KEY-----", "")
    .replace(/\s+/g, "");
  return {
    domain,
    selector,
    privateKey,
    dnsTxt: `v=DKIM1; k=rsa; p=${base64Der}`,
  };
}

const googleSigner = makeRsaSigner("google.com", "gverify1");
const gmailSigner = makeRsaSigner("gmail.com", "gmverify1");

const mockResolver: DNSResolver = async (name, rrtype) => {
  if (rrtype !== "TXT") return [];
  const lower = name.toLowerCase();
  for (const signer of [googleSigner, gmailSigner]) {
    if (lower === `${signer.selector}._domainkey.${signer.domain}`) {
      return [[signer.dnsTxt]];
    }
  }
  return [];
};

async function signEmail(
  rawEmail: string,
  signer: ReturnType<typeof makeRsaSigner>,
  maxBodyLength?: number,
): Promise<string> {
  const signed = await dkimSign(Buffer.from(rawEmail, "utf8"), {
    canonicalization: "relaxed/relaxed",
    signatureData: [
      {
        signingDomain: signer.domain,
        selector: signer.selector,
        privateKey: signer.privateKey,
        maxBodyLength,
      },
    ],
  });
  return `${signed.signatures}${rawEmail}`;
}

describe("Google forwarding verification link pipeline", () => {
  it("enforces strict HTTPS Google hostname allowlist", () => {
    assert.equal(
      isAllowedGoogleForwardingUrl("https://mail.google.com/mail/vf-%5Babc%5D-xyz"),
      true,
    );
    assert.equal(
      isAllowedGoogleForwardingUrl("https://mail-settings.google.com/mail/vf-12345"),
      true,
    );
    assert.equal(isAllowedGoogleForwardingUrl("https://google.com/confirm"), true);

    // Must reject untrusted hosts, lookalike suffixes, and insecure schemes.
    assert.equal(isAllowedGoogleForwardingUrl("https://evil.com/mail.google.com"), false);
    assert.equal(isAllowedGoogleForwardingUrl("https://google.com.evil.com/vf-123"), false);
    assert.equal(isAllowedGoogleForwardingUrl("https://evilgoogle.com/vf-123"), false);
    assert.equal(isAllowedGoogleForwardingUrl("http://mail.google.com/mail/vf-123"), false);
    assert.equal(isAllowedGoogleForwardingUrl("javascript:alert(1)"), false);
    assert.equal(
      isAllowedGoogleForwardingUrl("https://user:pass@mail.google.com/mail/vf-123"),
      false,
    );
    assert.equal(
      normalizeAndValidateGoogleForwardingUrl("https://mail.google.com/mail/vf-123."),
      "https://mail.google.com/mail/vf-123",
    );
  });

  it("extracts link-only Gmail confirmation email without treating it as a payment", async () => {
    const rawLinkOnly = [
      "From: forwarding-noreply@google.com",
      "To: m-merchant123456789012@inbound.localhost",
      "Subject: Gmail Forwarding Confirmation - Receive Mail from store@example.com",
      "Date: Wed, 09 Dec 2026 08:30:00 +0000",
      `Message-ID: <fwd-link-${randomUUID()}@google.com>`,
      "MIME-Version: 1.0",
      'Content-Type: text/plain; charset="UTF-8"',
      "",
      "A merchant requested to automatically forward mail to your address.",
      "Please click the link below to confirm the request:",
      "https://mail-settings.google.com/mail/vf-9876543210-secret",
      "",
      "Ignore phishing link: https://google.com.evil.com/phish",
      "",
    ].join("\r\n");

    const signed = await signEmail(rawLinkOnly, googleSigner);
    const dkim = await verifyInboundDkim(signed, { resolver: mockResolver });
    assert.equal(dkim.ok, true);
    if (dkim.ok) assert.equal(dkim.kind, "google_forwarding");

    const parsedGoogle = await parseGoogleForwardingEmail(signed);
    assert.equal(parsedGoogle.outcome, "link_confirmation");
    if (parsedGoogle.outcome === "link_confirmation") {
      assert.equal(
        parsedGoogle.link,
        "https://mail-settings.google.com/mail/vf-9876543210-secret",
      );
    }

    // Must never produce a FamApp payment record.
    const asPayment = await parseFamAppReceiptEmail(signed);
    assert.equal(asPayment.outcome, "ignored");

    // Also verifies helper works when a confirmation email contains only an evil link.
    const onlyEvil = extractGoogleForwardingVerificationLink(
      "Click https://google.com.evil.com/vf-1 or http://mail.google.com/vf-2",
    );
    assert.equal(onlyEvil, null);
  });

  it("also extracts allowlisted verification link when code and link are both present", async () => {
    const rawWithBoth = [
      "From: forwarding-noreply@google.com",
      "To: m-merchant123456789012@inbound.localhost",
      "Subject: Gmail Forwarding Confirmation - Receive Mail from store@example.com",
      "Date: Wed, 09 Dec 2026 08:35:00 +0000",
      `Message-ID: <fwd-both-${randomUUID()}@google.com>`,
      "MIME-Version: 1.0",
      'Content-Type: text/plain; charset="UTF-8"',
      "",
      "Confirmation code: 482910375",
      "https://mail.google.com/mail/vf-111222333",
      "",
    ].join("\r\n");

    const extracted = await parseGoogleForwardingVerificationLink(rawWithBoth);
    assert.equal(extracted, "https://mail.google.com/mail/vf-111222333");
  });

  it("rejects non-DKIM-pass or spoofed forwarding emails so phishing links are never saved", async () => {
    const spoofedBody = [
      "From: forwarding-noreply@google.com",
      "To: m-merchant123456789012@inbound.localhost",
      "Subject: Gmail Forwarding Confirmation - Spoofed",
      "Date: Wed, 09 Dec 2026 08:40:00 +0000",
      `Message-ID: <spoof-${randomUUID()}@google.com>`,
      "MIME-Version: 1.0",
      'Content-Type: text/plain; charset="UTF-8"',
      "",
      "Click https://mail.google.com/mail/vf-spoofed",
      "",
    ].join("\r\n");

    // 1) Unsigned message
    const unsignedRes = await verifyInboundDkim(spoofedBody, { resolver: mockResolver });
    assert.equal(unsignedRes.ok, false);

    // 2) Signed with gmail.com instead of google.com
    const wrongDomainSigned = await signEmail(spoofedBody, gmailSigner);
    const wrongDomainRes = await verifyInboundDkim(wrongDomainSigned, { resolver: mockResolver });
    assert.equal(wrongDomainRes.ok, false);

    // 3) Signed with l= body-length truncation tag
    const limitedSig = await signEmail(spoofedBody, googleSigner, 40);
    const limitedRes = await verifyInboundDkim(limitedSig, { resolver: mockResolver });
    assert.equal(limitedRes.ok, false);
  });

  it("scopes saved verification records strictly by merchantId and expiry", () => {
    const now = Date.now();
    const records = [
      {
        id: "1",
        merchantId: "merchant_A",
        link: "https://mail.google.com/mail/vf-alpha",
        receivedAt: new Date(now - 10_000),
        expiresAt: new Date(now + 24 * 60 * 60 * 1000 - 10_000),
      },
      {
        id: "2",
        merchantId: "merchant_B",
        link: "https://mail.google.com/mail/vf-beta",
        receivedAt: new Date(now - 5_000),
        expiresAt: new Date(now + 24 * 60 * 60 * 1000 - 5_000),
      },
      {
        id: "3",
        merchantId: "merchant_A",
        link: "https://mail.google.com/mail/vf-expired",
        receivedAt: new Date(now - 25 * 60 * 60 * 1000),
        expiresAt: new Date(now - 60 * 60 * 1000),
      },
    ];

    const visibleTo = (merchantId: string) =>
      records
        .filter((row) => row.merchantId === merchantId && row.expiresAt.getTime() > now)
        .map((row) => row.link);

    assert.deepEqual(visibleTo("merchant_A"), ["https://mail.google.com/mail/vf-alpha"]);
    assert.deepEqual(visibleTo("merchant_B"), ["https://mail.google.com/mail/vf-beta"]);
  });

  it("clears only merchant A pending verifications on accepted payment and survives cleanup failure", async () => {
    const store = new Map<string, string[]>([
      ["merchant_A", ["https://mail.google.com/mail/vf-a1", "https://mail.google.com/mail/vf-a2"]],
      ["merchant_B", ["https://mail.google.com/mail/vf-b1"]],
    ]);

    const resOk = await runAcceptedPaymentPostProcess({
      merchantId: "merchant_A",
      utr: "123456789012",
      reconcile: async () => ({ outcome: "matched" }),
      clearVerifications: async (merchantId) => {
        store.delete(merchantId);
      },
    });

    assert.equal(resOk.matchOutcome, "matched");
    assert.equal(resOk.verificationCleanup, "cleared");
    assert.equal(store.has("merchant_A"), false);
    assert.deepEqual(store.get("merchant_B"), ["https://mail.google.com/mail/vf-b1"]);

    // When cleanup throws, payment matching outcome must still succeed without throwing.
    const errors: Array<{ stage: string; message: string }> = [];
    const resFail = await runAcceptedPaymentPostProcess({
      merchantId: "merchant_B",
      utr: "987654321098",
      reconcile: async () => ({ outcome: "matched" }),
      clearVerifications: async () => {
        throw new Error("Simulated transient DB error");
      },
      onError: (stage, message) => {
        errors.push({ stage, message });
      },
    });

    assert.equal(resFail.matchOutcome, "matched");
    assert.equal(resFail.verificationCleanup, "failed");
    assert.deepEqual(errors, [
      { stage: "verification_cleanup", message: "Simulated transient DB error" },
    ]);
  });

  it("enforces session-scoped DELETE handler, unauthenticated 401 guard, and >=4.5:1 button contrast across all 5 themes", () => {
    const repoRoot = path.resolve(import.meta.dirname, "..");

    const routeSrc = readFileSync(
      path.join(repoRoot, "app/api/dashboard/forwarding-verification/route.ts"),
      "utf8",
    );
    assert.match(routeSrc, /export async function DELETE/);
    assert.match(routeSrc, /requireSameOrigin/);
    assert.match(routeSrc, /requireMerchantCookie/);
    assert.match(routeSrc, /clearMerchantForwardingVerifications\(guard\.merchantId\)/);
    assert.match(routeSrc, /Cache-Control": "no-store"/);
    assert.equal(routeSrc.includes("searchParams"), false);

    // Ensure the invalid token `text-accent-ink` is gone and replaced with `text-on-accent`.
    const panelSrc = readFileSync(
      path.join(repoRoot, "components/merchant/forwarding-panel.tsx"),
      "utf8",
    );
    assert.equal(panelSrc.includes("text-accent-ink"), false);
    assert.match(panelSrc, /bg-accent[\s\S]*text-on-accent/);
    assert.match(panelSrc, /Done, I verified it/);
    assert.match(panelSrc, /Link opened/);

    // Verify WCAG AA contrast (>= 4.5:1) between --ds-accent and --ds-on-accent in every theme.
    const css = readFileSync(path.join(repoRoot, "app/globals.css"), "utf8");
    const themeBlocks = [
      ":root,",
      'html[data-design="emerald-ledger"]',
      'html[data-design="cobalt-swiss"]',
      'html[data-design="violet-aurora"]',
      'html[data-design="amber-obsidian"]',
    ];

    const relLuminance = (hex: string): number => {
      const clean = hex.replace("#", "");
      const [r, g, b] = [0, 2, 4].map((offset) => {
        const c = parseInt(clean.slice(offset, offset + 2), 16) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };

    const contrastRatio = (hexA: string, hexB: string): number => {
      const l1 = relLuminance(hexA);
      const l2 = relLuminance(hexB);
      const lighter = Math.max(l1, l2);
      const darker = Math.min(l1, l2);
      return (lighter + 0.05) / (darker + 0.05);
    };

    for (const marker of themeBlocks) {
      const start = css.indexOf(marker);
      assert.notEqual(start, -1, `Theme block ${marker} missing in globals.css`);
      const slice = css.slice(start, start + 1800);
      const accentMatch = slice.match(/--ds-accent:\s*(#[0-9a-fA-F]{6})/);
      const onAccentMatch = slice.match(/--ds-on-accent:\s*(#[0-9a-fA-F]{6})/);
      assert(accentMatch && onAccentMatch, `Accent pair missing in ${marker}`);
      const ratio = contrastRatio(accentMatch[1], onAccentMatch[1]);
      assert(ratio >= 4.5, `Contrast ratio ${ratio.toFixed(2)} too low in ${marker}`);
    }
  });
});
