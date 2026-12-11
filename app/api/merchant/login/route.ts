import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";

import { requireSameOrigin } from "@/lib/auth/gateway-guard";
import {
  MERCHANT_COOKIE_NAME,
  MERCHANT_SESSION_TTL_SECONDS,
  createMerchantToken,
} from "@/lib/auth/merchant-session";
import { writeAudit } from "@/lib/models/audit";
import {
  findMerchantByEmail,
  merchantIdString,
  resolveMerchantStatus,
} from "@/lib/models/merchants";
import { clientIp, rateLimitAll } from "@/lib/rate-limit";
import { RATE_LIMITS, loginKeyEmail, loginKeyIp } from "@/lib/rate-limit-policy";
import { validateLogin } from "@/lib/validation-gateway";

/**
 * POST /api/merchant/login
 *
 * One generic error for every failure mode (unknown email, wrong password,
 * malformed input) so the endpoint cannot be used to enumerate accounts.
 *
 * When the email is unknown we still run a bcrypt comparison against a fixed
 * dummy hash. Without that, "unknown user" would return in ~1 ms while a real
 * user takes ~250 ms — a trivially measurable account oracle.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INVALID = "Invalid email or password.";

/**
 * bcrypt hash of a throwaway string, used only to burn the same CPU time when
 * the email is unknown. Generated with bcryptjs at cost 12 (same as real hashes).
 */
const DUMMY_HASH = "$2b$12$uxaFXzav9EkCP4Wyz7CPqOohV8VE/35mpJa.MxDxK3NFX7mLzMAtq";

export async function POST(request: Request) {
  const origin = requireSameOrigin(request);
  if (!origin.ok) return origin.response!;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = validateLogin(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: INVALID }, { status: 401 });
  }

  const { email, password } = parsed.value;
  const ip = clientIp(request);

  const limit = await rateLimitAll([
    { key: loginKeyIp(ip), ...RATE_LIMITS.login.perIp },
    { key: loginKeyEmail(email), ...RATE_LIMITS.login.perEmail },
  ]);

  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many attempts. Please try again later." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  try {
    const merchant = await findMerchantByEmail(email);

    const hashToCompare =
      merchant?.passwordHash && merchant.passwordHash.startsWith("$2")
        ? merchant.passwordHash
        : DUMMY_HASH;
    const passwordOk = await bcrypt.compare(password, hashToCompare);

    if (!merchant || !passwordOk || resolveMerchantStatus(merchant) === "deleted") {
      await writeAudit({
        actor: email,
        role: "merchant",
        action:
          merchant && resolveMerchantStatus(merchant) === "deleted"
            ? "merchant.login.blocked_deleted"
            : "login.failed",
        targetType: "session",
        merchantId: merchant ? merchantIdString(merchant) : null,
        outcome: "failure",
        details: {
          provider: "password",
          reason: !merchant
            ? "unknown_email"
            : resolveMerchantStatus(merchant) === "deleted"
              ? "deleted_account"
              : "bad_password",
        },
        ip,
        userAgent: request.headers.get("user-agent"),
      });
      return NextResponse.json({ error: INVALID }, { status: 401 });
    }

    await writeAudit({
      actor: merchant.discordId ?? email,
      role: "merchant",
      action: "login.succeeded",
      targetType: "session",
      merchantId: merchantIdString(merchant),
      outcome: "success",
      details: { provider: "password" },
      ip,
      userAgent: request.headers.get("user-agent"),
    });

    const response = NextResponse.json({ ok: true, redirectTo: "/dashboard" });

    response.cookies.set({
      name: MERCHANT_COOKIE_NAME,
      value: await createMerchantToken(
        merchantIdString(merchant),
        merchant.email,
        merchant.sessionVersion ?? 1,
      ),
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: MERCHANT_SESSION_TTL_SECONDS,
    });

    return response;
  } catch (error) {
    console.error("[merchant/login] Failed:", error);
    return NextResponse.json({ error: INVALID }, { status: 401 });
  }
}
