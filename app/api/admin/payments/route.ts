import { NextResponse } from "next/server";
import { NO_STORE_HEADERS, requireAdminOrSuper } from "@/lib/auth/roles";
import { log, publicError } from "@/lib/logging";
import { listPaymentsForAdmin } from "@/lib/models/payments";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/admin/payments
 * Read-only unmatched/recent payments list for `admin` and `super_admin`.
 */
export async function GET(request: Request) {
  const guard = await requireAdminOrSuper(request);
  if (!guard.ok) return guard.response;

  const url = new URL(request.url);
  const status = url.searchParams.get("status") ?? undefined;
  const limit = Number(url.searchParams.get("limit") ?? "50") || 50;

  try {
    const payments = await listPaymentsForAdmin({ status, limit });
    return NextResponse.json({ payments }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    log.error("admin/payments", "Failed to list payments", error);
    return NextResponse.json(
      { error: publicError(error, "Could not load payments.") },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
