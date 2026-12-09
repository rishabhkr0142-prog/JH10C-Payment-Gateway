import { NextResponse } from "next/server";
import { type AuthSession } from "@/lib/auth/token";
import { NO_STORE_HEADERS, requireAdminOrSuper } from "@/lib/auth/roles";

/**
 * Shared guard for admin API routes.
 *
 * Resolves `super_admin` (env `OWNER_DISCORD_IDS`) and active DB `admin` rows
 * server-side on every request.
 */

export interface GuardResult {
  ok: boolean;
  response?: NextResponse;
  session?: AuthSession;
  role?: "super_admin" | "admin";
  discordId?: string;
  username?: string;
}

export async function requireAdmin(request: Request): Promise<GuardResult> {
  const guard = await requireAdminOrSuper(request);
  if (!guard.ok) {
    return {
      ok: false,
      response: guard.response,
    };
  }

  return {
    ok: true,
    session: guard.session,
    role: guard.role,
    discordId: guard.discordId,
    username: guard.session.username,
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
      response: NextResponse.json(
        { error: "Missing origin header." },
        { status: 403, headers: NO_STORE_HEADERS },
      ),
    };
  }

  try {
    if (new URL(origin).host !== host) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Cross-origin request blocked." },
          { status: 403, headers: NO_STORE_HEADERS },
        ),
      };
    }
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Invalid origin header." },
        { status: 403, headers: NO_STORE_HEADERS },
      ),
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
