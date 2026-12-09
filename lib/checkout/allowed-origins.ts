/**
 * Pure allowlist validation for merchant embed origins (`allowedOrigins`).
 *
 * Security rules:
 * - https:// required everywhere except http://localhost for local development
 * - Exact origin only: no wildcards (`*`), no paths, query strings, hashes, or credentials
 * - Blocks private IPs and internal hostnames (except explicit `localhost`)
 * - Capped at MAX_ALLOWED_ORIGINS (10)
 */

export const MAX_ALLOWED_ORIGINS = 10;

function isPrivateOrBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (!lower) return true;
  if (lower.startsWith("[")) return true;
  if (/^\d+$/.test(lower) || /^0x[0-9a-f]+$/i.test(lower)) return true;
  if (lower.endsWith(".local") || lower.endsWith(".internal")) return true;

  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((n) => Number(n));
    if (octets.some((n) => n < 0 || n > 255)) return true;
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  return false;
}

export type OriginValidationResult =
  | { ok: true; origin: string }
  | { ok: false; error: string };

export function validateAllowedOrigin(raw: unknown): OriginValidationResult {
  if (typeof raw !== "string") {
    return { ok: false, error: "Allowed domain must be a string origin URL." };
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: "Allowed domain cannot be empty." };
  }
  if (trimmed.length > 200) {
    return { ok: false, error: "Allowed domain is too long." };
  }
  if (trimmed.includes("*")) {
    return { ok: false, error: "Wildcards (*) are not allowed. Enter exact origins." };
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return {
      ok: false,
      error: "Enter a full origin URL, for example https://shop.example.com.",
    };
  }

  if (url.username || url.password) {
    return { ok: false, error: "Credentials are not allowed in origins." };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return {
      ok: false,
      error: "Only https:// origins are allowed (http://localhost only for dev).",
    };
  }

  const host = url.hostname.toLowerCase();
  if (url.protocol === "http:" && host !== "localhost") {
    return {
      ok: false,
      error: "HTTPS is required for all origins except http://localhost.",
    };
  }
  if (host !== "localhost" && isPrivateOrBlockedHostname(host)) {
    return {
      ok: false,
      error: "Private IPs and internal hostnames are not allowed.",
    };
  }
  if (url.pathname !== "/" || url.search !== "" || url.hash !== "") {
    return {
      ok: false,
      error: "Enter an exact origin only without paths, query parameters, or fragments.",
    };
  }

  return { ok: true, origin: url.origin.toLowerCase() };
}

export type AllowedOriginsListResult =
  | { ok: true; origins: string[] }
  | { ok: false; error: string };

export function validateAllowedOriginsList(raw: unknown): AllowedOriginsListResult {
  if (!Array.isArray(raw)) {
    return { ok: false, error: "Allowed website domains must be a list of origins." };
  }

  const deduped: string[] = [];
  const seen = new Set<string>();

  for (const item of raw) {
    const str = String(item ?? "").trim();
    if (!str) continue;

    const checked = validateAllowedOrigin(str);
    if (!checked.ok) {
      return checked;
    }

    if (!seen.has(checked.origin)) {
      seen.add(checked.origin);
      deduped.push(checked.origin);
    }

    if (deduped.length > MAX_ALLOWED_ORIGINS) {
      return {
        ok: false,
        error: `You can configure at most ${MAX_ALLOWED_ORIGINS} allowed website domains.`,
      };
    }
  }

  return { ok: true, origins: deduped };
}

/** Filters stored strings defensively, discarding any invalid legacy entry. */
export function normalizeStoredOrigins(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const clean: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const checked = validateAllowedOrigin(item);
    if (checked.ok && !seen.has(checked.origin)) {
      seen.add(checked.origin);
      clean.push(checked.origin);
      if (clean.length >= MAX_ALLOWED_ORIGINS) break;
    }
  }
  return clean;
}
