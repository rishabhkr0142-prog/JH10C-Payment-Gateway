import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth/token";
import { MERCHANT_COOKIE_NAME, verifyMerchantToken } from "@/lib/auth/merchant-session";

/**
 * Edge gates:
 *
 *   /admin/*      -> valid Discord session with role === "admin" -> /login
 *   /dashboard/*  -> valid Discord session OR merchant session   -> /login
 *   /merchant-login, /signup -> bounce signed-in merchants to /dashboard
 */
export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // ---------------------------------------------------------------- admin area
  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    const session = await verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
    if (session && session.role === "admin") {
      return NextResponse.next();
    }

    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.search = "";
    if (session) {
      loginUrl.searchParams.set("error", "forbidden");
    } else {
      loginUrl.searchParams.set("next", pathname);
    }

    return NextResponse.redirect(loginUrl);
  }

  // ---------------------------------------------------- user & merchant portal
  if (pathname === "/dashboard" || pathname.startsWith("/dashboard/")) {
    const [merchant, session] = await Promise.all([
      verifyMerchantToken(request.cookies.get(MERCHANT_COOKIE_NAME)?.value),
      verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value),
    ]);
    if (merchant || session) return NextResponse.next();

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
  matcher: ["/admin", "/admin/:path*", "/dashboard", "/dashboard/:path*", "/merchant-login", "/signup"],
};
