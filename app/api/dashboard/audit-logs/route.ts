import { NextResponse } from "next/server";
import {
  AUDIT_DEFAULT_PAGE_SIZE,
  AUDIT_MAX_PAGE_SIZE,
  queryAuditEvents,
  type AuditActionGroup,
  type AuditOutcome,
} from "@/lib/audit/log";
import { requireMerchantCookie } from "@/lib/auth/gateway-guard";
import { getAuthSession } from "@/lib/auth/guard";
import { NO_STORE_HEADERS, getRole, isAdminOrSuperRole } from "@/lib/auth/roles";
import { resolveMerchantStatus } from "@/lib/models/merchants";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_GROUPS = new Set<string>(["security", "orders", "forwarding", "admin"]);
const ALLOWED_OUTCOMES = new Set<string>(["success", "failure"]);

function parseDateBound(raw: string | null, boundary: "start" | "end"): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const suffix = boundary === "start" ? "T00:00:00.000Z" : "T23:59:59.999Z";
    const dt = new Date(`${trimmed}${suffix}`);
    return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
  }

  const dt = new Date(trimmed);
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
}

/**
 * GET /api/dashboard/audit-logs
 *
 * Append-only audit log query endpoint with cursor pagination (`limit` max 100)
 * and strict server-side RBAC:
 * - merchant: strictly scoped to session merchantId; admin-only filters return 403
 * - admin: all merchants, read-only, sanitized allowlisted fields only
 * - super_admin: full visibility across all events
 */
export async function GET(request: Request) {
  const discordSession = await getAuthSession();
  const discordRole = discordSession ? await getRole(discordSession) : "merchant";
  const isAdminViewer = Boolean(discordSession && isAdminOrSuperRole(discordRole));

  let viewerRole: "super_admin" | "admin" | "merchant";
  let sessionMerchantId: string | null = null;

  if (isAdminViewer) {
    viewerRole = discordRole as "super_admin" | "admin";
  } else {
    const merchantGuard = await requireMerchantCookie(request);
    if (!merchantGuard.ok || !merchantGuard.merchant || !merchantGuard.merchantId) {
      if (!discordSession) {
        const res = merchantGuard.response!;
        res.headers.set("Cache-Control", "no-store");
        return res;
      }
      return NextResponse.json(
        { error: "Forbidden." },
        { status: 403, headers: NO_STORE_HEADERS },
      );
    }

    if (resolveMerchantStatus(merchantGuard.merchant) !== "approved") {
      return NextResponse.json(
        { error: "Merchant account is not approved." },
        { status: 403, headers: NO_STORE_HEADERS },
      );
    }

    viewerRole = "merchant";
    sessionMerchantId = merchantGuard.merchantId;
  }

  const url = new URL(request.url);
  const rawGroup = url.searchParams.get("group")?.trim() ?? "";
  const rawOutcome = url.searchParams.get("outcome")?.trim() ?? "";
  const rawMerchantFilter = url.searchParams.get("merchantId")?.trim() ?? "";
  const cursor = url.searchParams.get("cursor")?.trim() || null;
  const rawLimit = Number(url.searchParams.get("limit") ?? String(AUDIT_DEFAULT_PAGE_SIZE));
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(Math.trunc(rawLimit), 1), AUDIT_MAX_PAGE_SIZE)
    : AUDIT_DEFAULT_PAGE_SIZE;

  const fromIso = parseDateBound(url.searchParams.get("from"), "start");
  const toIso = parseDateBound(url.searchParams.get("to"), "end");

  if (rawGroup && !ALLOWED_GROUPS.has(rawGroup)) {
    return NextResponse.json(
      { error: "Invalid action group filter." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  if (rawOutcome && !ALLOWED_OUTCOMES.has(rawOutcome)) {
    return NextResponse.json(
      { error: "Invalid outcome filter." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  if (viewerRole === "merchant") {
    if (rawGroup === "admin") {
      return NextResponse.json(
        { error: "Forbidden." },
        { status: 403, headers: NO_STORE_HEADERS },
      );
    }
    if (rawMerchantFilter && rawMerchantFilter !== sessionMerchantId) {
      return NextResponse.json(
        { error: "Forbidden." },
        { status: 403, headers: NO_STORE_HEADERS },
      );
    }
  }

  try {
    const result = await queryAuditEvents({
      merchantId:
        viewerRole === "merchant"
          ? sessionMerchantId
          : rawMerchantFilter || null,
      excludeAdminInternal: viewerRole === "merchant",
      group: rawGroup ? (rawGroup as AuditActionGroup) : undefined,
      outcome: rawOutcome ? (rawOutcome as AuditOutcome) : undefined,
      fromIso,
      toIso,
      cursor,
      limit,
    });

    return NextResponse.json(
      {
        items: result.items,
        nextCursor: result.nextCursor,
        viewerRole,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    console.error(
      "[dashboard/audit-logs] Failed to query:",
      error instanceof Error ? error.message : "unknown",
    );
    return NextResponse.json(
      { error: "Could not load audit logs." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
