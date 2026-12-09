import { NextResponse } from "next/server";
import { NO_STORE_HEADERS, requireAdminOrSuper } from "@/lib/auth/roles";
import { log, publicError } from "@/lib/logging";
import { listOrdersForAdmin } from "@/lib/models/orders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/admin/orders
 * Read-only orders list for `admin` and `super_admin`. No secrets included.
 */
export async function GET(request: Request) {
  const guard = await requireAdminOrSuper(request);
  if (!guard.ok) return guard.response;

  const url = new URL(request.url);
  const status = url.searchParams.get("status") ?? undefined;
  const limit = Number(url.searchParams.get("limit") ?? "50") || 50;

  try {
    const orders = await listOrdersForAdmin({
      status,
      limit,
      includeDeleted: guard.role === "super_admin",
    });
    return NextResponse.json({ orders }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    log.error("admin/orders", "Failed to list orders", error);
    return NextResponse.json(
      { error: publicError(error, "Could not load orders.") },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
