import { NextResponse } from "next/server";
import { guardMerchantMutation } from "@/lib/auth/gateway-guard";
import { writeAudit } from "@/lib/models/audit";
import {
  enableMerchantTotp,
  getTotpLockRemainingSeconds,
  isTotpEnabled,
  recordMerchantTotpFailure,
} from "@/lib/models/merchants";
import { clientIp } from "@/lib/rate-limit";
import {
  TotpNotConfiguredError,
  decryptTotpSecret,
  generateBackupCodes,
  isTotpEncryptionConfigured,
  verifyTotpCode,
} from "@/lib/security/totp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

export async function POST(request: Request) {
  const guard = await guardMerchantMutation(request);
  if (!guard.ok || !guard.merchant || !guard.merchantId) {
    return guard.response!;
  }

  if (!isTotpEncryptionConfigured()) {
    return NextResponse.json(
      { error: "TOTP_NOT_CONFIGURED", message: "Two-factor authentication is not configured." },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  if (isTotpEnabled(guard.merchant)) {
    return NextResponse.json(
      { error: "Two-factor authentication is already enabled." },
      { status: 409, headers: NO_STORE_HEADERS },
    );
  }

  let body: { code?: unknown };
  try {
    body = (await request.json()) as { code?: unknown };
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const rawCode = typeof body.code === "string" ? body.code : "";
  const pendingSecretEnc = guard.merchant.totp?.pendingSecretEnc;
  if (!pendingSecretEnc) {
    return NextResponse.json(
      { error: "No active setup found. Generate a new QR code first." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const ip = clientIp(request);
  const lockSeconds = getTotpLockRemainingSeconds(guard.merchant);
  if (lockSeconds > 0) {
    await writeAudit({
      actor: guard.merchant.discordId ?? guard.merchant.email,
      action: "merchant.2fa.verify_failed",
      merchantId: guard.merchantId,
      details: { reason: "locked", stage: "enable" },
      ip,
    });
    return NextResponse.json(
      { error: "Too many failed attempts. Two-factor verification is temporarily locked." },
      {
        status: 429,
        headers: { ...NO_STORE_HEADERS, "Retry-After": String(lockSeconds) },
      },
    );
  }

  try {
    const secret = decryptTotpSecret(pendingSecretEnc);
    if (!verifyTotpCode(secret, rawCode)) {
      const failure = await recordMerchantTotpFailure(guard.merchantId);
      await writeAudit({
        actor: guard.merchant.discordId ?? guard.merchant.email,
        action: "merchant.2fa.verify_failed",
        merchantId: guard.merchantId,
        details: { reason: "invalid_code", stage: "enable", locked: failure.locked },
        ip,
      });
      return NextResponse.json(
        {
          error: failure.locked
            ? "Too many invalid codes. Locked for 15 minutes."
            : "Invalid authenticator code.",
        },
        { status: failure.locked ? 429 : 400, headers: NO_STORE_HEADERS },
      );
    }

    const { codes, hashes } = generateBackupCodes();
    const enabled = await enableMerchantTotp(guard.merchantId, pendingSecretEnc, hashes);
    if (!enabled) {
      return NextResponse.json(
        { error: "Setup state changed. Please restart two-factor setup." },
        { status: 409, headers: NO_STORE_HEADERS },
      );
    }

    await writeAudit({
      actor: guard.merchant.discordId ?? guard.merchant.email,
      action: "merchant.2fa.enabled",
      merchantId: guard.merchantId,
      details: { backupCodesIssued: codes.length },
      ip,
    });

    return NextResponse.json(
      { ok: true, backupCodes: codes, enabledAt: new Date().toISOString() },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    if (error instanceof TotpNotConfiguredError) {
      return NextResponse.json(
        { error: "TOTP_NOT_CONFIGURED", message: "Two-factor encryption key is invalid." },
        { status: 503, headers: NO_STORE_HEADERS },
      );
    }
    console.error(
      "[dashboard/2fa/enable] Failed:",
      error instanceof Error ? error.message : "unknown",
    );
    return NextResponse.json(
      { error: "Could not enable two-factor authentication." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
