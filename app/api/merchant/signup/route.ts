import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";

import {
  generateApiKey,
  generateInboxId,
  generateWebhookSecret,
} from "@/lib/auth/gateway-crypto";
import { MERCHANT_COOKIE_NAME, MERCHANT_SESSION_TTL_SECONDS, createMerchantToken } from "@/lib/auth/merchant-session";
import { requireSameOrigin } from "@/lib/auth/gateway-guard";
import { writeAudit } from "@/lib/models/audit";
import {
  findMerchantByEmail,
  inboxIdExists,
  insertMerchant,
  merchantIdString,
  toMerchantView,
} from "@/lib/models/merchants";
import { clientIp, rateLimitAll } from "@/lib/rate-limit";
import {
  RATE_LIMITS,
  signupKeyEmail,
  signupKeyIp,
} from "@/lib/rate-limit-policy";
import { validateSignup } from "@/lib/validation-gateway";

/**
 * POST /api/merchant/signup
 *
 * Creates a merchant account and returns the API key exactly once.
 *
 * Security notes:
 *  - bcrypt cost 12 (~250 ms) makes mass account creation expensive.
 *  - The email-exists response is deliberately vague; the login page is the
 *    place to discover an existing account, and it is rate limited too.
 *  - `inboxId` is generated server-side and retried on the unique-index
 *    collision rather than trusting anything from the client.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GENERIC_SIGNUP_ERROR =
  "Could not create the account. If you already have one, try signing in instead.";

export async function POST(request: Request) {
  const origin = requireSameOrigin(request);
  if (!origin.ok) return origin.response!;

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

  const { email, password, upiId } = parsed.value;
  const ip = clientIp(request);

  const limit = await rateLimitAll([
    { key: signupKeyIp(ip), ...RATE_LIMITS.signup.perIp },
    { key: signupKeyEmail(email), ...RATE_LIMITS.signup.perEmail },
  ]);

  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many attempts. Please try again later." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  try {
    const existing = await findMerchantByEmail(email);
    if (existing) {
      // Audit the attempt but do not confirm the account exists to the caller.
      await writeAudit({
        actor: "anonymous",
        action: "merchant.signup.duplicate_email",
        details: {},
        ip,
      });
      return NextResponse.json({ error: GENERIC_SIGNUP_ERROR }, { status: 409 });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    // Generate an inbox id, retrying if the random value is already taken.
    let inboxId = generateInboxId();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      if (!(await inboxIdExists(inboxId))) break;
      inboxId = generateInboxId();
    }

    const apiKey = generateApiKey("test");
    const webhookSecret = generateWebhookSecret();

    const merchant = await insertMerchant({
      email,
      passwordHash,
      upiId,
      inboxId,
      apiKeyPrefix: apiKey.prefix,
      apiKeyHash: apiKey.hash,
      webhookSecret,
      brandingName: email.split("@")[0].slice(0, 40) || "Store",
    });

    await writeAudit({
      actor: email,
      action: "merchant.signup",
      merchantId: merchantIdString(merchant),
      details: { inboxId, mode: merchant.mode },
      ip,
    });

    const response = NextResponse.json(
      {
        ok: true,
        merchant: toMerchantView(merchant),
        // Shown once. Never retrievable again — only the hash is stored.
        apiKey: apiKey.key,
        webhookSecret,
      },
      { status: 201 },
    );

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
    // A racing duplicate signup surfaces as a unique-index violation (11000).
    if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) {
      return NextResponse.json({ error: GENERIC_SIGNUP_ERROR }, { status: 409 });
    }

    console.error("[merchant/signup] Failed:", error);
    return NextResponse.json({ error: "Could not create the account." }, { status: 500 });
  }
}
