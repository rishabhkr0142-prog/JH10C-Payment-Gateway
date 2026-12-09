import { NextResponse } from "next/server";
import { guardMerchantMutation } from "@/lib/auth/gateway-guard";
import {
  STEP_UP_COOKIE_NAME,
  STEP_UP_TTL_SECONDS,
  createStepUpToken,
} from "@/lib/auth/step-up";
import { writeAudit } from "@/lib/models/audit";
import {
  clearMerchantTotpFailures,
  consumeMerchantBackupCode,
  getTotpLockRemainingSeconds,
  isTotpEnabled,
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

  if (!isTotpEnabled(guard.merchant) || !guard.merchant.totp?.secretEnc) {
    return NextResponse.json(
      { error: "2FA_REQUIRED_SETUP" },
      { status: 403, headers: NO_STORE_HEADERS },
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
  const lockSeconds = getTotpLockRemainingSeconds(guard.merchant);
  if (lockSeconds > 0) {
    await writeAudit({
      actor: guard.merchant.discordId ?? guard.merchant.email,
      role: "merchant",
      action: "2fa.locked",
      targetType: "totp",
      merchantId: guard.merchantId,
      outcome: "failure",
      details: { reason: "locked", stage: "verify", locked: true },
      ip,
      userAgent,
    });
    return NextResponse.json(
      {
        error: "Too many failed verification attempts. Try again in 15 minutes.",
        retryAfterSeconds: lockSeconds,
      },
      {
        status: 429,
        headers: { ...NO_STORE_HEADERS, "Retry-After": String(lockSeconds) },
      },
    );
  }

  try {
    const rawBackup = typeof body.backupCode === "string" ? body.backupCode : "";
    const rawCode = typeof body.code === "string" ? body.code : "";
    let verifiedMethod: "totp" | "backup_code" | null = null;

    if (rawCode && /^\d{6}$/.test(rawCode.replace(/\s+/g, ""))) {
      const secret = decryptTotpSecret(guard.merchant.totp.secretEnc);
      if (verifyTotpCode(secret, rawCode)) {
        await clearMerchantTotpFailures(guard.merchantId);
        verifiedMethod = "totp";
      }
    }

    const candidateBackup = rawBackup || (!verifiedMethod ? rawCode : "");
    if (!verifiedMethod && candidateBackup) {
      const matchedHash = matchBackupCodeHash(candidateBackup, guard.merchant.backupCodes ?? []);
      if (matchedHash) {
        const consumed = await consumeMerchantBackupCode(guard.merchantId, matchedHash);
        if (consumed) {
          verifiedMethod = "backup_code";
        }
      }
    }

    if (!verifiedMethod) {
      const failure = await recordMerchantTotpFailure(guard.merchantId);
      await writeAudit({
        actor: guard.merchant.discordId ?? guard.merchant.email,
        role: "merchant",
        action: failure.locked ? "2fa.locked" : "2fa.verify_failed",
        targetType: "totp",
        merchantId: guard.merchantId,
        outcome: "failure",
        details: { reason: "invalid_code", stage: "verify", locked: failure.locked },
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

    const stepUp = await createStepUpToken({
      merchantId: guard.merchantId,
      sv: guard.merchant.sessionVersion ?? 1,
    });

    await writeAudit({
      actor: guard.merchant.discordId ?? guard.merchant.email,
      role: "merchant",
      action: "2fa.verified",
      targetType: "totp",
      merchantId: guard.merchantId,
      outcome: "success",
      details: { method: verifiedMethod },
      ip,
      userAgent,
    });

    const response = NextResponse.json(
      { ok: true, stepUpUntil: stepUp.stepUpUntil },
      { headers: NO_STORE_HEADERS },
    );

    response.cookies.set({
      name: STEP_UP_COOKIE_NAME,
      value: stepUp.token,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: STEP_UP_TTL_SECONDS,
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
      "[dashboard/2fa/verify] Failed:",
      error instanceof Error ? error.message : "unknown",
    );
    return NextResponse.json(
      { error: "Could not verify two-factor code." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
