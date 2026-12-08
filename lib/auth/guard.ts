import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import {
  SESSION_COOKIE_NAME,
  sanitizeRelativeRedirect,
  verifySessionToken,
  type AuthSession,
} from "@/lib/auth/token";

/**
 * Server-side Discord session access.
 *
 * Middleware already blocks unauthenticated/unauthorized `/admin` requests at
 * the edge; these helpers provide defence-in-depth inside server layouts and
 * pages.
 */

export async function getAuthSession(): Promise<AuthSession | null> {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE_NAME)?.value);
}

export async function getAdminSession(): Promise<AuthSession | null> {
  const session = await getAuthSession();
  if (!session || session.role !== "admin") return null;
  return session;
}

export async function requireAuthSession(nextPath = "/dashboard"): Promise<AuthSession> {
  const session = await getAuthSession();
  if (!session) {
    const safeNext = sanitizeRelativeRedirect(nextPath) ?? "/dashboard";
    redirect(`/login?next=${encodeURIComponent(safeNext)}`);
  }
  return session;
}

/** Server-component guard: requires a valid session with role `admin`. */
export async function requireAdminSession(nextPath = "/admin"): Promise<AuthSession> {
  const session = await getAuthSession();
  if (!session) {
    const safeNext = sanitizeRelativeRedirect(nextPath) ?? "/admin";
    redirect(`/login?next=${encodeURIComponent(safeNext)}`);
  }
  if (session.role !== "admin") {
    redirect("/login?error=forbidden");
  }
  return session;
}
