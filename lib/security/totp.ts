import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { generateSecret, generateURI, verifySync } from "otplib";

/**
 * TOTP two-factor authentication helpers.
 *
 * Security invariants:
 * - Requires `TOTP_ENC_KEY` (base64 encoding of exactly 32 random bytes).
 * - Encrypts TOTP secrets at rest with AES-256-GCM (random 12-byte IV, auth tag).
 * - Uses `otplib` with +-1 step tolerance (`epochTolerance: 30` seconds).
 * - Generates 8 single-use backup codes stored strictly as SHA-256 hashes and
 *   verified with constant-time comparison (`timingSafeEqual`).
 */

export const TOTP_ISSUER = "UPI PAYGATE";
export const TOTP_WINDOW_SECONDS = 30; // +-1 time step on 30-second period
export const TOTP_BACKUP_CODE_COUNT = 8;

const BACKUP_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // Crockford-like unambiguous charset
const BACKUP_CHAR_COUNT = 8;

export class TotpNotConfiguredError extends Error {
  readonly code = "TOTP_NOT_CONFIGURED";
  constructor(
    message = "TOTP_ENC_KEY is missing or invalid (must decode to exactly 32 bytes base64).",
  ) {
    super(message);
    this.name = "TotpNotConfiguredError";
  }
}

export function parseTotpEncKey(rawKey: string | undefined | null): Buffer | null {
  const trimmed = (rawKey ?? "").trim();
  if (!trimmed) return null;

  try {
    const decoded = Buffer.from(trimmed, "base64");
    if (decoded.length !== 32) return null;
    // Reject non-canonical base64 strings that silently ignore invalid characters.
    if (decoded.toString("base64").replace(/=+$/, "") !== trimmed.replace(/=+$/, "")) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function resolveTotpEncKey(overrideKey?: string): Buffer {
  const key = parseTotpEncKey(overrideKey ?? process.env.TOTP_ENC_KEY);
  if (!key) {
    throw new TotpNotConfiguredError();
  }
  return key;
}

export function isTotpEncryptionConfigured(overrideKey?: string): boolean {
  return parseTotpEncKey(overrideKey ?? process.env.TOTP_ENC_KEY) !== null;
}

export function encryptTotpSecret(plaintextSecret: string, overrideKey?: string): string {
  const key = resolveTotpEncKey(overrideKey);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintextSecret, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString("base64url")}:${authTag.toString("base64url")}:${ciphertext.toString("base64url")}`;
}

export function decryptTotpSecret(payload: string, overrideKey?: string): string {
  const key = resolveTotpEncKey(overrideKey);
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Malformed encrypted TOTP secret.");
  }

  const iv = Buffer.from(parts[1], "base64url");
  const authTag = Buffer.from(parts[2], "base64url");
  const ciphertext = Buffer.from(parts[3], "base64url");

  if (iv.length !== 12 || authTag.length !== 16 || ciphertext.length === 0) {
    throw new Error("Corrupted encrypted TOTP envelope.");
  }

  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

export function generateTotpSetup(accountLabel: string): {
  secret: string;
  otpauthUri: string;
} {
  const secret = generateSecret();
  const otpauthUri = generateURI({
    issuer: TOTP_ISSUER,
    label: accountLabel,
    secret,
  });
  return { secret, otpauthUri };
}

export function normalizeTotpCode(raw: string | undefined | null): string {
  return String(raw ?? "").replace(/\s+/g, "").trim();
}

export function verifyTotpCode(
  secret: string,
  rawCode: string,
  options?: { epochSeconds?: number },
): boolean {
  const token = normalizeTotpCode(rawCode);
  if (!/^\d{6}$/.test(token)) return false;

  try {
    const result = verifySync({
      secret,
      token,
      epoch: options?.epochSeconds,
      epochTolerance: TOTP_WINDOW_SECONDS,
    });
    return Boolean(result.valid);
  } catch {
    return false;
  }
}

export function normalizeBackupCode(raw: string | undefined | null): string {
  return String(raw ?? "")
    .replace(/[\s-]+/g, "")
    .trim()
    .toUpperCase();
}

export function hashBackupCode(rawCode: string): string {
  const normalized = normalizeBackupCode(rawCode);
  return createHash("sha256").update(`upg-backup:${normalized}`, "utf8").digest("hex");
}

function generateSingleBackupCode(): string {
  const maxByte = 256 - (256 % BACKUP_ALPHABET.length);
  let chars = "";
  while (chars.length < BACKUP_CHAR_COUNT) {
    const buf = randomBytes(16);
    for (let i = 0; i < buf.length && chars.length < BACKUP_CHAR_COUNT; i += 1) {
      if (buf[i] < maxByte) {
        chars += BACKUP_ALPHABET[buf[i] % BACKUP_ALPHABET.length];
      }
    }
  }
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

export function generateBackupCodes(count = TOTP_BACKUP_CODE_COUNT): {
  codes: string[];
  hashes: string[];
} {
  const codes: string[] = [];
  const hashes: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const code = generateSingleBackupCode();
    codes.push(code);
    hashes.push(hashBackupCode(code));
  }
  return { codes, hashes };
}

/**
 * Constant-time match of a user-entered backup code against stored SHA-256 digests.
 * Returns the matched hex digest (so callers can atomically remove it), or `null`.
 */
export function matchBackupCodeHash(rawCode: string, storedHashes: readonly string[]): string | null {
  const normalized = normalizeBackupCode(rawCode);
  if (!/^[A-Z0-9]{8}$/.test(normalized) || storedHashes.length === 0) {
    return null;
  }

  const candidateBuf = Buffer.from(hashBackupCode(normalized), "hex");
  let matched: string | null = null;

  for (const stored of storedHashes) {
    if (typeof stored !== "string" || stored.length !== 64) continue;
    try {
      const storedBuf = Buffer.from(stored, "hex");
      if (storedBuf.length === candidateBuf.length && timingSafeEqual(candidateBuf, storedBuf)) {
        matched = stored;
      }
    } catch {
      // Ignore malformed stored digests.
    }
  }

  return matched;
}
