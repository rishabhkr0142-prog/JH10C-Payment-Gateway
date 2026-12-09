import { createHash } from "node:crypto";
import { simpleParser } from "mailparser";
import { parseRupeesToPaise } from "../money.ts";
import { extractGoogleForwardingVerificationLink } from "./google-link.ts";

/**
 * Pure MIME email parser for FamApp credit receipts and Gmail forwarding
 * confirmation emails. Runs only after cryptographic DKIM verification passes.
 *
 * Security invariants:
 * - Never parses HTML into plain text (`skipHtmlToText: true`).
 * - Never stores or returns payer names, receiver names, account balances, or links.
 */

export interface ParsedFamAppPayment {
  utr: string;
  amountPaise: number;
  paymentTimeUtc: string;
  famTransactionId: string;
  messageIdHash: string;
  rawSha256: string;
  timeMismatch: boolean;
}

export type FamAppParseResult =
  | { outcome: "accepted"; rawSha256: string; payment: ParsedFamAppPayment }
  | { outcome: "ignored"; reason: "non_credit_subject"; rawSha256: string }
  | {
      outcome: "rejected";
      reason:
        | "missing_subject"
        | "missing_plain_text"
        | "missing_date_header"
        | "missing_message_id"
        | "malformed_body"
        | "amount_mismatch"
        | "missing_or_ambiguous_utr"
        | "invalid_body_time";
      rawSha256: string;
    };

export type GoogleForwardingParseResult =
  | { outcome: "confirmation"; code: string; rawSha256: string }
  | { outcome: "link_confirmation"; link: string; rawSha256: string }
  | { outcome: "ignored"; reason: "non_confirmation_subject"; rawSha256: string }
  | { outcome: "rejected"; reason: "missing_confirmation_code"; rawSha256: string };

const CREDIT_SUBJECT_RE = /^You received\s*₹\s*([\d,]+(?:\.\d{1,2})?)\s+in your FamX account$/i;

const BODY_CREDIT_RE =
  /successfully\s+received\s*₹\s*([\d,]+(?:\.\d{1,2})?)\s+from\s+.+?\s+at\s+(\d{1,2}:\d{2}\s+(?:AM|PM)\s+IST,\s+\d{1,2}\s+[A-Za-z]+\s+\d{4})\s+with\s+transaction\s+id\s+([A-Z0-9]{6,40})\b/i;

const BODY_TIME_COMPONENTS_RE =
  /^(\d{1,2}):(\d{2})\s+(AM|PM)\s+IST,\s+(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/i;

const STRICT_UTR_RE = /\bUTR\s*:?\s*(\d{12})\b/gi;
const ANY_UTR_DIGITS_RE = /\bUTR\s*:?\s*(\d+)\b/gi;

const MONTHS: Readonly<Record<string, number>> = {
  january: 0,
  february: 1,
  march: 2,
  april: 3,
  may: 4,
  june: 5,
  july: 6,
  august: 7,
  september: 8,
  october: 9,
  november: 10,
  december: 11,
};

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const TIME_MISMATCH_WINDOW_MS = 3 * 60 * 1000;

export function sha256Hex(input: Buffer | string): string {
  return createHash("sha256").update(input).digest("hex");
}

/** Parses `"06:26 PM IST, 08 December 2026"` into epoch ms (UTC). */
export function parseIstBodyTimeMs(value: string): number | null {
  const match = BODY_TIME_COMPONENTS_RE.exec(value.trim());
  if (!match) return null;

  const hour12 = Number.parseInt(match[1], 10);
  const minute = Number.parseInt(match[2], 10);
  const ampm = match[3].toUpperCase();
  const day = Number.parseInt(match[4], 10);
  const monthIndex = MONTHS[match[5].toLowerCase()];
  const year = Number.parseInt(match[6], 10);

  if (
    !Number.isInteger(hour12) ||
    hour12 < 1 ||
    hour12 > 12 ||
    !Number.isInteger(minute) ||
    minute < 0 ||
    minute > 59 ||
    monthIndex === undefined ||
    !Number.isInteger(day) ||
    day < 1 ||
    day > 31 ||
    !Number.isInteger(year) ||
    year < 2000 ||
    year > 2100
  ) {
    return null;
  }

  let hour24 = hour12 % 12;
  if (ampm === "PM") hour24 += 12;

  const localUtc = Date.UTC(year, monthIndex, day, hour24, minute, 0, 0);
  const check = new Date(localUtc);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== monthIndex ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  return localUtc - IST_OFFSET_MS;
}

function extractUniqueUtr(normalizedText: string): string | null {
  // Reject immediately if any UTR token has an invalid digit count (e.g. 11 or 13 digits).
  for (const match of normalizedText.matchAll(ANY_UTR_DIGITS_RE)) {
    if (match[1].length !== 12) {
      return null;
    }
  }

  const found = new Set<string>();
  for (const match of normalizedText.matchAll(STRICT_UTR_RE)) {
    found.add(match[1]);
  }

  if (found.size !== 1) return null;
  return found.values().next().value ?? null;
}

export async function parseFamAppReceiptEmail(rawMime: Buffer | string): Promise<FamAppParseResult> {
  const rawBuffer = typeof rawMime === "string" ? Buffer.from(rawMime, "utf8") : rawMime;
  const rawSha256 = sha256Hex(rawBuffer);

  const parsed = await simpleParser(rawBuffer, {
    skipHtmlToText: true,
    skipImageLinks: true,
  });

  const subject = (parsed.subject ?? "").replace(/\s+/g, " ").trim();
  if (!subject) {
    return { outcome: "rejected", reason: "missing_subject", rawSha256 };
  }

  const subjectMatch = CREDIT_SUBJECT_RE.exec(subject);
  if (!subjectMatch) {
    return { outcome: "ignored", reason: "non_credit_subject", rawSha256 };
  }

  const subjectAmount = parseRupeesToPaise(subjectMatch[1]);
  if (!subjectAmount.ok) {
    return { outcome: "ignored", reason: "non_credit_subject", rawSha256 };
  }

  if (!parsed.date || Number.isNaN(parsed.date.getTime())) {
    return { outcome: "rejected", reason: "missing_date_header", rawSha256 };
  }

  const messageIdRaw = (parsed.messageId ?? "").trim().toLowerCase();
  if (!messageIdRaw) {
    return { outcome: "rejected", reason: "missing_message_id", rawSha256 };
  }
  const messageIdHash = sha256Hex(messageIdRaw);

  const plainText = parsed.text ?? "";
  if (!plainText.trim()) {
    return { outcome: "rejected", reason: "missing_plain_text", rawSha256 };
  }

  const normalizedText = plainText.replace(/\s+/g, " ").trim();
  const bodyMatch = BODY_CREDIT_RE.exec(normalizedText);
  if (!bodyMatch) {
    return { outcome: "rejected", reason: "malformed_body", rawSha256 };
  }

  const bodyAmount = parseRupeesToPaise(bodyMatch[1]);
  if (!bodyAmount.ok || bodyAmount.paise !== subjectAmount.paise) {
    return { outcome: "rejected", reason: "amount_mismatch", rawSha256 };
  }

  const utr = extractUniqueUtr(normalizedText);
  if (!utr) {
    return { outcome: "rejected", reason: "missing_or_ambiguous_utr", rawSha256 };
  }

  const bodyIstMs = parseIstBodyTimeMs(bodyMatch[2]);
  if (bodyIstMs === null) {
    return { outcome: "rejected", reason: "invalid_body_time", rawSha256 };
  }

  const dateHeaderMs = parsed.date.getTime();
  const timeMismatch = Math.abs(dateHeaderMs - bodyIstMs) > TIME_MISMATCH_WINDOW_MS;

  return {
    outcome: "accepted",
    rawSha256,
    payment: {
      utr,
      amountPaise: bodyAmount.paise,
      paymentTimeUtc: parsed.date.toISOString(),
      famTransactionId: bodyMatch[3].toUpperCase(),
      messageIdHash,
      rawSha256,
      timeMismatch,
    },
  };
}

export async function parseGoogleForwardingEmail(
  rawMime: Buffer | string,
): Promise<GoogleForwardingParseResult> {
  const rawBuffer = typeof rawMime === "string" ? Buffer.from(rawMime, "utf8") : rawMime;
  const rawSha256 = sha256Hex(rawBuffer);

  const parsed = await simpleParser(rawBuffer, {
    skipHtmlToText: true,
    skipImageLinks: true,
  });

  const subject = (parsed.subject ?? "").replace(/\s+/g, " ").trim();
  const rawPlain = parsed.text ?? "";
  // Strip URLs before looking for the numeric code so we never read link digits.
  const withoutLinks = rawPlain.replace(/https?:\/\/\S+/gi, " ");
  const normalized = withoutLinks.replace(/\s+/g, " ").trim();

  const matchesConfirmationPattern =
    subject.toLowerCase().includes("forwarding confirmation") ||
    /\b(?:forwarding\s+confirmation|automatically\s+forward\s+mail|confirm\s+forwarding)\b/i.test(
      normalized,
    );

  if (!matchesConfirmationPattern) {
    return { outcome: "ignored", reason: "non_confirmation_subject", rawSha256 };
  }

  const labeledMatch =
    /(?:confirmation\s*code(?:\s+is)?)\s*[:#-]?\s*(\d{6,12})\b/i.exec(normalized) ??
    /\bcode\s*[:#-]\s*(\d{6,12})\b/i.exec(normalized);

  const code = labeledMatch?.[1];
  if (code) {
    return { outcome: "confirmation", code, rawSha256 };
  }

  const verificationLink = extractGoogleForwardingVerificationLink(rawPlain, parsed.html);
  if (verificationLink) {
    return { outcome: "link_confirmation", link: verificationLink, rawSha256 };
  }

  return { outcome: "rejected", reason: "missing_confirmation_code", rawSha256 };
}

/**
 * Extracts only a strict allowlisted Google forwarding verification link from a
 * pre-verified Google MIME message, returning `null` if none is present.
 */
export async function parseGoogleForwardingVerificationLink(
  rawMime: Buffer | string,
): Promise<string | null> {
  const rawBuffer = typeof rawMime === "string" ? Buffer.from(rawMime, "utf8") : rawMime;
  const parsed = await simpleParser(rawBuffer, {
    skipHtmlToText: true,
    skipImageLinks: true,
  });
  return extractGoogleForwardingVerificationLink(parsed.text ?? "", parsed.html);
}
