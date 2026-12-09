import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import {
  SESSION_COOKIE_NAME,
  sanitizeRelativeRedirect,
  verifySessionToken,
  type AuthSession,
} from "@/lib/auth/token";
import { getRole, isAdminOrSuperRole } from "@/lib/auth/roles";
import type { SystemRole } from "@/lib/models/gateway-types";

export interface AdminAuthSession extends AuthSession {
  systemRole: "super_admin" | "admin";
}

/**
 * Server-side Discord session access.
 *
 * Middleware already blocks unauthenticated `/admin` requests at the edge;
 * these helpers enforce live role resolution (`OWNER_DISCORD_IDS` and DB
 * `admins` collection) inside server layouts and pages.
 */

export async function getAuthSession(): Promise<AuthSession | null> {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE_NAME)?.value);
}

export async function getSessionRole(session: AuthSession | null): Promise<SystemRole> {
  return getRole(session);
}

export async function getAdminSession(): Promise<AdminAuthSession | null> {
  const session = await getAuthSession();
  if (!session) return null;
  const role = await getRole(session);
  if (!isAdminOrSuperRole(role)) return null;
  return { ...session, systemRole: role as "super_admin" | "admin" };
}

export async function requireAuthSession(nextPath = "/dashboard"): Promise<AuthSession> {
  const session = await getAuthSession();
  if (!session) {
    const safeNext = sanitizeRelativeRedirect(nextPath) ?? "/dashboard";
    redirect(`/login?next=${encodeURIComponent(safeNext)}`);
  }
  return session;
}

/** Server-component guard: requires a valid session with role `super_admin` or DB `admin`. */
export async function requireAdminSession(nextPath = "/admin"): Promise<AdminAuthSession> {
  const session = await getAuthSession();
  if (!session) {
    const safeNext = sanitizeRelativeRedirect(nextPath) ?? "/admin";
    redirect(`/login?next=${encodeURIComponent(safeNext)}`);
  }
  const role = await getRole(session);
  if (!isAdminOrSuperRole(role)) {
    redirect("/login?error=forbidden");
  }
  return { ...session, systemRole: role as "super_admin" | "admin" };
}

/** Server-component guard: strictly requires `super_admin` (env `OWNER_DISCORD_IDS`). */
export async function requireSuperAdminSession(nextPath = "/admin/admins"): Promise<AdminAuthSession> {
  const session = await getAuthSession();
  if (!session) {
    const safeNext = sanitizeRelativeRedirect(nextPath) ?? "/admin/admins";
    redirect(`/login?next=${encodeURIComponent(safeNext)}`);
  }
  const role = await getRole(session);
  if (role !== "super_admin") {
    if (role === "admin") {
      redirect("/admin");
    }
    redirect("/login?error=forbidden");
  }
  return { ...session, systemRole: "super_admin" };
}
