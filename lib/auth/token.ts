/**
 * Edge-safe session token & Discord identity helpers.
 *
 * Uses Web Crypto (`crypto.subtle`) instead of `node:crypto` so the exact same
 * verification runs in:
 *   - `middleware.ts` (edge runtime) -> hard 307 redirect before any render
 *   - route handlers / layouts (node runtime) -> cookie creation & re-verification
 *
 * Token format: base64url(JSON payload) + "." + base64url(HMAC-SHA256)
 * `crypto.subtle.verify` is constant-time for signature verification.
 */

export type SessionRole = "admin" | "user";

export interface AuthSession {
  discordId: string;
  username: string;
  avatar: string | null;
  role: SessionRole;
  expiresAt: number;
}

export const SESSION_COOKIE_NAME = "jh10c_session";
export const OAUTH_STATE_COOKIE_NAME = "jh10c_oauth_state";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
export const OAUTH_STATE_TTL_SECONDS = 60 * 10; // 10 minutes

const encoder = new TextEncoder();

function getSecret(): string {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 16) {
    throw new Error("AUTH_SECRET is missing or too short. Set a 32-byte random value.");
  }
  return value;
}

/** Comma-separated Discord user IDs from env `OWNER_DISCORD_IDS`. */
export function ownerDiscordIds(): string[] {
  return (process.env.OWNER_DISCORD_IDS || "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
}

export function isOwnerDiscordId(discordId: string): boolean {
  const trimmed = discordId.trim();
  if (!trimmed) return false;
  const list = ownerDiscordIds();
  return list.includes(trimmed);
}

/** Authoritative server-side role decision based strictly on `OWNER_DISCORD_IDS`. */
export function resolveRoleForDiscordId(discordId: string): SessionRole {
  return isOwnerDiscordId(discordId) ? "admin" : "user";
}

export function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

async function importKey(): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(getSecret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export async function signPayload(payload: string): Promise<string> {
  const key = await importKey();
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  return toBase64Url(new Uint8Array(signature));
}

export async function verifySignature(payload: string, signature: string): Promise<boolean> {
  try {
    const key = await importKey();
    return await crypto.subtle.verify(
      "HMAC",
      key,
      fromBase64Url(signature),
      encoder.encode(payload),
    );
  } catch {
    return false;
  }
}

/** Builds the HMAC-signed session cookie value for a Discord-authenticated user. */
export async function createSessionToken(input: {
  discordId: string;
  username: string;
  avatar: string | null;
}): Promise<string> {
  const discordId = input.discordId.trim();
  const session: AuthSession = {
    discordId,
    username: input.username,
    avatar: input.avatar,
    role: resolveRoleForDiscordId(discordId),
    expiresAt: Date.now() + SESSION_TTL_SECONDS * 1000,
  };
  const payload = toBase64Url(encoder.encode(JSON.stringify(session)));
  return `${payload}.${await signPayload(payload)}`;
}

/**
 * Verifies the HMAC session token and re-evaluates `role` on the server
 * from `OWNER_DISCORD_IDS` on every request so client-side or stale claims
 * are never trusted.
 */
export async function verifySessionToken(
  token: string | undefined | null,
): Promise<AuthSession | null> {
  if (!token) return null;

  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, signature] = parts;
  if (!payload || !signature) return null;

  try {
    const valid = await verifySignature(payload, signature);
    if (!valid) return null;

    const decoded = JSON.parse(new TextDecoder().decode(fromBase64Url(payload))) as AuthSession;

    if (
      typeof decoded?.discordId !== "string" ||
      !decoded.discordId.trim() ||
      typeof decoded?.username !== "string" ||
      typeof decoded.expiresAt !== "number"
    ) {
      return null;
    }

    if (decoded.expiresAt < Date.now()) return null;

    const discordId = decoded.discordId.trim();

    return {
      discordId,
      username: decoded.username,
      avatar: typeof decoded.avatar === "string" && decoded.avatar ? decoded.avatar : null,
      role: resolveRoleForDiscordId(discordId),
      expiresAt: decoded.expiresAt,
    };
  } catch {
    return null;
  }
}

/** Builds a safe Discord CDN avatar URL (falls back to default embed avatar). */
export function discordAvatarUrl(discordId: string, avatar: string | null): string {
  if (avatar && /^[a-zA-Z0-9_]+$/.test(avatar)) {
    const ext = avatar.startsWith("a_") ? "gif" : "png";
    return `https://cdn.discordapp.com/avatars/${encodeURIComponent(discordId)}/${avatar}.${ext}?size=64`;
  }
  try {
    const index = Number((BigInt(discordId) >> BigInt(22)) % BigInt(6));
    return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
  } catch {
    return "https://cdn.discordapp.com/embed/avatars/0.png";
  }
}

/**
 * Allows only relative same-site paths to prevent open redirects.
 * Rejects protocol-relative URLs (`//`), backslashes, and control characters.
 */
export function sanitizeRelativeRedirect(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith("/")) return null;
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) return null;
  if (/[\r\n\0]/.test(trimmed)) return null;
  return trimmed;
}
