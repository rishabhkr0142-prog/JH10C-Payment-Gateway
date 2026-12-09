/**
 * Strict allowlist validator and extractor for Gmail forwarding verification links.
 *
 * Security invariants:
 * - HTTPS only (rejects http:, javascript:, data:, etc.).
 * - Strict hostname allowlist: exact `mail.google.com` / `google.com` or their subdomains.
 * - Rejects embedded credentials and non-default ports.
 */

const ALLOWED_HOST_SUFFIXES = [".mail.google.com", ".google.com"] as const;
const ALLOWED_EXACT_HOSTS = new Set(["mail.google.com", "google.com"]);

const NON_CONFIRMATION_GOOGLE_HOSTS = new Set([
  "support.google.com",
  "policies.google.com",
  "accounts.google.com",
  "www.google.com",
]);

function stripTrailingUrlPunctuation(raw: string): string {
  return raw.trim().replace(/[.,)>\]"';]+$/g, "");
}

export function normalizeAndValidateGoogleForwardingUrl(rawUrl: string): string | null {
  const cleaned = stripTrailingUrlPunctuation(rawUrl);
  if (!cleaned) return null;

  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.port !== "") return null;

  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return null;

  const isExact = ALLOWED_EXACT_HOSTS.has(host);
  const isSubdomain = ALLOWED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
  if (!isExact && !isSubdomain) {
    return null;
  }

  return parsed.toString();
}

export function isAllowedGoogleForwardingUrl(rawUrl: string): boolean {
  return normalizeAndValidateGoogleForwardingUrl(rawUrl) !== null;
}

function collectCandidateHttpsUrls(text: string): string[] {
  const matches = text.match(/https:\/\/[^\s"'<>()]+/gi) ?? [];
  const results: string[] = [];
  const seen = new Set<string>();

  for (const raw of matches) {
    const validated = normalizeAndValidateGoogleForwardingUrl(raw);
    if (validated && !seen.has(validated)) {
      seen.add(validated);
      results.push(validated);
    }
  }
  return results;
}

export function extractGoogleForwardingVerificationLink(
  plainText: string,
  htmlText?: string | false,
): string | null {
  const combinedCandidates = [
    ...collectCandidateHttpsUrls(plainText),
    ...(typeof htmlText === "string" ? collectCandidateHttpsUrls(htmlText) : []),
  ];

  if (combinedCandidates.length === 0) return null;

  // Prefer Google mail confirmation endpoints over generic help/policy links.
  const ranked = [...combinedCandidates].sort((left, right) => {
    return scoreGoogleUrl(right) - scoreGoogleUrl(left);
  });

  return ranked[0] ?? null;
}

function scoreGoogleUrl(validUrl: string): number {
  const parsed = new URL(validUrl);
  const host = parsed.hostname.toLowerCase();
  const pathAndQuery = `${parsed.pathname}${parsed.search}`.toLowerCase();

  if (NON_CONFIRMATION_GOOGLE_HOSTS.has(host)) return 1;

  let score = 10;
  if (host === "mail.google.com" || host === "mail-settings.google.com" || host.endsWith(".mail.google.com")) {
    score += 50;
  }
  if (/vf-|forwarding|confirm/.test(pathAndQuery)) {
    score += 30;
  }
  if (/\/mail\//.test(parsed.pathname.toLowerCase())) {
    score += 10;
  }
  return score;
}
