import { NextResponse, type NextRequest } from "next/server";
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  createSessionToken,
  verifySessionToken,
  type AuthSession,
} from "@/lib/auth/token";
import {
  MERCHANT_COOKIE_NAME,
  MERCHANT_SESSION_TTL_SECONDS,
  createMerchantToken,
  verifyMerchantToken,
  type MerchantSession,
} from "@/lib/auth/merchant-session";

const DISCORD_HALF_TTL_MS = (SESSION_TTL_SECONDS * 1000) / 2;
const MERCHANT_HALF_TTL_MS = (MERCHANT_SESSION_TTL_SECONDS * 1000) / 2;

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}

async function maybeRenewDiscordCookie(
  response: NextResponse,
  session: AuthSession | null,
): Promise<void> {
  if (!session) return;
  if (session.expiresAt - Date.now() >= DISCORD_HALF_TTL_MS) return;

  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: await createSessionToken({
      discordId: session.discordId,
      username: session.username,
      avatar: session.avatar,
    }),
    ...cookieOptions(SESSION_TTL_SECONDS),
  });
}

async function maybeRenewMerchantCookie(
  response: NextResponse,
  merchant: MerchantSession | null,
): Promise<void> {
  if (!merchant) return;
  if (merchant.expiresAt - Date.now() >= MERCHANT_HALF_TTL_MS) return;

  response.cookies.set({
    name: MERCHANT_COOKIE_NAME,
    value: await createMerchantToken(
      merchant.merchantId,
      merchant.email,
      merchant.sv ?? 1,
    ),
    ...cookieOptions(MERCHANT_SESSION_TTL_SECONDS),
  });
}

function applyDenyFramingHeaders(response: NextResponse): NextResponse {
  response.headers.set("Content-Security-Policy", "frame-ancestors 'none'");
  response.headers.set("X-Frame-Options", "DENY");
  return response;
}

/**
 * Edge gates:
 *
 *   /pay/*        -> dynamic per-merchant CSP frame-ancestors on ?embed=1; frame-ancestors 'none' otherwise
 *   /admin/*      -> valid Discord session with role === "admin" -> /login
 *   /dashboard/*  -> valid Discord session OR merchant session   -> /login
 *   /merchant-login, /signup -> bounce signed-in merchants to /dashboard
 */
export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // --------------------------------------------------- checkout framing headers
  if (pathname.startsWith("/pay/")) {
    const orderId = pathname.slice("/pay/".length).split("/")[0]?.trim() ?? "";
    const isEmbed = request.nextUrl.searchParams.get("embed") === "1";

    if (!isEmbed || !orderId) {
      return applyDenyFramingHeaders(NextResponse.next());
    }

    try {
      const policyUrl = new URL(`/api/pay/${encodeURIComponent(orderId)}/embed-policy`, request.url);
      const requestedOrigin = request.nextUrl.searchParams.get("origin");
      if (requestedOrigin) {
        policyUrl.searchParams.set("origin", requestedOrigin);
      }

      const policyHeaders = new Headers();
      const referer = request.headers.get("referer");
      if (referer) policyHeaders.set("x-embed-referer", referer);

      const res = await fetch(policyUrl, {
        headers: policyHeaders,
        cache: "no-store",
        signal: AbortSignal.timeout(2500),
      });

      if (!res.ok) {
        return applyDenyFramingHeaders(NextResponse.next());
      }

      const data = (await res.json()) as {
        embedAllowed?: boolean;
        cspHeader?: string;
        xFrameOptionsHeader?: string | null;
      };

      const response = NextResponse.next();
      if (data.embedAllowed && data.cspHeader) {
        response.headers.set("Content-Security-Policy", data.cspHeader);
        if (data.xFrameOptionsHeader) {
          response.headers.set("X-Frame-Options", data.xFrameOptionsHeader);
        } else {
          response.headers.delete("X-Frame-Options");
        }
        return response;
      }

      return applyDenyFramingHeaders(response);
    } catch {
      // Fail closed if policy resolution errors or times out.
      return applyDenyFramingHeaders(NextResponse.next());
    }
  }

  // ---------------------------------------------------------------- admin area
  // Edge middleware enforces an authenticated Discord session; `app/admin/layout.tsx`
  // and admin API routes verify live `super_admin` (env) or DB `admin` access.
  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    const session = await verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
    if (session) {
      const response = NextResponse.next();
      await maybeRenewDiscordCookie(response, session);
      return response;
    }

    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.search = "";
    loginUrl.searchParams.set("next", pathname);

    return NextResponse.redirect(loginUrl);
  }

  // ---------------------------------------------------- user & merchant portal
  if (pathname === "/dashboard" || pathname.startsWith("/dashboard/")) {
    const [merchant, session] = await Promise.all([
      verifyMerchantToken(request.cookies.get(MERCHANT_COOKIE_NAME)?.value),
      verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value),
    ]);
    if (merchant || session) {
      const response = NextResponse.next();
      await Promise.all([
        maybeRenewDiscordCookie(response, session),
        maybeRenewMerchantCookie(response, merchant),
      ]);
      return response;
    }

    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.search = "";
    loginUrl.searchParams.set("next", pathname);

    return NextResponse.redirect(loginUrl);
  }

  // ------------------------------------------- merchant login/signup (reverse)
  if (pathname === "/merchant-login" || pathname === "/signup") {
    const merchant = await verifyMerchantToken(request.cookies.get(MERCHANT_COOKIE_NAME)?.value);
    if (!merchant) return NextResponse.next();

    const dashboardUrl = request.nextUrl.clone();
    dashboardUrl.pathname = "/dashboard";
    dashboardUrl.search = "";
    return NextResponse.redirect(dashboardUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/pay/:path*",
    "/admin",
    "/admin/:path*",
    "/dashboard",
    "/dashboard/:path*",
    "/merchant-login",
    "/signup",
  ],
};
