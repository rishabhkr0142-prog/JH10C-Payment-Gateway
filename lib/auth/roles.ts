import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  SESSION_COOKIE_NAME,
  verifySessionToken,
  type AuthSession,
} from "@/lib/auth/token";
import {
  STEP_UP_COOKIE_NAME,
  evaluateStepUpRequirement,
} from "@/lib/auth/step-up";
import { isTotpEnabled, findMerchantByDiscordId } from "@/lib/models/merchants";
import { isActiveDbAdmin } from "@/lib/models/admins";
import {
  NO_STORE_HEADERS,
  canPerformAdminAction,
  isSuperAdminId,
  resolveSystemRole,
  type AdminPermission,
} from "@/lib/auth/role-core";
import type { SystemRole } from "@/lib/models/gateway-types";

export {
  NO_STORE_HEADERS,
  canPerformAdminAction,
  formatSafeAdminMerchantEmail,
  isAdminOrSuperRole,
  isSuperAdminId,
  isValidDiscordUserId,
  parseSuperAdminIds,
  resolveSystemRole,
  toSafeAdminMerchantView,
  type AdminPermission,
} from "@/lib/auth/role-core";

function readCookieFromHeader(header: string | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    if (key === name) {
      const raw = part.slice(eq + 1).trim();
      try {
        return decodeURIComponent(raw);
      } catch {
        return raw;
      }
    }
  }
  return undefined;
}

function checkSameOrigin(request: Request): NextResponse | null {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || !host) {
    return NextResponse.json(
      { error: "Missing origin header." },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }
  try {
    if (new URL(origin).host !== host) {
      return NextResponse.json(
        { error: "Cross-origin request blocked." },
        { status: 403, headers: NO_STORE_HEADERS },
      );
    }
  } catch {
    return NextResponse.json(
      { error: "Invalid origin header." },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }
  return null;
}

async function resolveSessionFromRequestOrCookies(request?: Request): Promise<AuthSession | null> {
  if (request) {
    const token = readCookieFromHeader(request.headers.get("cookie"), SESSION_COOKIE_NAME);
    if (token !== undefined) {
      return verifySessionToken(token);
    }
  }
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE_NAME)?.value);
}

/**
 * Resolves `super_admin | admin | merchant` on the server for any Discord session.
 * Super-admin is strictly derived from env `OWNER_DISCORD_IDS`; DB `admin` comes
 * from active rows in the `admins` collection.
 */
export async function getRole(
  session: Pick<AuthSession, "discordId"> | null | undefined,
  checkDbAdmin: (userId: string) => Promise<boolean> = isActiveDbAdmin,
): Promise<SystemRole> {
  if (!session?.discordId) return "merchant";
  if (isSuperAdminId(session.discordId)) return "super_admin";
  const isDbAdmin = await checkDbAdmin(session.discordId);
  return resolveSystemRole({
    discordId: session.discordId,
    isDbAdmin,
  });
}

export type RoleGuardResult =
  | {
      ok: true;
      session: AuthSession;
      role: "super_admin" | "admin";
      discordId: string;
    }
  | {
      ok: false;
      response: NextResponse;
    };

export type SuperAdminGuardResult =
  | {
      ok: true;
      session: AuthSession;
      role: "super_admin";
      discordId: string;
    }
  | {
      ok: false;
      response: NextResponse;
    };

/**
 * Enforces that the request comes from an authenticated `super_admin` or DB `admin`.
 * Returns 401 when unauthenticated and 403 (with Cache-Control: no-store) for wrong role.
 */
export async function requireAdminOrSuper(request?: Request): Promise<RoleGuardResult> {
  const session = await resolveSessionFromRequestOrCookies(request);
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Not signed in." },
        { status: 401, headers: NO_STORE_HEADERS },
      ),
    };
  }

  const role = await getRole(session);
  if (role !== "super_admin" && role !== "admin") {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Forbidden." },
        { status: 403, headers: NO_STORE_HEADERS },
      ),
    };
  }

  return {
    ok: true,
    session,
    role,
    discordId: session.discordId,
  };
}

/**
 * Enforces `super_admin` (env `OWNER_DISCORD_IDS`) only. Plain DB `admin` and
 * `merchant` callers both receive 403 Forbidden with no internal details.
 */
export async function requireSuperAdmin(request?: Request): Promise<SuperAdminGuardResult> {
  const session = await resolveSessionFromRequestOrCookies(request);
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Not signed in." },
        { status: 401, headers: NO_STORE_HEADERS },
      ),
    };
  }

  const role = await getRole(session);
  if (role !== "super_admin") {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Forbidden." },
        { status: 403, headers: NO_STORE_HEADERS },
      ),
    };
  }

  return {
    ok: true,
    session,
    role,
    discordId: session.discordId,
  };
}

/**
 * Enforces same-origin, `super_admin` role, and recent TOTP step-up verification
 * tied to the caller's linked merchant TOTP configuration.
 */
export async function requireSuperAdminStepUp(request: Request): Promise<SuperAdminGuardResult> {
  const originError = checkSameOrigin(request);
  if (originError) {
    return { ok: false, response: originError };
  }

  const guard = await requireSuperAdmin(request);
  if (!guard.ok) return guard;

  const merchant = await findMerchantByDiscordId(guard.discordId);
  const totpEnabled = Boolean(merchant && merchant.status !== "deleted" && isTotpEnabled(merchant));
  let stepUpToken = readCookieFromHeader(request.headers.get("cookie"), STEP_UP_COOKIE_NAME);
  if (!stepUpToken) {
    const store = await cookies();
    stepUpToken = store.get(STEP_UP_COOKIE_NAME)?.value;
  }

  const check = await evaluateStepUpRequirement({
    merchantId: merchant ? merchant._id.toHexString() : "",
    sessionVersion: merchant?.sessionVersion ?? 1,
    totpEnabled,
    stepUpToken,
  });

  if (!check.ok) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: check.error },
        { status: check.status, headers: NO_STORE_HEADERS },
      ),
    };
  }

  return guard;
}

/**
 * Checks permission matrix after authentication; useful for shared admin endpoints.
 */
export async function requireAdminPermission(
  permission: AdminPermission,
  request?: Request,
): Promise<RoleGuardResult> {
  const guard = await requireAdminOrSuper(request);
  if (!guard.ok) return guard;

  if (!canPerformAdminAction(guard.role, permission)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Forbidden." },
        { status: 403, headers: NO_STORE_HEADERS },
      ),
    };
  }

  return guard;
}
