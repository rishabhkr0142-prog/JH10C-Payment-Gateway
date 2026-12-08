import { NextResponse } from "next/server";
import {
  SESSION_COOKIE_NAME,
  verifySessionToken,
  type AuthSession,
} from "@/lib/auth/token";

/**
 * Shared guard for admin API routes.
 *
 * `verifySessionToken` is async (Web Crypto), so the guard is async too — the
 * one shape every route handler can `await`.
 */

export interface GuardResult {
  ok: boolean;
  response?: NextResponse;
  session?: AuthSession;
  discordId?: string;
  username?: string;
}

function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get("cookie");
  if (!header) return undefined;

  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}

export async function requireAdmin(request: Request): Promise<GuardResult> {
  const session = await verifySessionToken(readCookie(request, SESSION_COOKIE_NAME));

  if (!session) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Not signed in." }, { status: 401 }),
    };
  }

  if (session.role !== "admin") {
    return {
      ok: false,
      response: NextResponse.json({ error: "Forbidden." }, { status: 403 }),
    };
  }

  return {
    ok: true,
    session,
    discordId: session.discordId,
    username: session.username,
  };
}

/**
 * Same-origin check for state-changing requests — blocks CSRF on
 * cookie-authenticated POST/PATCH/DELETE calls.
 */
export function requireSameOrigin(request: Request): GuardResult {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");

  if (!origin || !host) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Missing origin header." }, { status: 403 }),
    };
  }

  try {
    if (new URL(origin).host !== host) {
      return {
        ok: false,
        response: NextResponse.json({ error: "Cross-origin request blocked." }, { status: 403 }),
      };
    }
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: "Invalid origin header." }, { status: 403 }),
    };
  }

  return { ok: true };
}

/** Origin first (cheapest, no session work), then the session + admin role. */
export async function guardAdminMutation(request: Request): Promise<GuardResult> {
  const origin = requireSameOrigin(request);
  if (!origin.ok) return origin;
  return requireAdmin(request);
}
