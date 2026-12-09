/**
 * POST /api/orders/[orderId]/verify  (Stage 4)
 *
 * Re-checks one order against the DKIM-verified payments stored for its merchant.
 * Safe to call repeatedly (e.g. checkout polling): settlement is atomic, a payment
 * can only ever settle one order, and a paid order stays paid.
 *
 * It never trusts anything from the caller: the UTR and amount come from the order
 * row, the payment comes from a DKIM-verified email. The response only reveals the
 * order's status, never why a match failed.
 *
 * Signed webhook delivery for the "paid" event is Stage 4b.
 */

import { NextResponse } from "next/server";
import { log, publicError } from "@/lib/logging";
import { expireOrderIfDue, findOrderById } from "@/lib/models/orders";
import { reconcileOrder } from "@/lib/models/reconcile";
import { clientIp, rateLimitAll } from "@/lib/rate-limit";
import { RATE_LIMITS, payUtrKeyIp, payUtrKeyOrder } from "@/lib/rate-limit-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(
  request: Request,
  { params }: { params: Promise<{ orderId: string }> },
) {
  const { orderId } = await params;
  const ip = clientIp(request);

  const rl = await rateLimitAll([
    { key: `verify:${payUtrKeyOrder(orderId)}`, limit: 60, windowSeconds: 60 * 60 },
    { key: `verify:${payUtrKeyIp(ip)}`, ...RATE_LIMITS.payUtr.perIp },
  ]);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many checks. Please wait and try again." },
      { status: 429, headers: { ...NO_STORE, "Retry-After": String(rl.retryAfterSeconds) } },
    );
  }

  try {
    const existing = await findOrderById(orderId);
    if (!existing) {
      return NextResponse.json({ error: "Order not found." }, { status: 404, headers: NO_STORE });
    }

    const current = await expireOrderIfDue(existing);
    if (current.status === "pending") {
      await reconcileOrder(orderId);
    }

    const latest = (await findOrderById(orderId)) ?? current;
    return NextResponse.json(
      { orderId, status: latest.status, paidAt: latest.paidAt },
      { headers: NO_STORE },
    );
  } catch (error) {
    log.error("api/orders/verify", "Verification failed", error);
    return NextResponse.json({ error: publicError(error) }, { status: 500, headers: NO_STORE });
  }
}
