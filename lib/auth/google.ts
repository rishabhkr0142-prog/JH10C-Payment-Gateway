import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import {
  fromBase64Url,
  signPayload,
  toBase64Url,
  verifySignature,
} from "./token.ts";

/**
 * Pure server-side Google OpenID Connect (Authorization Code + PKCE S256)
 * configuration, signed ephemeral state/nonce/verifier cookie helpers, and
 * `id_token` verification via Google's JWKS + `jose`.
 *
 * Kept free of `"server-only"` and DB imports so Node unit tests verify state,
 * PKCE, cookie tampering, and JWS `id_token` validation offline.
 */

export const GOOGLE_OAUTH_COOKIE_NAME = "upg_google_oauth";
export const GOOGLE_OAUTH_COOKIE_TTL_SECONDS = 10 * 60;

export const GOOGLE_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
export const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"] as const;

export const GOOGLE_RETURN_TO_PATHS = [
  "/dashboard",
  "/dashboard/settings",
  "/merchant-login",
  "/signup",
] as const;
export type GoogleReturnToPath = (typeof GOOGLE_RETURN_TO_PATHS)[number];

export type GoogleOAuthMode = "login" | "link";

export interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface GoogleOAuthStatePayload {
  state: string;
  nonce: string;
  codeVerifier: string;
  mode: GoogleOAuthMode;
  linkMerchantId: string | null;
  returnTo: GoogleReturnToPath;
  redirectUri: string;
  expiresAt: number;
}

export interface VerifiedGoogleIdentity {
  sub: string;
  email: string;
  emailVerified: true;
  name: string;
}

const encoder = new TextEncoder();

function constantTimeEqual(a: string, b: string): boolean {
  const hashA = createHash("sha256").update(a).digest();
  const hashB = createHash("sha256").update(b).digest();
  return timingSafeEqual(hashA, hashB);
}

let cachedRemoteJwks: JWTVerifyGetKey | null = null;
function getGoogleJwks(): JWTVerifyGetKey {
  if (!cachedRemoteJwks) {
    cachedRemoteJwks = createRemoteJWKSet(new URL(GOOGLE_JWKS_URL));
  }
  return cachedRemoteJwks;
}

/** Fail closed unless both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set. */
export function isGoogleOAuthConfigured(): boolean {
  const clientId = (process.env.GOOGLE_CLIENT_ID ?? "").trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET ?? "").trim();
  return clientId.length > 0 && clientSecret.length > 0;
}

export function resolveGoogleRedirectUri(request: Request): string {
  const url = new URL(request.url);
  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim();
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const host = forwardedHost || request.headers.get("host")?.trim() || url.host;
  const proto =
    forwardedProto === "https" || forwardedProto === "http"
      ? forwardedProto
      : url.protocol.replace(":", "") || "http";

  const derivedOrigin = host ? `${proto}://${host}` : url.origin;
  const configuredSiteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/+$/, "");

  // In production behind a proxy, match canonical host if available; locally keep the incoming host.
  const baseOrigin =
    process.env.NODE_ENV === "production" && configuredSiteUrl
      ? configuredSiteUrl
      : derivedOrigin;

  return `${baseOrigin}/api/auth/google/callback`;
}

export function getGoogleOAuthConfig(request: Request): GoogleOAuthConfig | null {
  const clientId = (process.env.GOOGLE_CLIENT_ID ?? "").trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET ?? "").trim();
  if (!clientId || !clientSecret) return null;
  return {
    clientId,
    clientSecret,
    redirectUri: resolveGoogleRedirectUri(request),
  };
}

/** Fixed allowlist for internal post-OAuth redirects (never an arbitrary URL). */
export function resolveAllowedGoogleReturnTo(
  raw: string | null | undefined,
  fallback: GoogleReturnToPath = "/dashboard",
): GoogleReturnToPath {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  return (GOOGLE_RETURN_TO_PATHS as readonly string[]).includes(trimmed)
    ? (trimmed as GoogleReturnToPath)
    : fallback;
}

/** Generates a 43-character RFC 7636 PKCE verifier (256 bits entropy). */
export function generateGooglePkceVerifier(): string {
  return toBase64Url(randomBytes(32));
}

/** Computes the S256 PKCE code challenge from the plain code verifier. */
export function computeGooglePkceChallenge(verifier: string): string {
  const digest = createHash("sha256").update(verifier, "ascii").digest();
  return toBase64Url(digest);
}

export async function createGoogleOAuthCookieValue(
  input: Omit<GoogleOAuthStatePayload, "expiresAt">,
  ttlSeconds = GOOGLE_OAUTH_COOKIE_TTL_SECONDS,
): Promise<string> {
  const payload: GoogleOAuthStatePayload = {
    ...input,
    expiresAt: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = await signPayload(encoded);
  return `${encoded}.${signature}`;
}

export async function verifyGoogleOAuthCookieValue(
  cookieValue: string | undefined,
  expectedState: string,
): Promise<GoogleOAuthStatePayload | null> {
  if (!cookieValue || !expectedState) return null;
  const parts = cookieValue.split(".");
  if (parts.length !== 2) return null;

  const [encoded, signature] = parts;
  if (!(await verifySignature(encoded, signature))) return null;

  try {
    const raw = JSON.parse(
      Buffer.from(fromBase64Url(encoded)).toString("utf8"),
    ) as GoogleOAuthStatePayload;

    if (
      !raw ||
      typeof raw.state !== "string" ||
      typeof raw.nonce !== "string" ||
      typeof raw.codeVerifier !== "string" ||
      typeof raw.redirectUri !== "string" ||
      typeof raw.expiresAt !== "number"
    ) {
      return null;
    }

    if (raw.mode !== "login" && raw.mode !== "link") return null;
    if (Math.floor(Date.now() / 1000) >= raw.expiresAt) return null;
    if (!constantTimeEqual(raw.state, expectedState)) return null;

    return {
      ...raw,
      returnTo: resolveAllowedGoogleReturnTo(raw.returnTo),
      linkMerchantId: typeof raw.linkMerchantId === "string" ? raw.linkMerchantId : null,
    };
  } catch {
    return null;
  }
}

export function buildGoogleAuthorizeUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
  nonce: string;
  codeChallenge: string;
  promptSelectAccount?: boolean;
}): string {
  const url = new URL(GOOGLE_AUTHORIZE_URL);
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", params.state);
  url.searchParams.set("nonce", params.nonce);
  url.searchParams.set("code_challenge", params.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  if (params.promptSelectAccount) {
    url.searchParams.set("prompt", "select_account");
  }
  return url.toString();
}

export async function verifyGoogleIdToken(
  idToken: string,
  options: {
    clientId: string;
    expectedNonce: string;
    getKey?: JWTVerifyGetKey;
  },
): Promise<{ ok: true; identity: VerifiedGoogleIdentity } | { ok: false; code: string }> {
  if (!idToken || typeof idToken !== "string") {
    return { ok: false, code: "missing_id_token" };
  }
  if (!options.clientId || !options.expectedNonce) {
    return { ok: false, code: "invalid_verifier_options" };
  }

  try {
    const keyResolver = options.getKey ?? getGoogleJwks();
    const { payload } = await jwtVerify(idToken, keyResolver, {
      issuer: [...GOOGLE_ISSUERS],
      audience: options.clientId,
      clockTolerance: 30,
    });

    const tokenNonce = typeof payload.nonce === "string" ? payload.nonce : "";
    if (!tokenNonce || !constantTimeEqual(tokenNonce, options.expectedNonce)) {
      return { ok: false, code: "nonce_mismatch" };
    }

    const sub = typeof payload.sub === "string" ? payload.sub.trim() : "";
    if (!sub || sub.length > 255) {
      return { ok: false, code: "missing_sub" };
    }

    if (payload.email_verified !== true) {
      return { ok: false, code: "email_unverified" };
    }

    const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
    if (!email || email.length > 320 || !email.includes("@")) {
      return { ok: false, code: "missing_email" };
    }

    const rawName = typeof payload.name === "string" ? payload.name.replace(/[\r\n\t]+/g, " ").trim() : "";
    const name = rawName.slice(0, 60);

    return {
      ok: true,
      identity: {
        sub,
        email,
        emailVerified: true,
        name,
      },
    };
  } catch {
    return { ok: false, code: "invalid_id_token" };
  }
}

/** Deterministic non-colliding placeholder email for isolated Google-only merchant records. */
export function buildGoogleSyntheticEmail(googleSub: string): string {
  const digest = createHash("sha256").update(`google:${googleSub}`).digest("hex").slice(0, 24);
  return `google.${digest}@oauth.internal`;
}

export function isSyntheticOAuthEmail(email: string | null | undefined): boolean {
  return typeof email === "string" && email.endsWith("@oauth.internal");
}
