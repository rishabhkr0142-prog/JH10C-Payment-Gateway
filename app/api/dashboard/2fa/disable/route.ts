import { NextResponse } from "next/server";
import { requireStepUp } from "@/lib/auth/gateway-guard";
import { STEP_UP_COOKIE_NAME } from "@/lib/auth/step-up";
import { writeAudit } from "@/lib/models/audit";
import {
  consumeMerchantBackupCode,
  disableMerchantTotp,
  getTotpLockRemainingSeconds,
  recordMerchantTotpFailure,
} from "@/lib/models/merchants";
import { clientIp } from "@/lib/rate-limit";
import {
  TotpNotConfiguredError,
  decryptTotpSecret,
  isTotpEncryptionConfigured,
  matchBackupCodeHash,
  verifyTotpCode,
} from "@/lib/security/totp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

export async function POST(request: Request) {
  const stepUp = await requireStepUp(request);
  if (!stepUp.ok || !stepUp.merchant || !stepUp.merchantId) {
    return stepUp.response!;
  }

  if (!isTotpEncryptionConfigured()) {
    return NextResponse.json(
      { error: "TOTP_NOT_CONFIGURED", message: "Two-factor authentication is not configured." },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  let body: { code?: unknown; backupCode?: unknown };
  try {
    body = (await request.json()) as { code?: unknown; backupCode?: unknown };
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const ip = clientIp(request);
  const userAgent = request.headers.get("user-agent");
  const lockSeconds = getTotpLockRemainingSeconds(stepUp.merchant);
  if (lockSeconds > 0) {
    await writeAudit({
      actor: stepUp.merchant.discordId ?? stepUp.merchant.email,
      role: "merchant",
      action: "2fa.locked",
      targetType: "totp",
      merchantId: stepUp.merchantId,
      outcome: "failure",
      details: { reason: "locked", stage: "disable", locked: true },
      ip,
      userAgent,
    });
    return NextResponse.json(
      { error: "Too many failed attempts. Locked for 15 minutes." },
      {
        status: 429,
        headers: { ...NO_STORE_HEADERS, "Retry-After": String(lockSeconds) },
      },
    );
  }

  const secretEnc = stepUp.merchant.totp?.secretEnc;
  if (!secretEnc) {
    return NextResponse.json(
      { error: "2FA_REQUIRED_SETUP" },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const rawBackup = typeof body.backupCode === "string" ? body.backupCode : "";
    const rawCode = typeof body.code === "string" ? body.code : "";
    let valid = false;

    if (rawCode && /^\d{6}$/.test(rawCode.replace(/\s+/g, ""))) {
      const secret = decryptTotpSecret(secretEnc);
      valid = verifyTotpCode(secret, rawCode);
    }

    const candidateBackup = rawBackup || (!valid ? rawCode : "");
    if (!valid && candidateBackup) {
      const matchedHash = matchBackupCodeHash(candidateBackup, stepUp.merchant.backupCodes ?? []);
      if (matchedHash) {
        valid = await consumeMerchantBackupCode(stepUp.merchantId, matchedHash);
      }
    }

    if (!valid) {
      const failure = await recordMerchantTotpFailure(stepUp.merchantId);
      await writeAudit({
        actor: stepUp.merchant.discordId ?? stepUp.merchant.email,
        role: "merchant",
        action: failure.locked ? "2fa.locked" : "2fa.verify_failed",
        targetType: "totp",
        merchantId: stepUp.merchantId,
        outcome: "failure",
        details: { reason: "invalid_code", stage: "disable", locked: failure.locked },
        ip,
        userAgent,
      });
      return NextResponse.json(
        {
          error: failure.locked
            ? "Too many invalid codes. Locked for 15 minutes."
            : "Invalid verification code.",
        },
        { status: failure.locked ? 429 : 400, headers: NO_STORE_HEADERS },
      );
    }

    await disableMerchantTotp(stepUp.merchantId);
    await writeAudit({
      actor: stepUp.merchant.discordId ?? stepUp.merchant.email,
      role: "merchant",
      action: "2fa.disabled",
      targetType: "totp",
      merchantId: stepUp.merchantId,
      outcome: "success",
      details: {},
      ip,
      userAgent,
    });

    const response = NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
    response.cookies.set({
      name: STEP_UP_COOKIE_NAME,
      value: "",
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
    return response;
  } catch (error) {
    if (error instanceof TotpNotConfiguredError) {
      return NextResponse.json(
        { error: "TOTP_NOT_CONFIGURED", message: "Two-factor encryption key is invalid." },
        { status: 503, headers: NO_STORE_HEADERS },
      );
    }
    console.error(
      "[dashboard/2fa/disable] Failed:",
      error instanceof Error ? error.message : "unknown",
    );
    return NextResponse.json(
      { error: "Could not disable two-factor authentication." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
