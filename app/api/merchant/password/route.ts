import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { requireStepUp } from "@/lib/auth/gateway-guard";
import { STEP_UP_COOKIE_NAME } from "@/lib/auth/step-up";
import {
  MERCHANT_COOKIE_NAME,
  MERCHANT_SESSION_TTL_SECONDS,
  createMerchantToken,
} from "@/lib/auth/merchant-session";
import { writeAudit } from "@/lib/models/audit";
import { merchantIdString, updateMerchantPasswordHash } from "@/lib/models/merchants";
import { clientIp, rateLimitAll } from "@/lib/rate-limit";
import {
  RATE_LIMITS,
  passwordChangeKeyIp,
  passwordChangeKeyMerchant,
} from "@/lib/rate-limit-policy";
import { validateChangePassword } from "@/lib/validation-gateway";

/**
 * POST /api/merchant/password
 *
 * Updates the approved merchant's password using cost-12 bcryptjs, bumps
 * `sessionVersion` so all other active `upg_merchant` cookies are invalidated,
 * and issues a fresh cookie for this caller. Never logs plaintext passwords.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const guard = await requireStepUp(request);
  if (!guard.ok || !guard.merchant || !guard.merchantId) return guard.response!;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = validateChangePassword(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const ip = clientIp(request);
  const merchantId = merchantIdString(guard.merchant);

  const limit = await rateLimitAll([
    { key: passwordChangeKeyIp(ip), ...RATE_LIMITS.changePassword.perIp },
    { key: passwordChangeKeyMerchant(merchantId), ...RATE_LIMITS.changePassword.perMerchant },
  ]);

  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many password attempts. Please try again later." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  try {
    const matches = await bcrypt.compare(
      parsed.value.currentPassword,
      guard.merchant.passwordHash,
    );

    if (!matches) {
      await writeAudit({
        actor: guard.merchant.discordId ?? guard.merchant.email,
        role: "merchant",
        action: "password.failed",
        targetType: "password",
        merchantId,
        outcome: "failure",
        details: { reason: "wrong_current_password" },
        ip,
        userAgent: request.headers.get("user-agent"),
      });
      return NextResponse.json({ error: "Current password is incorrect." }, { status: 400 });
    }

    const newHash = await bcrypt.hash(parsed.value.newPassword, 12);
    const { sessionVersion } = await updateMerchantPasswordHash(merchantId, newHash);

    await writeAudit({
      actor: guard.merchant.discordId ?? guard.merchant.email,
      role: "merchant",
      action: "password.changed",
      targetType: "password",
      merchantId,
      outcome: "success",
      details: { sessionVersion },
      ip,
      userAgent: request.headers.get("user-agent"),
    });

    const response = NextResponse.json(
      {
        ok: true,
        message: "Password updated. Other merchant sessions have been signed out.",
      },
      { headers: { "Cache-Control": "no-store" } },
    );

    response.cookies.set({
      name: MERCHANT_COOKIE_NAME,
      value: await createMerchantToken(merchantId, guard.merchant.email, sessionVersion),
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: MERCHANT_SESSION_TTL_SECONDS,
    });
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
    console.error("[merchant/password] Update failed:", error);
    return NextResponse.json({ error: "Could not update password." }, { status: 500 });
  }
}
