import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Constant-time authorization header check for scheduled Cron routes.
 * Compares SHA-256 digests so lengths never leak via timing side channels.
 */
export function verifyCronSecretHeader(
  authHeader: string | null | undefined,
  envCronSecret: string | undefined,
): boolean {
  const secret = (envCronSecret ?? "").trim();
  if (!secret || secret.length < 16) return false;

  const header = (authHeader ?? "").trim();
  if (!header.startsWith("Bearer ")) return false;
  const presented = header.slice("Bearer ".length).trim();
  if (!presented) return false;

  const expectedDigest = createHash("sha256").update(secret).digest();
  const presentedDigest = createHash("sha256").update(presented).digest();
  return timingSafeEqual(expectedDigest, presentedDigest);
}
