import { NextResponse } from "next/server";
import { logEvent } from "@/lib/audit/log";
import { getRole, isSuperAdminId } from "@/lib/auth/roles";
import { findActiveBan } from "@/lib/models/bans";
import {
  OAUTH_STATE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  createSessionToken,
  resolveRoleForDiscordId,
  verifyOAuthStateCookie,
} from "@/lib/auth/session";
import { log } from "@/lib/logging";
import { upsertDiscordUser } from "@/lib/models/users";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { RATE_LIMITS, oauthCallbackKeyIp } from "@/lib/rate-limit-policy";

/**
 * GET /api/auth/discord/callback
 *
 * Security invariants:
 *   1. Rate-limited per IP.
 *   2. Constant-time verification of `state` against the short-lived httpOnly cookie.
 *   3. State cookie is always cleared immediately (single-use).
 *   4. Discord access token is used once to fetch `/users/@me` and discarded
 *      immediately — never stored in cookies or database.
 *   5. `role` ("admin" | "user") is decided strictly on the server from `OWNER_DISCORD_IDS`.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DISCORD_TOKEN_URL = "https://discord.com/api/oauth2/token";
const DISCORD_USER_URL = "https://discord.com/api/users/@me";

interface DiscordTokenResponse {
  access_token?: string;
  token_type?: string;
}

interface DiscordUserResponse {
  id?: string;
  username?: string;
  avatar?: string | null;
}

function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get("cookie");
  if (!header) return undefined;

  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) {
      try {
        return decodeURIComponent(rest.join("="));
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

function errorRedirect(request: Request, code: string): NextResponse {
  const response = NextResponse.redirect(
    new URL(`/login?error=${encodeURIComponent(code)}`, request.url),
  );
  response.cookies.set({
    name: OAUTH_STATE_COOKIE_NAME,
    value: "",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}

export async function GET(request: Request) {
  const ip = clientIp(request);
  const rl = await rateLimit(
    oauthCallbackKeyIp(ip),
    RATE_LIMITS.oauthCallback.perIp.limit,
    RATE_LIMITS.oauthCallback.perIp.windowSeconds,
  );
  if (!rl.allowed) {
    log.warn("auth/discord/callback", "Rate limit exceeded on OAuth callback");
    return errorRedirect(request, "rate_limited");
  }

  const url = new URL(request.url);
  const userAgent = request.headers.get("user-agent");
  const oauthError = url.searchParams.get("error");
  if (oauthError) {
    await logEvent({
      actorId: "discord:oauth",
      actorRole: "user",
      action: "login.failed",
      targetType: "session",
      outcome: "failure",
      ip,
      userAgent,
      meta: { provider: "discord", reason: "oauth_cancelled" },
    });
    log.info("auth/discord/callback", `Discord OAuth cancelled or errored (${oauthError})`);
    return errorRedirect(request, "cancelled");
  }

  const code = url.searchParams.get("code")?.trim();
  const returnedState = url.searchParams.get("state");
  const stateCookie = readCookie(request, OAUTH_STATE_COOKIE_NAME);

  const stateCheck = await verifyOAuthStateCookie(stateCookie, returnedState);
  if (!stateCheck.valid || !code) {
    await logEvent({
      actorId: "discord:oauth",
      actorRole: "user",
      action: "login.failed",
      targetType: "session",
      outcome: "failure",
      ip,
      userAgent,
      meta: { provider: "discord", reason: "state_mismatch" },
    });
    log.warn("auth/discord/callback", "Invalid or missing OAuth state/code");
    return errorRedirect(request, "state_mismatch");
  }

  const clientId = process.env.DISCORD_CLIENT_ID?.trim();
  const clientSecret = process.env.DISCORD_CLIENT_SECRET?.trim();
  const redirectUri = process.env.DISCORD_REDIRECT_URI?.trim();

  if (!clientId || !clientSecret || !redirectUri) {
    log.error("auth/discord/callback", "Discord OAuth environment variables are incomplete.");
    return errorRedirect(request, "discord_unavailable");
  }

  let accessToken: string | undefined;

  try {
    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
    });

    const tokenRes = await fetch(DISCORD_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });

    if (!tokenRes.ok) {
      log.warn("auth/discord/callback", `Discord token exchange failed with status ${tokenRes.status}`);
      return errorRedirect(request, "discord_down");
    }

    const tokenJson = (await tokenRes.json()) as DiscordTokenResponse;
    accessToken = tokenJson.access_token;

    if (!accessToken) {
      log.warn("auth/discord/callback", "Discord token response missing access_token");
      return errorRedirect(request, "discord_down");
    }

    const userRes = await fetch(DISCORD_USER_URL, {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });

    // Discard access token immediately after use.
    accessToken = undefined;

    if (!userRes.ok) {
      await logEvent({
        actorId: "discord:oauth",
        actorRole: "user",
        action: "login.failed",
        targetType: "session",
        outcome: "failure",
        ip,
        userAgent,
        meta: { provider: "discord", reason: "user_fetch_failed" },
      });
      log.warn("auth/discord/callback", `Discord user fetch failed with status ${userRes.status}`);
      return errorRedirect(request, "discord_down");
    }

    const discordUser = (await userRes.json()) as DiscordUserResponse;
    const discordId = typeof discordUser.id === "string" ? discordUser.id.trim() : "";
    const username = typeof discordUser.username === "string" ? discordUser.username.trim() : "";
    const avatar = typeof discordUser.avatar === "string" && discordUser.avatar ? discordUser.avatar : null;

    if (!discordId || !username) {
      await logEvent({
        actorId: "discord:oauth",
        actorRole: "user",
        action: "login.failed",
        targetType: "session",
        outcome: "failure",
        ip,
        userAgent,
        meta: { provider: "discord", reason: "missing_user_fields" },
      });
      log.warn("auth/discord/callback", "Discord user payload missing id or username");
      return errorRedirect(request, "discord_down");
    }

    if (!isSuperAdminId(discordId)) {
      const activeBan = await findActiveBan({ discordId });
      if (activeBan) {
        await logEvent({
          actorId: discordId,
          actorRole: "user",
          merchantId: activeBan.merchantId,
          action: "login.failed",
          targetType: "session",
          targetId: discordId,
          outcome: "failure",
          ip,
          userAgent,
          meta: { provider: "discord", reason: "banned" },
        });
        log.warn("auth/discord/callback", "Blocked banned Discord identity login");
        return errorRedirect(request, "banned");
      }
    }

    await upsertDiscordUser({ discordId, username, avatar });
    const systemRole = await getRole({ discordId });

    const role = resolveRoleForDiscordId(discordId);
    const sessionToken = await createSessionToken({ discordId, username, avatar });

    let destination = role === "admin" ? "/admin" : "/dashboard";
    if (stateCheck.next) {
      if (stateCheck.next.startsWith("/admin") && role !== "admin") {
        destination = "/dashboard";
      } else {
        destination = stateCheck.next;
      }
    }

    const response = NextResponse.redirect(new URL(destination, request.url));

    // Clear short-lived OAuth state cookie.
    response.cookies.set({
      name: OAUTH_STATE_COOKIE_NAME,
      value: "",
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });

    // Set HMAC-signed 8-hour session cookie (never contains Discord access token).
    response.cookies.set({
      name: SESSION_COOKIE_NAME,
      value: sessionToken,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    });

    await logEvent({
      actorId: discordId,
      actorRole: systemRole,
      merchantId: null,
      action: "login.succeeded",
      targetType: "session",
      targetId: discordId,
      outcome: "success",
      ip,
      userAgent,
      meta: { provider: "discord" },
    });

    log.info("auth/discord/callback", `Signed in Discord user ${discordId} with role=${role}`);
    return response;
  } catch (error) {
    accessToken = undefined;
    log.error("auth/discord/callback", "Unexpected error during Discord callback", error);
    return errorRedirect(request, "discord_down");
  }
}
