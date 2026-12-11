import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";

import { getAuthSession } from "@/lib/auth/guard";
import { requireSameOrigin } from "@/lib/auth/gateway-guard";
import {
  MERCHANT_COOKIE_NAME,
  MERCHANT_SESSION_TTL_SECONDS,
  createMerchantToken,
} from "@/lib/auth/merchant-session";
import { writeAudit } from "@/lib/models/audit";
import {
  findMerchantByDiscordId,
  findMerchantByEmail,
  insertPendingMerchant,
  merchantIdString,
  resolveMerchantStatus,
} from "@/lib/models/merchants";
import { findActiveBan } from "@/lib/models/bans";
import { clientIp, rateLimitAll } from "@/lib/rate-limit";
import {
  RATE_LIMITS,
  signupKeyDiscord,
  signupKeyIp,
} from "@/lib/rate-limit-policy";
import { validateSignup } from "@/lib/validation-gateway";

/**
 * POST /api/merchant/signup
 *
 * Submits a merchant onboarding request in `"pending"` status linked to the
 * signed-in Discord account. Does NOT generate API keys, webhook secrets, or
 * forwarding inboxes until an admin explicitly approves the request.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GENERIC_SIGNUP_ERROR =
  "Could not submit your request. If you already have an account, check your dashboard or sign in.";

export async function POST(request: Request) {
  const origin = requireSameOrigin(request);
  if (!origin.ok) return origin.response!;

  const discordSession = await getAuthSession();
  if (!discordSession) {
    return NextResponse.json(
      { error: "Please sign in with Discord before requesting merchant access." },
      { status: 401 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = validateSignup(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const { email, password, upiId, businessName, requestReason } = parsed.value;
  const ip = clientIp(request);

  const limit = await rateLimitAll([
    { key: signupKeyIp(ip), ...RATE_LIMITS.signup.perIp },
    { key: signupKeyDiscord(discordSession.discordId), ...RATE_LIMITS.signup.perDiscord },
  ]);

  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many attempts. Please try again later." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  try {
    const activeBan = await findActiveBan({
      discordId: discordSession.discordId,
      email,
    });
    if (activeBan) {
      await writeAudit({
        actor: discordSession.discordId,
        action: "merchant.signup.banned",
        merchantId: activeBan.merchantId ?? undefined,
        details: {},
        ip,
      });
      return NextResponse.json(
        { error: "This account is banned. Contact support." },
        { status: 403 },
      );
    }

    const existingByDiscord = await findMerchantByDiscordId(discordSession.discordId);
    if (existingByDiscord) {
      const existingStatus = resolveMerchantStatus(existingByDiscord);
      await writeAudit({
        actor: discordSession.discordId,
        action:
          existingStatus === "deleted"
            ? "merchant.signup.deleted_discord"
            : "merchant.signup.duplicate_discord",
        merchantId: merchantIdString(existingByDiscord),
        details: { status: existingStatus },
        ip,
      });
      return NextResponse.json(
        {
          error:
            existingStatus === "deleted"
              ? "This account was removed by admin. Please contact support."
              : "You already have a merchant request on file. Open your dashboard to view its status.",
        },
        { status: 409 },
      );
    }

    const existingByEmail = await findMerchantByEmail(email);
    if (existingByEmail) {
      const existingStatus = resolveMerchantStatus(existingByEmail);
      // Do not confirm active accounts exist; surface admin removal if deleted.
      await writeAudit({
        actor: discordSession.discordId,
        action:
          existingStatus === "deleted"
            ? "merchant.signup.deleted_email"
            : "merchant.signup.duplicate_email",
        details: {},
        ip,
      });
      return NextResponse.json(
        {
          error:
            existingStatus === "deleted"
              ? "This account was removed by admin. Please contact support."
              : GENERIC_SIGNUP_ERROR,
        },
        { status: 409 },
      );
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const merchant = await insertPendingMerchant({
      email,
      passwordHash,
      upiId,
      discordId: discordSession.discordId,
      discordUsername: discordSession.username,
      businessName,
      requestReason,
    });

    await writeAudit({
      actor: discordSession.discordId,
      action: "merchant.signup.requested",
      merchantId: merchantIdString(merchant),
      details: {
        discordUsername: discordSession.username,
        hasBusinessName: businessName.length > 0,
      },
      ip,
    });

    const response = NextResponse.json(
      {
        ok: true,
        status: "pending",
        message: "Request sent. You will get access after admin approval.",
        redirectTo: "/dashboard",
      },
      { status: 201 },
    );

    // Keep merchant cookie synced so either auth path lands smoothly on `/dashboard` status view.
    response.cookies.set({
      name: MERCHANT_COOKIE_NAME,
      value: await createMerchantToken(merchantIdString(merchant), merchant.email),
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: MERCHANT_SESSION_TTL_SECONDS,
    });

    return response;
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) {
      return NextResponse.json({ error: GENERIC_SIGNUP_ERROR }, { status: 409 });
    }

    console.error("[merchant/signup] Failed:", error);
    return NextResponse.json({ error: "Could not submit your request." }, { status: 500 });
  }
}
