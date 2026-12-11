import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { logEvent } from "@/lib/audit/log";
import { requireMerchantCookie } from "@/lib/auth/gateway-guard";
import {
  getGoogleOAuthConfig,
  GOOGLE_OAUTH_COOKIE_NAME,
  GOOGLE_TOKEN_URL,
  resolveAllowedGoogleReturnTo,
  verifyGoogleIdToken,
  verifyGoogleOAuthCookieValue,
} from "@/lib/auth/google";
import {
  createMerchantToken,
  MERCHANT_COOKIE_NAME,
  MERCHANT_SESSION_TTL_SECONDS,
} from "@/lib/auth/merchant-session";
import {
  findMerchantByGoogleSub,
  insertGooglePendingMerchant,
  linkGoogleIdentityToMerchant,
  merchantIdString,
  resolveMerchantStatus,
} from "@/lib/models/merchants";
import { BannedIdentityError, findActiveBan } from "@/lib/models/bans";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { googleOAuthCallbackKeyIp, RATE_LIMITS } from "@/lib/rate-limit-policy";

/**
 * GET /api/auth/google/callback
 *
 * Completes Google OIDC Authorization Code + PKCE login or link flow:
 * - Deletes the single-use temporary OAuth cookie immediately.
 * - Verifies `state` against the HMAC-signed cookie (constant time).
 * - Exchanges `code` + `code_verifier` server-side over HTTPS.
 * - Validates `id_token` via Google's JWKS + `jose` (`iss`, `aud`, `exp`,
 *   `nonce`, `email_verified === true`).
 * - Looks up merchant ONLY by `googleSub` (never merges by email).
 * - Mints ONLY `upg_merchant` (`never` `jh10c_session`).
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function redirectAndClear(origin: string, targetPath: string, query?: Record<string, string>) {
  const dest = new URL(targetPath, origin);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      dest.searchParams.set(k, v);
    }
  }
  const response = NextResponse.redirect(dest, { headers: NO_STORE });
  response.cookies.set(GOOGLE_OAUTH_COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 0,
    path: "/",
  });
  return response;
}

export async function GET(request: Request) {
  const config = getGoogleOAuthConfig(request);
  if (!config) {
    return NextResponse.json(
      { error: "Google sign-in is not configured." },
      { status: 503, headers: NO_STORE },
    );
  }

  const reqUrl = new URL(request.url);
  const ip = clientIp(request);
  const userAgent = request.headers.get("user-agent") ?? "";

  const ipLimit = await rateLimit(
    googleOAuthCallbackKeyIp(ip),
    RATE_LIMITS.googleCallback.perIp.limit,
    RATE_LIMITS.googleCallback.perIp.windowSeconds,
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

  const cookieStore = await cookies();
  const rawCookie = cookieStore.get(GOOGLE_OAUTH_COOKIE_NAME)?.value;
  const errorParam = reqUrl.searchParams.get("error");
  const code = reqUrl.searchParams.get("code");
  const state = reqUrl.searchParams.get("state");

  if (errorParam) {
    const reason = errorParam === "access_denied" ? "cancelled" : "provider_error";
    await logEvent({
      actorId: "anonymous",
      actorRole: "merchant",
      action: "login.failed",
      targetType: "session",
      outcome: "failure",
      ip,
      userAgent,
      meta: { method: "google", provider: "google", reason },
    });
    return redirectAndClear(reqUrl.origin, "/merchant-login", {
      google: errorParam === "access_denied" ? "cancelled" : "error",
    });
  }

  if (!code || !state) {
    await logEvent({
      actorId: "anonymous",
      actorRole: "merchant",
      action: "login.failed",
      targetType: "session",
      outcome: "failure",
      ip,
      userAgent,
      meta: { method: "google", provider: "google", reason: "missing_params" },
    });
    return redirectAndClear(reqUrl.origin, "/merchant-login", { google: "error" });
  }

  const oauthState = await verifyGoogleOAuthCookieValue(rawCookie, state);
  if (!oauthState) {
    await logEvent({
      actorId: "anonymous",
      actorRole: "merchant",
      action: "login.failed",
      targetType: "session",
      outcome: "failure",
      ip,
      userAgent,
      meta: { method: "google", provider: "google", reason: "state_mismatch" },
    });
    return redirectAndClear(reqUrl.origin, "/merchant-login", { google: "error" });
  }

  const fallbackErrorPath =
    oauthState.mode === "link"
      ? "/dashboard/settings"
      : oauthState.returnTo === "/signup"
        ? "/signup"
        : "/merchant-login";

  let idToken = "";
  try {
    const tokenResponse = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: oauthState.redirectUri,
        grant_type: "authorization_code",
        code_verifier: oauthState.codeVerifier,
      }),
      cache: "no-store",
    });

    if (!tokenResponse.ok) {
      await logEvent({
        actorId: oauthState.linkMerchantId ?? "anonymous",
        actorRole: "merchant",
        merchantId: oauthState.linkMerchantId,
        action: oauthState.mode === "link" ? "google.linked" : "login.failed",
        targetType: "session",
        outcome: "failure",
        ip,
        userAgent,
        meta: { method: "google", provider: "google", reason: "token_exchange_failed" },
      });
      return redirectAndClear(reqUrl.origin, fallbackErrorPath, { google: "error" });
    }

    const tokenData = (await tokenResponse.json()) as { id_token?: unknown };
    idToken = typeof tokenData.id_token === "string" ? tokenData.id_token : "";
  } catch {
    await logEvent({
      actorId: oauthState.linkMerchantId ?? "anonymous",
      actorRole: "merchant",
      merchantId: oauthState.linkMerchantId,
      action: oauthState.mode === "link" ? "google.linked" : "login.failed",
      targetType: "session",
      outcome: "failure",
      ip,
      userAgent,
      meta: { method: "google", provider: "google", reason: "token_network_error" },
    });
    return redirectAndClear(reqUrl.origin, fallbackErrorPath, { google: "error" });
  }

  const verified = await verifyGoogleIdToken(idToken, {
    clientId: config.clientId,
    expectedNonce: oauthState.nonce,
  });

  if (!verified.ok) {
    await logEvent({
      actorId: oauthState.linkMerchantId ?? "anonymous",
      actorRole: "merchant",
      merchantId: oauthState.linkMerchantId,
      action: oauthState.mode === "link" ? "google.linked" : "login.failed",
      targetType: "session",
      outcome: "failure",
      ip,
      userAgent,
      meta: { method: "google", provider: "google", reason: verified.code },
    });
    return redirectAndClear(reqUrl.origin, fallbackErrorPath, {
      google: verified.code === "email_unverified" ? "unverified" : "error",
    });
  }

  if (oauthState.mode === "link") {
    const auth = await requireMerchantCookie(request);
    if (
      !auth.ok ||
      !auth.merchant ||
      !auth.merchantId ||
      auth.merchantId !== oauthState.linkMerchantId ||
      resolveMerchantStatus(auth.merchant) !== "approved"
    ) {
      await logEvent({
        actorId: oauthState.linkMerchantId ?? "anonymous",
        actorRole: "merchant",
        merchantId: oauthState.linkMerchantId,
        action: "google.linked",
        targetType: "merchant",
        targetId: oauthState.linkMerchantId,
        outcome: "failure",
        ip,
        userAgent,
        meta: { provider: "google", reason: "session_mismatch" },
      });
      return redirectAndClear(reqUrl.origin, "/dashboard/settings", { google: "error" });
    }

    const linked = await linkGoogleIdentityToMerchant(auth.merchantId, {
      googleSub: verified.identity.sub,
      googleEmail: verified.identity.email,
    });

    if (!linked.ok) {
      await logEvent({
        actorId: auth.merchantId,
        actorRole: "merchant",
        merchantId: auth.merchantId,
        action: "google.linked",
        targetType: "merchant",
        targetId: auth.merchantId,
        outcome: "failure",
        ip,
        userAgent,
        meta: {
          provider: "google",
          reason: linked.code === "CONFLICT" ? "already_in_use" : "link_failed",
        },
      });
      return redirectAndClear(reqUrl.origin, "/dashboard/settings", {
        google: linked.code === "CONFLICT" ? "link_conflict" : "error",
      });
    }

    await logEvent({
      actorId: auth.merchantId,
      actorRole: "merchant",
      merchantId: auth.merchantId,
      action: "google.linked",
      targetType: "merchant",
      targetId: auth.merchantId,
      outcome: "success",
      ip,
      userAgent,
      meta: { provider: "google" },
    });
    return redirectAndClear(reqUrl.origin, "/dashboard/settings", { google: "linked" });
  }

  // Login / signup mode: strictly match `googleSub` ONLY, never email.
  try {
    const activeBan = await findActiveBan({
      googleSub: verified.identity.sub,
      email: verified.identity.email,
    });
    if (activeBan) {
      await logEvent({
        actorId: "google:banned",
        actorRole: "merchant",
        merchantId: activeBan.merchantId,
        action: "login.failed",
        targetType: "session",
        targetId: activeBan.merchantId ?? "banned",
        outcome: "failure",
        ip,
        userAgent,
        meta: { method: "google", provider: "google", reason: "banned" },
      });
      return redirectAndClear(reqUrl.origin, "/login", { error: "banned" });
    }

    let merchant = await findMerchantByGoogleSub(verified.identity.sub);

    if (merchant && resolveMerchantStatus(merchant) === "banned") {
      await logEvent({
        actorId: merchantIdString(merchant),
        actorRole: "merchant",
        merchantId: merchantIdString(merchant),
        action: "login.failed",
        targetType: "session",
        targetId: merchantIdString(merchant),
        outcome: "failure",
        ip,
        userAgent,
        meta: { method: "google", provider: "google", reason: "banned" },
      });
      return redirectAndClear(reqUrl.origin, "/login", { error: "banned" });
    }

    if (merchant && resolveMerchantStatus(merchant) === "deleted") {
      await logEvent({
        actorId: merchantIdString(merchant),
        actorRole: "merchant",
        merchantId: merchantIdString(merchant),
        action: "login.failed",
        targetType: "session",
        targetId: merchantIdString(merchant),
        outcome: "failure",
        ip,
        userAgent,
        meta: { method: "google", provider: "google", reason: "deleted_account" },
      });
      return redirectAndClear(reqUrl.origin, "/login", { google: "error" });
    }

    if (!merchant) {
      try {
        merchant = await insertGooglePendingMerchant({
          googleSub: verified.identity.sub,
          googleEmail: verified.identity.email,
          displayName: verified.identity.name,
        });
      } catch (err) {
        if (err instanceof BannedIdentityError) {
          return redirectAndClear(reqUrl.origin, "/login", { error: "banned" });
        }
        throw err;
      }
    }

    const merchantId = merchantIdString(merchant);
    const merchantToken = await createMerchantToken(
      merchantId,
      merchant.email,
      merchant.sessionVersion ?? 1,
    );

    await logEvent({
      actorId: merchantId,
      actorRole: "merchant",
      merchantId,
      action: "login.succeeded",
      targetType: "session",
      targetId: merchantId,
      outcome: "success",
      ip,
      userAgent,
      meta: { method: "google", provider: "google" },
    });

    const destinationPath = resolveAllowedGoogleReturnTo(oauthState.returnTo, "/dashboard");
    const response = redirectAndClear(reqUrl.origin, destinationPath);
    response.cookies.set(MERCHANT_COOKIE_NAME, merchantToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: MERCHANT_SESSION_TTL_SECONDS,
      path: "/",
    });
    return response;
  } catch {
    await logEvent({
      actorId: "anonymous",
      actorRole: "merchant",
      action: "login.failed",
      targetType: "session",
      outcome: "failure",
      ip,
      userAgent,
      meta: { method: "google", provider: "google", reason: "server_error" },
    });
    return redirectAndClear(reqUrl.origin, fallbackErrorPath, { google: "error" });
  }
}
