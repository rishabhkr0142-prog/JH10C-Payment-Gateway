import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { dkimSign, type DNSResolver } from "mailauth";
import { verifyInboundDkim } from "../lib/inbound/dkim.ts";
import {
  parseFamAppReceiptEmail,
  parseGoogleForwardingEmail,
  parseIstBodyTimeMs,
} from "../lib/inbound/parser.ts";

interface EphemeralSigner {
  domain: string;
  selector: string;
  privateKey: string;
  dnsTxt: string;
}

function makeRsaSigner(domain: string, selector: string): EphemeralSigner {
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

const famSigner = makeRsaSigner("famapp.in", "sel1");
const sesSigner = makeRsaSigner("amazonses.com", "ses1");
const googleSigner = makeRsaSigner("google.com", "g1");
const gmailSigner = makeRsaSigner("gmail.com", "gm1");

const mockDnsResolver: DNSResolver = async (name, rrtype) => {
  if (rrtype !== "TXT") return [];
  const lower = name.toLowerCase();
  const signers = [famSigner, sesSigner, googleSigner, gmailSigner];
  for (const signer of signers) {
    if (lower === `${signer.selector}._domainkey.${signer.domain}`) {
      return [[signer.dnsTxt]];
    }
  }
  return [];
};

function buildRawFamEmail(options: {
  from?: string;
  subject?: string;
  dateHeader?: string;
  messageId?: string;
  plainText?: string;
  html?: string | null;
  extraHeaders?: string[];
  omitPlain?: boolean;
}): string {
  const from = options.from ?? "FamApp <no-reply@famapp.in>";
  const subject = options.subject ?? "You received ₹1.0 in your FamX account";
  const dateHeader = options.dateHeader ?? "Tue, 08 Dec 2026 12:56:15 +0000";
  const messageId = options.messageId ?? `<msg-${randomUUID()}@famapp.in>`;
  const plainText =
    options.plainText ??
    "Hey Synthetic Merchant, You have successfully received ₹1.0 from Synthetic Payer at 06:26 PM IST, 08 December 2026 with transaction id FMPIB7153921207. Your updated balance is ₹99.50. UTR: 999900001111. If this was not done by you, report this transaction at support@famapp.in";

  const lines = [
    ...(options.extraHeaders ?? []),
    `From: ${from}`,
    "To: m-testinbox1234567890@inbound.localhost",
    `Subject: ${subject}`,
    `Date: ${dateHeader}`,
    `Message-ID: ${messageId}`,
    "MIME-Version: 1.0",
  ];

  if (options.omitPlain) {
    lines.push('Content-Type: text/html; charset="UTF-8"', "", options.html ?? "<p>HTML only</p>");
    return lines.join("\r\n");
  }

  if (options.html !== null) {
    const boundary = "----=_Part_Synthetic_1234";
    const htmlPart = options.html ?? `<html><body><p>${plainText}</p></body></html>`;
    lines.push(
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      "",
      `--${boundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      "",
      plainText,
      "",
      `--${boundary}`,
      'Content-Type: text/html; charset="UTF-8"',
      "",
      htmlPart,
      "",
      `--${boundary}--`,
      "",
    );
    return lines.join("\r\n");
  }

  lines.push('Content-Type: text/plain; charset="UTF-8"', "", plainText, "");
  return lines.join("\r\n");
}

async function signWith(
  rawEmail: string,
  signer: EphemeralSigner,
  opts?: { headerList?: string[]; maxBodyLength?: number },
): Promise<string> {
  const signed = await dkimSign(Buffer.from(rawEmail, "utf8"), {
    canonicalization: "relaxed/relaxed",
    signatureData: [
      {
        signingDomain: signer.domain,
        selector: signer.selector,
        privateKey: signer.privateKey,
        headerList: opts?.headerList,
        maxBodyLength: opts?.maxBodyLength,
      },
    ],
  });
  return `${signed.signatures}${rawEmail}`;
}

describe("Stage 3 FamApp receipt parser & DKIM verifier (synthetic)", () => {
  it('parses amounts "1", "1.0", "1.00", and "1,234.5" as exact integer paise', async () => {
    const cases = [
      { raw: "1", expectedPaise: 100 },
      { raw: "1.0", expectedPaise: 100 },
      { raw: "1.00", expectedPaise: 100 },
      { raw: "1,234.5", expectedPaise: 123450 },
    ];

    for (const c of cases) {
      const eml = buildRawFamEmail({
        subject: `You received ₹${c.raw} in your FamX account`,
        plainText: `Hey Synthetic Receiver, You have successfully received ₹${c.raw} from Synthetic Payer at 06:26 PM IST, 08 December 2026 with transaction id FMPIB7153921207. Your updated balance is ₹500.00. UTR: 999900001111.`,
      });

      const signed = await signWith(await signWith(eml, famSigner), sesSigner);
      const dkim = await verifyInboundDkim(signed, { resolver: mockDnsResolver });
      assert.equal(dkim.ok, true);
      if (dkim.ok) assert.equal(dkim.kind, "famapp");

      const parsed = await parseFamAppReceiptEmail(signed);
      assert.equal(parsed.outcome, "accepted");
      if (parsed.outcome === "accepted") {
        assert.equal(parsed.payment.amountPaise, c.expectedPaise);
        assert.equal(parsed.payment.utr, "999900001111");
        assert.equal(parsed.payment.famTransactionId, "FMPIB7153921207");
        assert.equal(parsed.payment.timeMismatch, false);
        assert.equal(parsed.payment.paymentTimeUtc, "2026-12-08T12:56:15.000Z");
        // Ensure zero PII / balance fields leaked into parsed output
        assert.equal("balance" in parsed.payment, false);
        assert.equal("payerName" in parsed.payment, false);
        assert.equal("html" in parsed.payment, false);
      }
    }
  });

  it("rejects missing UTR, non-12-digit UTR, and two different UTRs as malformed", async () => {
    const noUtr = buildRawFamEmail({
      plainText:
        "Hey Synthetic Receiver, You have successfully received ₹1.00 from Synthetic Payer at 06:26 PM IST, 08 December 2026 with transaction id FMPIB7153921207. Your updated balance is ₹1.09.",
    });
    const twoUtrs = buildRawFamEmail({
      plainText:
        "Hey Synthetic Receiver, You have successfully received ₹1.00 from Synthetic Payer at 06:26 PM IST, 08 December 2026 with transaction id FMPIB7153921207. Your updated balance is ₹1.09. UTR: 999900001111 UTR: 888800002222.",
    });
    const thirteenDigits = buildRawFamEmail({
      plainText:
        "Hey Synthetic Receiver, You have successfully received ₹1.00 from Synthetic Payer at 06:26 PM IST, 08 December 2026 with transaction id FMPIB7153921207. Your updated balance is ₹1.09. UTR: 9999000011119.",
    });

    for (const eml of [noUtr, twoUtrs, thirteenDigits]) {
      const res = await parseFamAppReceiptEmail(eml);
      assert.equal(res.outcome, "rejected");
      if (res.outcome === "rejected") {
        assert.equal(res.reason, "missing_or_ambiguous_utr");
      }
    }
  });

  it("rejects subject and body amount mismatch as malformed", async () => {
    const mismatch = buildRawFamEmail({
      subject: "You received ₹500.00 in your FamX account",
      plainText:
        "Hey Synthetic Receiver, You have successfully received ₹1.00 from Synthetic Payer at 06:26 PM IST, 08 December 2026 with transaction id FMPIB7153921207. Your updated balance is ₹1.09. UTR: 999900001111.",
    });
    const res = await parseFamAppReceiptEmail(mismatch);
    assert.equal(res.outcome, "rejected");
    if (res.outcome === "rejected") {
      assert.equal(res.reason, "amount_mismatch");
    }
  });

  it('ignores "Your payment of ₹1.00 is successful" money-sent emails', async () => {
    const sentEmail = buildRawFamEmail({
      subject: "Your payment of ₹1.00 is successful",
      plainText:
        "Hey Synthetic User, Your payment of ₹1.00 to Some Shop at 06:26 PM IST, 08 December 2026 is successful.",
    });
    const signed = await signWith(sentEmail, famSigner);
    const dkim = await verifyInboundDkim(signed, { resolver: mockDnsResolver });
    assert.equal(dkim.ok, true);

    const parsed = await parseFamAppReceiptEmail(signed);
    assert.equal(parsed.outcome, "ignored");
  });

  it("rejects wrong sender even when signed with valid DKIM", async () => {
    const wrongSender = buildRawFamEmail({
      from: "Attacker <attacker@gmail.com>",
    });
    const signed = await signWith(wrongSender, gmailSigner);
    const dkim = await verifyInboundDkim(signed, { resolver: mockDnsResolver });
    assert.equal(dkim.ok, false);
    if (!dkim.ok) {
      assert.equal(dkim.reason, "invalid_sender");
    }
  });

  it("rejects amazonses.com-only signature when d=famapp.in is absent", async () => {
    const sesOnly = await signWith(buildRawFamEmail({}), sesSigner);
    const dkim = await verifyInboundDkim(sesOnly, { resolver: mockDnsResolver });
    assert.equal(dkim.ok, false);
    if (!dkim.ok) {
      assert.equal(dkim.reason, "amazonses_only");
    }
  });

  it("rejects forged Authentication-Results header without valid DKIM signature", async () => {
    const spoofed = buildRawFamEmail({
      extraHeaders: ["Authentication-Results: mx.fake.test; dkim=pass header.d=famapp.in"],
    });
    const dkim = await verifyInboundDkim(spoofed, { resolver: mockDnsResolver });
    assert.equal(dkim.ok, false);
  });

  it("rejects famapp.in signature that contains an l= body-length tag", async () => {
    const eml = buildRawFamEmail({ html: null });
    const withLengthTag = await signWith(eml, famSigner, { maxBodyLength: 100 });
    const dkim = await verifyInboundDkim(withLengthTag, { resolver: mockDnsResolver });
    assert.equal(dkim.ok, false);
    if (!dkim.ok) {
      assert.equal(dkim.reason, "body_length_tag_present");
    }
  });

  it("rejects famapp.in signature missing required signed headers (e.g. message-id)", async () => {
    const eml = buildRawFamEmail({});
    const missingSignedHeader = await signWith(eml, famSigner, {
      headerList: ["from", "subject", "date"],
    });
    const dkim = await verifyInboundDkim(missingSignedHeader, { resolver: mockDnsResolver });
    assert.equal(dkim.ok, false);
    if (!dkim.ok) {
      assert.equal(dkim.reason, "missing_signed_headers");
    }
  });

  it("flags timeMismatch when Date header and IST body time differ by > 3 minutes", async () => {
    // Body says 06:26 PM IST (12:56:00Z). Date header is 13:02:00Z (6 minutes later).
    const shifted = buildRawFamEmail({
      dateHeader: "Tue, 08 Dec 2026 13:02:00 +0000",
    });
    const parsed = await parseFamAppReceiptEmail(shifted);
    assert.equal(parsed.outcome, "accepted");
    if (parsed.outcome === "accepted") {
      assert.equal(parsed.payment.timeMismatch, true);
    }

    assert.equal(
      parseIstBodyTimeMs("06:26 PM IST, 08 December 2026"),
      Date.parse("2026-12-08T12:56:00.000Z"),
    );
  });

  it("rejects HTML-only emails with no text/plain part", async () => {
    const htmlOnly = buildRawFamEmail({
      omitPlain: true,
      html: "<p>You have successfully received ₹1.00 from Payer at 06:26 PM IST, 08 December 2026 with transaction id FMPIB7153921207. UTR: 999900001111.</p>",
    });
    const res = await parseFamAppReceiptEmail(htmlOnly);
    assert.equal(res.outcome, "rejected");
    if (res.outcome === "rejected") {
      assert.equal(res.reason, "missing_plain_text");
    }
  });

  it("verifies and extracts ONLY numeric confirmation code for Gmail forwarding confirmation", async () => {
    const rawGoogle = [
      "From: forwarding-noreply@google.com",
      "To: m-testinbox1234567890@inbound.localhost",
      "Subject: Gmail Forwarding Confirmation - Receive Mail from store@example.com",
      "Date: Tue, 08 Dec 2026 12:58:00 +0000",
      `Message-ID: <google-${randomUUID()}@google.com>`,
      "MIME-Version: 1.0",
      'Content-Type: text/plain; charset="UTF-8"',
      "",
      "Synthetic Store has requested to automatically forward mail to your email address.",
      "Confirmation code: 482910375",
      "",
      "To allow forwarding, click the link below:",
      "https://mail-settings.google.com/mail/vf-1234567890-abcdef",
      "",
    ].join("\r\n");

    const signed = await signWith(rawGoogle, googleSigner);
    const dkim = await verifyInboundDkim(signed, { resolver: mockDnsResolver });
    assert.equal(dkim.ok, true);
    if (dkim.ok) assert.equal(dkim.kind, "google_forwarding");

    const parsed = await parseGoogleForwardingEmail(signed);
    assert.equal(parsed.outcome, "confirmation");
    if (parsed.outcome === "confirmation") {
      assert.equal(parsed.code, "482910375");
      assert.equal("link" in parsed, false);
    }
  });
});
