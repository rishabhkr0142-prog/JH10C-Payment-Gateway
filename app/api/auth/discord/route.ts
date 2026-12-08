import { NextResponse } from "next/server";
import {
  OAUTH_STATE_COOKIE_NAME,
  OAUTH_STATE_TTL_SECONDS,
  createOAuthStateCookieValue,
  generateOAuthState,
  sanitizeRelativeRedirect,
} from "@/lib/auth/session";
import { log } from "@/lib/logging";

/**
 * GET /api/auth/discord
 *
 * Starts Discord OAuth2 flow (scope: `identify` only — never requests email).
 * Stores a random cryptographic `state` (+ optional validated relative `next`
 * path) in a short-lived httpOnly cookie and redirects to Discord.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DISCORD_AUTHORIZE_URL = "https://discord.com/api/oauth2/authorize";

export async function GET(request: Request) {
  const clientId = process.env.DISCORD_CLIENT_ID?.trim();
  const redirectUri = process.env.DISCORD_REDIRECT_URI?.trim();

  if (!clientId || !redirectUri) {
    log.error("auth/discord", "Missing DISCORD_CLIENT_ID or DISCORD_REDIRECT_URI.");
    return NextResponse.redirect(new URL("/login?error=discord_unavailable", request.url));
  }

  const url = new URL(request.url);
  const nextPath = sanitizeRelativeRedirect(url.searchParams.get("next"));
  const state = generateOAuthState();
  const stateCookieValue = await createOAuthStateCookieValue({ state, next: nextPath });

  const authorizeUrl = new URL(DISCORD_AUTHORIZE_URL);
  authorizeUrl.searchParams.set("client_id", clientId);
  authorizeUrl.searchParams.set("redirect_uri", redirectUri);
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("scope", "identify");
  authorizeUrl.searchParams.set("state", state);

  const response = NextResponse.redirect(authorizeUrl.toString());
  response.cookies.set({
    name: OAUTH_STATE_COOKIE_NAME,
    value: stateCookieValue,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: OAUTH_STATE_TTL_SECONDS,
  });

  return response;
}
