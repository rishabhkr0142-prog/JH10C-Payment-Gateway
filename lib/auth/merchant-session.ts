/**
 * Merchant session cookie.
 *
 * Completely separate from the admin cookie in `lib/auth/token.ts`:
 *   - different cookie name (`upg_merchant`)
 *   - different payload shape (carries `merchantId`)
 *   - same Web Crypto HMAC scheme, so it verifies on the edge in middleware
 *
 * That separation is the point: a compromised buyer/admin session can never
 * become a merchant session, and vice versa.
 */

export interface MerchantSession {
  /** Mongo `_id` of the merchant, as a string. */
  merchantId: string;
  email: string;
  /** Session version matched against `merchants.sessionVersion` on DB reads. */
  sv?: number;
  /** Session expiry, epoch milliseconds. */
  expiresAt: number;
}

export const MERCHANT_COOKIE_NAME = "upg_merchant";
export const MERCHANT_SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

const encoder = new TextEncoder();

function getSecret(): string {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 16) {
    throw new Error("AUTH_SECRET is missing or too short. Set a 32-byte random value.");
  }
  return value;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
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

async function sign(payload: string): Promise<string> {
  const key = await importKey();
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  return toBase64Url(new Uint8Array(signature));
}

/** Builds the cookie value after a successful merchant sign-in. */
export async function createMerchantToken(
  merchantId: string,
  email: string,
  sessionVersion = 1,
): Promise<string> {
  const session: MerchantSession = {
    merchantId,
    email: email.trim().toLowerCase(),
    sv: sessionVersion,
    expiresAt: Date.now() + MERCHANT_SESSION_TTL_SECONDS * 1000,
  };
  const payload = toBase64Url(encoder.encode(JSON.stringify(session)));
  return `${payload}.${await sign(payload)}`;
}

/**
 * Returns the session or null. Shared by edge middleware and server code.
 * Signature is verified with `crypto.subtle.verify` (constant time).
 */
export async function verifyMerchantToken(
  token: string | undefined | null,
): Promise<MerchantSession | null> {
  if (!token) return null;

  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, signature] = parts;
  if (!payload || !signature) return null;

  try {
    const key = await importKey();
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      fromBase64Url(signature),
      encoder.encode(payload),
    );
    if (!valid) return null;

    const decoded = JSON.parse(new TextDecoder().decode(fromBase64Url(payload))) as MerchantSession;

    if (!decoded?.merchantId || typeof decoded.expiresAt !== "number") return null;
    if (decoded.expiresAt < Date.now()) return null;

    return decoded;
  } catch {
    return null;
  }
}
