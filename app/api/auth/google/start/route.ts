import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  buildGoogleAuthorizeUrl,
  computeGooglePkceChallenge,
  createGoogleOAuthCookieValue,
  generateGooglePkceVerifier,
  getGoogleOAuthConfig,
  GOOGLE_OAUTH_COOKIE_NAME,
  GOOGLE_OAUTH_COOKIE_TTL_SECONDS,
  resolveAllowedGoogleReturnTo,
} from "@/lib/auth/google";
import { requireMerchantCookie } from "@/lib/auth/gateway-guard";
import { generateOAuthState } from "@/lib/auth/session";
import { STEP_UP_COOKIE_NAME, evaluateStepUpRequirement } from "@/lib/auth/step-up";
import { isTotpEnabled, resolveMerchantStatus } from "@/lib/models/merchants";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { googleOAuthStartKeyIp, RATE_LIMITS } from "@/lib/rate-limit-policy";

/**
 * GET /api/auth/google/start
 *
 * Initiates Google OpenID Connect Authorization Code + PKCE (`S256`) flow.
 * - Fails closed with 503 if `GOOGLE_CLIENT_ID` or `GOOGLE_CLIENT_SECRET` is missing.
 * - Supports `?mode=link` (from Settings > Connected accounts) which requires
 *   an active approved merchant session AND valid 2FA step-up.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const config = getGoogleOAuthConfig(request);
  if (!config) {
    return NextResponse.json(
      { error: "Google sign-in is not configured." },
      { status: 503, headers: NO_STORE },
    );
  }

  const ip = clientIp(request);
  const ipLimit = await rateLimit(
    googleOAuthStartKeyIp(ip),
    RATE_LIMITS.googleStart.perIp.limit,
    RATE_LIMITS.googleStart.perIp.windowSeconds,
  );
  if (!ipLimit.allowed) {
    const retryAfterSeconds = Math.max(1, Math.ceil((ipLimit.resetAt - Date.now()) / 1000));
    return NextResponse.json(
      { error: "Too many sign-in attempts. Please wait a moment and try again." },
      {
        status: 429,
        headers: {
          ...NO_STORE,
          "Retry-After": String(retryAfterSeconds),
        },
      },
    );
  }

  const url = new URL(request.url);
  const mode = url.searchParams.get("mode") === "link" ? "link" : "login";
  const defaultReturnTo = mode === "link" ? "/dashboard/settings" : "/dashboard";
  const returnTo = resolveAllowedGoogleReturnTo(
    url.searchParams.get("returnTo"),
    defaultReturnTo,
  );

  let linkMerchantId: string | null = null;
  if (mode === "link") {
    const auth = await requireMerchantCookie(request);
    if (!auth.ok || !auth.merchant || !auth.merchantId) {
      return NextResponse.json(
        { error: "Sign in to your merchant account before connecting Google." },
        { status: 401, headers: NO_STORE },
      );
    }

    if (resolveMerchantStatus(auth.merchant) !== "approved") {
      return NextResponse.json(
        { error: "Only approved merchant accounts can connect Google." },
        { status: 403, headers: NO_STORE },
      );
    }

    const cookieStore = await cookies();
    const stepUpToken = cookieStore.get(STEP_UP_COOKIE_NAME)?.value;
    const stepUp = await evaluateStepUpRequirement({
      merchantId: auth.merchantId,
      sessionVersion: auth.merchant.sessionVersion ?? 1,
      totpEnabled: isTotpEnabled(auth.merchant),
      stepUpToken,
    });
    if (!stepUp.ok) {
      return NextResponse.json(
        { error: stepUp.error },
        { status: stepUp.status, headers: NO_STORE },
      );
    }

    linkMerchantId = auth.merchantId;
  }

  const state = generateOAuthState();
  const nonce = generateOAuthState();
  const codeVerifier = generateGooglePkceVerifier();
  const codeChallenge = computeGooglePkceChallenge(codeVerifier);

  const cookieValue = await createGoogleOAuthCookieValue({
    state,
    nonce,
    codeVerifier,
    mode,
    linkMerchantId,
    returnTo,
    redirectUri: config.redirectUri,
  });

  const authorizeUrl = buildGoogleAuthorizeUrl({
    clientId: config.clientId,
    redirectUri: config.redirectUri,
    state,
    nonce,
    codeChallenge,
    promptSelectAccount: mode === "link",
  });

  const response = NextResponse.redirect(authorizeUrl, { headers: NO_STORE });
  response.cookies.set(GOOGLE_OAUTH_COOKIE_NAME, cookieValue, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: GOOGLE_OAUTH_COOKIE_TTL_SECONDS,
    path: "/",
  });
  return response;
}
