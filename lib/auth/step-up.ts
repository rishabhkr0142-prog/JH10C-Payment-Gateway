/**
 * Short-lived (10-minute) HMAC-SHA256 step-up cookie helpers.
 *
 * Kept free of `"server-only"` and `@/` aliases so unit tests can exercise the
 * exact verification and tenant-binding logic directly.
 */

export const STEP_UP_COOKIE_NAME = "upg_stepup";
export const STEP_UP_TTL_SECONDS = 10 * 60;

export interface StepUpSession {
  merchantId: string;
  sv: number;
  stepUpUntil: number;
}

export type StepUpCheckResult =
  | { ok: true; stepUpUntil: number }
  | { ok: false; status: 403; error: "2FA_REQUIRED_SETUP" | "STEP_UP_REQUIRED" };

const encoder = new TextEncoder();
const DOMAIN_PREFIX = "stepup:";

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

async function importStepUpKey(): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(getSecret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export async function createStepUpToken(options: {
  merchantId: string;
  sv?: number;
  nowMs?: number;
}): Promise<{ token: string; stepUpUntil: number }> {
  const nowMs = options.nowMs ?? Date.now();
  const stepUpUntil = nowMs + STEP_UP_TTL_SECONDS * 1000;
  const session: StepUpSession = {
    merchantId: options.merchantId,
    sv: options.sv ?? 1,
    stepUpUntil,
  };
  const payload = toBase64Url(encoder.encode(JSON.stringify(session)));
  const key = await importStepUpKey();
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(`${DOMAIN_PREFIX}${payload}`));
  return {
    token: `${payload}.${toBase64Url(new Uint8Array(sig))}`,
    stepUpUntil,
  };
}

export async function verifyStepUpToken(
  token: string | undefined | null,
  nowMs = Date.now(),
): Promise<StepUpSession | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, signature] = parts;
  if (!payload || !signature) return null;

  try {
    const key = await importStepUpKey();
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      fromBase64Url(signature),
      encoder.encode(`${DOMAIN_PREFIX}${payload}`),
    );
    if (!valid) return null;

    const decoded = JSON.parse(new TextDecoder().decode(fromBase64Url(payload))) as StepUpSession;
    if (
      typeof decoded?.merchantId !== "string" ||
      !decoded.merchantId ||
      typeof decoded.sv !== "number" ||
      typeof decoded.stepUpUntil !== "number"
    ) {
      return null;
    }

    if (decoded.stepUpUntil <= nowMs) return null;
    return decoded;
  } catch {
    return null;
  }
}

export async function evaluateStepUpRequirement(options: {
  merchantId: string;
  sessionVersion: number;
  totpEnabled: boolean;
  stepUpToken: string | undefined | null;
  nowMs?: number;
}): Promise<StepUpCheckResult> {
  if (!options.totpEnabled) {
    return { ok: false, status: 403, error: "2FA_REQUIRED_SETUP" };
  }

  const nowMs = options.nowMs ?? Date.now();
  const decoded = await verifyStepUpToken(options.stepUpToken, nowMs);

  if (
    !decoded ||
    decoded.merchantId !== options.merchantId ||
    decoded.sv !== options.sessionVersion
  ) {
    return { ok: false, status: 403, error: "STEP_UP_REQUIRED" };
  }

  return { ok: true, stepUpUntil: decoded.stepUpUntil };
}
