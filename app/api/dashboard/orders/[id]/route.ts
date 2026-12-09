import { NextResponse } from "next/server";
import { listAuditEventsForOrder } from "@/lib/audit/log";
import { requireMerchantCookie } from "@/lib/auth/gateway-guard";
import { getAuthSession } from "@/lib/auth/guard";
import { NO_STORE_HEADERS, getRole, isAdminOrSuperRole } from "@/lib/auth/roles";
import { resolveMerchantStatus } from "@/lib/models/merchants";
import { expireOrderIfDue, findOrderById } from "@/lib/models/orders";
import { toSafeOrderDetailView } from "@/lib/orders/details-core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/dashboard/orders/[id]
 *
 * Returns a strict secret-free order detail view + related audit trail events.
 * - merchant: only orders belonging to the authenticated session merchantId (404 otherwise)
 * - admin / super_admin: read-only access with identical safe projection
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const discordSession = await getAuthSession();
  const discordRole = discordSession ? await getRole(discordSession) : "merchant";
  const isAdminViewer = Boolean(discordSession && isAdminOrSuperRole(discordRole));

  let sessionMerchantId: string | null = null;

  if (!isAdminViewer) {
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

    sessionMerchantId = merchantGuard.merchantId;
  }

  const { id } = await params;

  try {
    const order = await findOrderById(id);
    if (!order) {
      return NextResponse.json(
        { error: "Order not found." },
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }

    if (!isAdminViewer && (order.merchantId !== sessionMerchantId || order.deletedAt)) {
      return NextResponse.json(
        { error: "Order not found." },
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }

    // Plain DB admins do not see soft-deleted orders; only super_admin can inspect them read-only.
    if (isAdminViewer && discordRole !== "super_admin" && order.deletedAt) {
      return NextResponse.json(
        { error: "Order not found." },
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }

    const current = await expireOrderIfDue(order);
    const orderId = current._id.toString();
    const auditEvents = await listAuditEventsForOrder({
      orderId,
      merchantId: current.merchantId,
      excludeAdminInternal: !isAdminViewer,
    });

    return NextResponse.json(
      {
        order: toSafeOrderDetailView(current),
        auditEvents,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    console.error(
      "[dashboard/orders/[id]] Lookup failed:",
      error instanceof Error ? error.message : "unknown",
    );
    return NextResponse.json(
      { error: "Could not load order details." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
