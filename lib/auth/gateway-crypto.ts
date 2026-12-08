import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";

/**
 * Gateway credential helpers.
 *
 * Two rules that the rest of the codebase relies on:
 *   1. The plaintext API key exists only in the HTTP response of the call that
 *      created it. We persist `apiKeyHash` (SHA-256) and `apiKeyPrefix` only.
 *   2. API-key comparison is constant time over the 32-byte digests, so a
 *      wrong key cannot be brute-forced by response timing.
 *
 * API keys are NOT slow-hashed with bcrypt on purpose: they are 32 bytes of
 * CSPRNG output, so a fast hash is sufficient and keeps every API request under
 * a millisecond. Passwords are a different story — those use bcrypt (cost 12).
 */

const API_KEY_PREFIX = "upg_";
const API_KEY_BYTES = 24; // 192 bits of entropy → 32 base64url characters

export type MerchantMode = "test" | "live";

export interface GeneratedApiKey {
  /** Full key, e.g. `upg_live_9xQ...`. Returned to the merchant exactly once. */
  key: string;
  /** First 12 characters, safe to display later. */
  prefix: string;
  /** SHA-256 hex digest persisted in Mongo. */
  hash: string;
}

export function hashApiKey(key: string): string {
  return createHash("sha256").update(key, "utf8").digest("hex");
}

export function generateApiKey(mode: MerchantMode): GeneratedApiKey {
  const key = `${API_KEY_PREFIX}${mode}_${randomBytes(API_KEY_BYTES).toString("base64url")}`;
  return {
    key,
    prefix: key.slice(0, 12),
    hash: hashApiKey(key),
  };
}

/** Format check before we bother hashing. Cheap rejection of junk input. */
export function looksLikeApiKey(value: string): boolean {
  return /^upg_(test|live)_[A-Za-z0-9_-]{16,64}$/.test(value);
}

/**
 * Constant-time comparison of two hex digests.
 * Returns false (rather than throwing) for malformed input.
 */
export function digestsMatch(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length || a.length === 0) return false;

  try {
    return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
  } catch {
    return false;
  }
}

/** Constant-time string comparison (used for shared webhook secrets). */
export function stringsMatch(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

const INBOX_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/**
 * `m-<20 random lowercase [a-z0-9] chars>` — unguessable, DNS/email safe.
 * Uses rejection sampling over `crypto.randomBytes` to avoid modulo bias.
 */
export function generateInboxId(): string {
  const maxByte = 252; // Largest multiple of 36 < 256
  let suffix = "";
  while (suffix.length < 20) {
    const buf = randomBytes(32);
    for (let i = 0; i < buf.length && suffix.length < 20; i += 1) {
      const byte = buf[i];
      if (byte < maxByte) {
        suffix += INBOX_ALPHABET[byte % INBOX_ALPHABET.length];
      }
    }
  }
  return `m-${suffix}`;
}

/** 32-byte hex secret for signing outbound webhooks. */
export function generateWebhookSecret(): string {
  return randomBytes(32).toString("hex");
}

function oneTimeSealKey(): Buffer {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("AUTH_SECRET is missing or too short.");
  }
  return createHash("sha256").update(`${secret}:merchant:initial-api-key`).digest();
}

/**
 * Encrypts the initial approval API key transiently with AES-256-GCM so it is
 * never stored in plaintext in MongoDB and can be delivered once in `/dashboard`.
 */
export function sealOneTimeApiKey(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", oneTimeSealKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function unsealOneTimeApiKey(sealed: string | null | undefined): string | null {
  if (!sealed) return null;
  const parts = sealed.split(".");
  if (parts.length !== 3) return null;
  try {
    const [ivB64, tagB64, dataB64] = parts;
    const iv = Buffer.from(ivB64, "base64url");
    const tag = Buffer.from(tagB64, "base64url");
    const data = Buffer.from(dataB64, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", oneTimeSealKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** Extracts the local part of an inbound recipient address. */
export function parseInboxLocalPart(address: string): string | null {
  const parts = parseInboxAddress(address);
  return parts ? parts.localPart : null;
}

/** Extracts normalized `{ localPart, domain }` from an inbound recipient address. */
export function parseInboxAddress(address: string): { localPart: string; domain: string } | null {
  const raw = String(address ?? "").trim().toLowerCase();
  const angleMatch = /<([^<>@\s]+)@([^<>@\s]+)>/.exec(raw);
  if (angleMatch) {
    return { localPart: angleMatch[1], domain: angleMatch[2] };
  }
  const plainMatch = /^([^<>@\s]+)@([^<>@\s]+)$/.exec(raw);
  if (plainMatch) {
    return { localPart: plainMatch[1], domain: plainMatch[2] };
  }
  return null;
}

/**
 * Deterministic per-attempt retry delay for outbound webhooks, in seconds.
 * 1m, 5m, 30m, 2h, 12h — then give up. Used in Stage 4.
 */
export const WEBHOOK_BACKOFF_SECONDS = [60, 300, 1800, 7200, 43200] as const;

export function webhookBackoffSeconds(attempt: number): number | null {
  const index = Math.max(0, attempt - 1);
  return WEBHOOK_BACKOFF_SECONDS[index] ?? null;
}

/** Random integer in [min, max] inclusive, used for unique-amount padding. */
export function randomPaise(min = 1, max = 99): number {
  return randomInt(min, max + 1);
}
