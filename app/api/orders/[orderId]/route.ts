import { NextResponse } from "next/server";
import { requireApiKey } from "@/lib/auth/gateway-guard";
import { log, publicError } from "@/lib/logging";
import { merchantIdString } from "@/lib/models/merchants";
import { expireOrderIfDue, findOrderById } from "@/lib/models/orders";

/**
 * GET /api/orders/[orderId]
 *
 * Returns order details for the owning merchant's API key only (returns 404
 * for unknown IDs and other merchants' orders to avoid leaking existence).
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(
  request: Request,
  { params }: { params: Promise<{ orderId: string }> },
) {
  const auth = await requireApiKey(request);
  if (!auth.ok || !auth.merchant) return auth.response!;

  const { orderId } = await params;
  const merchantId = merchantIdString(auth.merchant);

  try {
    const order = await findOrderById(orderId);
    if (!order || order.merchantId !== merchantId) {
      return NextResponse.json({ error: "Order not found." }, { status: 404, headers: NO_STORE });
    }

    const current = await expireOrderIfDue(order);

    const payload: {
      orderId: string;
      externalOrderId: string;
      amountPaise: number;
      status: string;
      expiresAt: string;
      paidAt: string | null;
      utr?: string | null;
    } = {
      orderId: current._id.toString(),
      externalOrderId: current.externalOrderId,
      amountPaise: current.amountPaise,
      status: current.status,
      expiresAt: current.expiresAt,
      paidAt: current.paidAt ?? null,
    };

    if (current.status === "paid") {
      payload.utr = current.utr;
    }

    return NextResponse.json(payload, { headers: NO_STORE });
  } catch (error) {
    log.error("api/orders/[orderId]", "Order lookup failed", error);
    return NextResponse.json({ error: publicError(error) }, { status: 500, headers: NO_STORE });
  }
}
