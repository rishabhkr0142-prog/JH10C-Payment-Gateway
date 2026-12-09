import { dkimVerify, type DKIMResult, type DKIMVerifyResult, type DNSResolver } from "mailauth";

/**
 * Raw RFC-822 DKIM verification for inbound emails.
 *
 * Never reads or trusts pre-existing `Authentication-Results` / `ARC-*` headers;
 * verifies signatures cryptographically via `mailauth` against the raw MIME bytes.
 */

export type InboundDkimKind = "famapp" | "google_forwarding";

export type InboundDkimResult =
  | {
      ok: true;
      kind: InboundDkimKind;
      fromAddress: string;
      signingDomain: string;
      selector: string | null;
    }
  | {
      ok: false;
      reason:
        | "invalid_sender"
        | "duplicate_headers"
        | "amazonses_only"
        | "body_length_tag_present"
        | "missing_signed_headers"
        | "dkim_failed";
      fromDomain: string;
    };

const FAMAPP_SENDER = "no-reply@famapp.in";
const FAMAPP_DOMAIN = "famapp.in";
const FAMAPP_REQUIRED_HEADERS = ["from", "subject", "date", "message-id"] as const;

const GOOGLE_FORWARDING_SENDER_RE = /^(?:forwarding-noreply|noreply|no-reply)@(?:mail\.)?google\.com$/;
const GOOGLE_SIGNING_DOMAINS = ["google.com", "mail.google.com"] as const;
const GOOGLE_REQUIRED_HEADERS = ["from", "subject"] as const;

export interface VerifyInboundDkimOptions {
  resolver?: DNSResolver;
}

function extractSigningHeaderNames(result: DKIMResult): {
  declaredKeys: Set<string>;
  presentSignedKeys: Set<string>;
} {
  const declaredKeys = new Set<string>();
  const rawKeys: unknown = result.signingHeaders?.keys;
  if (typeof rawKeys === "string") {
    for (const key of rawKeys.split(":")) {
      const normalized = key.trim().toLowerCase();
      if (normalized) declaredKeys.add(normalized);
    }
  } else if (Array.isArray(rawKeys)) {
    for (const key of rawKeys) {
      const normalized = String(key).trim().toLowerCase();
      if (normalized) declaredKeys.add(normalized);
    }
  }

  const presentSignedKeys = new Set<string>();
  const signedLines = result.signingHeaders?.headers ?? [];
  for (const line of signedLines) {
    const colon = line.indexOf(":");
    if (colon > 0) {
      presentSignedKeys.add(line.slice(0, colon).trim().toLowerCase());
    }
  }

  return { declaredKeys, presentSignedKeys };
}

function hasRequiredSignedHeaders(result: DKIMResult, required: readonly string[]): boolean {
  const { declaredKeys, presentSignedKeys } = extractSigningHeaderNames(result);
  for (const headerName of required) {
    if (!declaredKeys.has(headerName) || !presentSignedKeys.has(headerName)) {
      return false;
    }
  }
  return true;
}

function countRawHeaderOccurrences(dkim: DKIMVerifyResult, headerNames: readonly string[]): number {
  const parsed = dkim.headers?.parsed;
  if (!parsed) return 0;

  const counts = new Map<string, number>();
  for (const name of headerNames) counts.set(name, 0);

  for (const entry of parsed) {
    const key = entry.key.toLowerCase();
    if (counts.has(key)) {
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }

  for (const count of counts.values()) {
    if (count > 1) return count;
  }
  return 1;
}

function evaluateDomainSignatures(
  dkim: DKIMVerifyResult,
  expectedDomain: string,
  requiredHeaders: readonly string[],
):
  | { ok: true; match: DKIMResult }
  | { ok: false; reason: "body_length_tag_present" | "missing_signed_headers" | "dkim_failed" } {
  const domainResults = dkim.results.filter(
    (entry) => (entry.signingDomain ?? "").trim().toLowerCase() === expectedDomain,
  );

  let sawBodyLengthLimit = false;
  let sawMissingSignedHeaders = false;

  for (const entry of domainResults) {
    if (entry.status?.result !== "pass") continue;

    if (entry.canonBodyLengthLimited) {
      sawBodyLengthLimit = true;
      continue;
    }
    if (!hasRequiredSignedHeaders(entry, requiredHeaders)) {
      sawMissingSignedHeaders = true;
      continue;
    }
    return { ok: true, match: entry };
  }

  if (sawBodyLengthLimit) return { ok: false, reason: "body_length_tag_present" };
  if (sawMissingSignedHeaders) return { ok: false, reason: "missing_signed_headers" };
  return { ok: false, reason: "dkim_failed" };
}

export async function verifyInboundDkim(
  rawMime: Buffer | string,
  options: VerifyInboundDkimOptions = {},
): Promise<InboundDkimResult> {
  const input = typeof rawMime === "string" ? Buffer.from(rawMime, "utf8") : rawMime;

  const dkim = await dkimVerify(input, {
    strict: false,
    rejectRsaSha1: true,
    resolver: options.resolver,
  });

  if (dkim.fromFields !== 1 || dkim.headerFrom.length !== 1) {
    return { ok: false, reason: "invalid_sender", fromDomain: "unknown" };
  }

  const fromAddress = (dkim.headerFrom[0] ?? "").trim().toLowerCase();
  const atIndex = fromAddress.lastIndexOf("@");
  const fromDomain = atIndex > 0 ? fromAddress.slice(atIndex + 1) : "unknown";

  if (fromAddress === FAMAPP_SENDER) {
    if (countRawHeaderOccurrences(dkim, FAMAPP_REQUIRED_HEADERS) > 1) {
      return { ok: false, reason: "duplicate_headers", fromDomain };
    }

    const evaluated = evaluateDomainSignatures(dkim, FAMAPP_DOMAIN, FAMAPP_REQUIRED_HEADERS);
    if (evaluated.ok) {
      return {
        ok: true,
        kind: "famapp",
        fromAddress,
        signingDomain: FAMAPP_DOMAIN,
        selector: evaluated.match.selector ?? null,
      };
    }

    const sesPassed = dkim.results.some(
      (entry) =>
        (entry.signingDomain ?? "").trim().toLowerCase() === "amazonses.com" &&
        entry.status?.result === "pass",
    );
    if (sesPassed && evaluated.reason === "dkim_failed") {
      return { ok: false, reason: "amazonses_only", fromDomain };
    }

    return { ok: false, reason: evaluated.reason, fromDomain };
  }

  if (GOOGLE_FORWARDING_SENDER_RE.test(fromAddress)) {
    if (countRawHeaderOccurrences(dkim, GOOGLE_REQUIRED_HEADERS) > 1) {
      return { ok: false, reason: "duplicate_headers", fromDomain };
    }

    for (const allowedDomain of GOOGLE_SIGNING_DOMAINS) {
      const evaluated = evaluateDomainSignatures(dkim, allowedDomain, GOOGLE_REQUIRED_HEADERS);
      if (evaluated.ok) {
        return {
          ok: true,
          kind: "google_forwarding",
          fromAddress,
          signingDomain: allowedDomain,
          selector: evaluated.match.selector ?? null,
        };
      }
    }

    const fallbackEval = evaluateDomainSignatures(dkim, "google.com", GOOGLE_REQUIRED_HEADERS);
    return { ok: false, reason: fallbackEval.ok ? "dkim_failed" : fallbackEval.reason, fromDomain };
  }

  return { ok: false, reason: "invalid_sender", fromDomain };
}
