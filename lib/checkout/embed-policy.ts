import { normalizeStoredOrigins, validateAllowedOrigin } from "./allowed-origins.ts";

/**
 * Pure HTTP framing & parent-origin validation helpers for `/pay/[orderId]`.
 *
 * Security invariants:
 * - Full-page hosted checkout (`embed !== "1"`) always gets `frame-ancestors 'none'` + `X-Frame-Options: DENY`.
 * - Embed mode (`embed === "1"`) requires at least one validated origin in merchant `allowedOrigins`.
 *   If none are configured, embedding is refused cleanly with `frame-ancestors 'none'` + `X-Frame-Options: DENY`.
 * - If a parent origin hint (`?origin=` or `Referer`) is supplied, it must exactly match an allowed origin
 *   (or `selfOrigin`) before the embed is allowed and before a postMessage targetOrigin is emitted.
 * - Never emits `*` as CSP frame-ancestors or postMessage targetOrigin.
 */

export interface CheckoutFramingInput {
  isEmbed: boolean;
  allowedOrigins: string[];
  requestedParentOrigin?: string | null;
  refererHeader?: string | null;
  selfOrigin?: string | null;
}

export interface CheckoutFramingPolicy {
  embedAllowed: boolean;
  cspHeader: string;
  xFrameOptionsHeader: string | null;
  validatedParentOrigin: string | null;
  sanitizedAllowedOrigins: string[];
}

function parseOriginCandidate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    const checked = validateAllowedOrigin(url.origin);
    return checked.ok ? checked.origin : null;
  } catch {
    return null;
  }
}

function parseSelfOrigin(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.origin.toLowerCase();
  } catch {
    return null;
  }
}

export function buildCheckoutFramingPolicy(input: CheckoutFramingInput): CheckoutFramingPolicy {
  const sanitizedAllowedOrigins = normalizeStoredOrigins(input.allowedOrigins);
  const selfOrigin = parseSelfOrigin(input.selfOrigin ?? null);

  if (!input.isEmbed) {
    return {
      embedAllowed: false,
      cspHeader: "frame-ancestors 'none'",
      xFrameOptionsHeader: "DENY",
      validatedParentOrigin: null,
      sanitizedAllowedOrigins,
    };
  }

  // No allowed domains configured -> deny embedding outright (X-Frame-Options DENY behavior).
  if (sanitizedAllowedOrigins.length === 0) {
    return {
      embedAllowed: false,
      cspHeader: "frame-ancestors 'none'",
      xFrameOptionsHeader: "DENY",
      validatedParentOrigin: null,
      sanitizedAllowedOrigins,
    };
  }

  const allowedSet = new Set<string>(sanitizedAllowedOrigins);
  if (selfOrigin) {
    allowedSet.add(selfOrigin);
  }

  const explicitParam = (input.requestedParentOrigin ?? "").trim();
  const explicitOrigin = parseOriginCandidate(explicitParam);
  const refererOrigin = parseOriginCandidate(input.refererHeader);

  // If client explicitly supplied ?origin=..., reject immediately if invalid or unlisted.
  if (explicitParam) {
    if (!explicitOrigin || !allowedSet.has(explicitOrigin)) {
      return {
        embedAllowed: false,
        cspHeader: "frame-ancestors 'none'",
        xFrameOptionsHeader: "DENY",
        validatedParentOrigin: null,
        sanitizedAllowedOrigins,
      };
    }

    return {
      embedAllowed: true,
      cspHeader: `frame-ancestors 'self' ${sanitizedAllowedOrigins.join(" ")}`,
      xFrameOptionsHeader: null,
      validatedParentOrigin: explicitOrigin,
      sanitizedAllowedOrigins,
    };
  }

  // Fallback to HTTP Referer when ?origin= was omitted: must belong to allowed list if present from another origin.
  let validatedParentOrigin: string | null = null;
  if (refererOrigin) {
    if (!allowedSet.has(refererOrigin)) {
      return {
        embedAllowed: false,
        cspHeader: "frame-ancestors 'none'",
        xFrameOptionsHeader: "DENY",
        validatedParentOrigin: null,
        sanitizedAllowedOrigins,
      };
    }
    validatedParentOrigin = refererOrigin;
  } else if (sanitizedAllowedOrigins.length === 1) {
    // Only pre-select targetOrigin when there is exactly one allowed origin.
    validatedParentOrigin = sanitizedAllowedOrigins[0];
  }

  return {
    embedAllowed: true,
    cspHeader: `frame-ancestors 'self' ${sanitizedAllowedOrigins.join(" ")}`,
    xFrameOptionsHeader: null,
    validatedParentOrigin,
    sanitizedAllowedOrigins,
  };
}
