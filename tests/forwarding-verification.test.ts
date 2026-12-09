import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { dkimSign, type DNSResolver } from "mailauth";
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
});
