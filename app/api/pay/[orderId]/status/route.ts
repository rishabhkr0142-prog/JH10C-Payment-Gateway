import { NextResponse } from "next/server";
import { log, publicError } from "@/lib/logging";
import { expireOrderIfDue, findOrderById } from "@/lib/models/orders";
import { hasRecentUnclaimedPaymentWithDifferentUtr } from "@/lib/models/payments";
import { ORDER_EXPIRY_SECONDS } from "@/lib/orders/constants";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { RATE_LIMITS, payStatusKeyIp } from "@/lib/rate-limit-policy";

/**
 * GET /api/pay/[orderId]/status
 *
 * Public polling endpoint for hosted checkout. Returns ONLY
 * `{ status, expiresAt, secondsLeft }` (never leaks UPI ID or merchant info).
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(
  request: Request,
  { params }: { params: Promise<{ orderId: string }> },
) {
  const ip = clientIp(request);
  const rl = await rateLimit(
    payStatusKeyIp(ip),
    RATE_LIMITS.payStatus.perIp.limit,
    RATE_LIMITS.payStatus.perIp.windowSeconds,
  );

  if (!rl.allowed) {
    const retryAfter = Math.max(1, Math.ceil((rl.resetAt - Date.now()) / 1000));
    return NextResponse.json(
      { error: "Too many status requests. Please slow down." },
      { status: 429, headers: { ...NO_STORE, "Retry-After": String(retryAfter) } },
    );
  }

  const { orderId } = await params;

  try {
    const order = await findOrderById(orderId);
    if (!order) {
      return NextResponse.json({ error: "Order not found." }, { status: 404, headers: NO_STORE });
    }

    const current = await expireOrderIfDue(order);
    const expiresMs = new Date(current.expiresAt).getTime();
    const rawSecondsLeft = Number.isFinite(expiresMs)
      ? Math.floor((expiresMs - Date.now()) / 1000)
      : ORDER_EXPIRY_SECONDS;
    const secondsLeft = current.status === "pending" ? Math.max(0, rawSecondsLeft) : 0;

    let amountSeenWithDifferentUtr = false;
    if (current.status === "pending" && current.submittedUtr) {
      try {
        amountSeenWithDifferentUtr = await hasRecentUnclaimedPaymentWithDifferentUtr({
          merchantId: current.merchantId,
          amountPaise: current.amountPaise,
          submittedUtr: current.submittedUtr,
          createdAt: current.createdAt,
          expiresAt: current.expiresAt,
        });
      } catch {
        amountSeenWithDifferentUtr = false;
      }
    }

    return NextResponse.json(
      {
        status: current.status,
        expiresAt: current.expiresAt,
        secondsLeft,
        amountSeenWithDifferentUtr,
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    log.error("pay/status", "Status lookup failed", error);
    return NextResponse.json({ error: publicError(error) }, { status: 500, headers: NO_STORE });
  }
}
