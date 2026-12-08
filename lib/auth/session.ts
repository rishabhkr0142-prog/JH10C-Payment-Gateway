import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  OAUTH_STATE_TTL_SECONDS,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  fromBase64Url,
  sanitizeRelativeRedirect,
  signPayload,
  toBase64Url,
  verifySignature,
} from "@/lib/auth/token";

export {
  OAUTH_STATE_COOKIE_NAME,
  OAUTH_STATE_TTL_SECONDS,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  createSessionToken,
  discordAvatarUrl,
  isOwnerDiscordId,
  ownerDiscordIds,
  resolveRoleForDiscordId,
  sanitizeRelativeRedirect,
  verifySessionToken,
} from "@/lib/auth/token";
export type { AuthSession, SessionRole } from "@/lib/auth/token";

/**
 * Node-runtime Discord OAuth2 state & session cookie helpers.
 */

export const SESSION_COOKIE = {
  name: SESSION_COOKIE_NAME,
  maxAge: SESSION_TTL_SECONDS,
} as const;

interface OAuthStatePayload {
  state: string;
  next: string | null;
  expiresAt: number;
}

const encoder = new TextEncoder();

/** Constant-time equality check over SHA-256 digests so lengths never leak. */
export function constantTimeEqual(a: string, b: string): boolean {
  const hashA = createHash("sha256").update(a).digest();
  const hashB = createHash("sha256").update(b).digest();
  return timingSafeEqual(hashA, hashB);
}

export function generateOAuthState(): string {
  return toBase64Url(randomBytes(32));
}

export async function createOAuthStateCookieValue(input: {
  state: string;
  next: string | null;
}): Promise<string> {
  const data: OAuthStatePayload = {
    state: input.state,
    next: sanitizeRelativeRedirect(input.next),
    expiresAt: Date.now() + OAUTH_STATE_TTL_SECONDS * 1000,
  };
  const payload = toBase64Url(encoder.encode(JSON.stringify(data)));
  return `${payload}.${await signPayload(payload)}`;
}

export async function verifyOAuthStateCookie(
  cookieValue: string | undefined | null,
  returnedState: string | undefined | null,
): Promise<{ valid: boolean; next: string | null }> {
  if (!cookieValue || !returnedState) {
    return { valid: false, next: null };
  }

  const parts = cookieValue.split(".");
  if (parts.length !== 2) return { valid: false, next: null };
  const [payload, signature] = parts;
  if (!payload || !signature) return { valid: false, next: null };

  const sigOk = await verifySignature(payload, signature);
  if (!sigOk) return { valid: false, next: null };

  try {
    const decoded = JSON.parse(new TextDecoder().decode(fromBase64Url(payload))) as OAuthStatePayload;
    if (
      typeof decoded?.state !== "string" ||
      !decoded.state ||
      typeof decoded.expiresAt !== "number" ||
      decoded.expiresAt < Date.now()
    ) {
      return { valid: false, next: null };
    }

    if (!constantTimeEqual(decoded.state, returnedState)) {
      return { valid: false, next: null };
    }

    return {
      valid: true,
      next: sanitizeRelativeRedirect(decoded.next),
    };
  } catch {
    return { valid: false, next: null };
  }
}
