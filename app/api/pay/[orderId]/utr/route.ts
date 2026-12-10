import { NextResponse } from "next/server";
import { log, publicError } from "@/lib/logging";
import { writeAudit } from "@/lib/models/audit";
import {
  expireOrderIfDue,
  findOrderById,
  recordCustomerSubmittedUtr,
} from "@/lib/models/orders";
import { hasRecentUnclaimedPaymentWithDifferentUtr } from "@/lib/models/payments";
import { reconcileOrder } from "@/lib/models/reconcile";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import {
  RATE_LIMITS,
  payUtrKeyIp,
  payUtrKeyOrder,
} from "@/lib/rate-limit-policy";
import { validateUtrInput } from "@/lib/validation-gateway";

/**
 * POST /api/pay/[orderId]/utr
 *
 * Customer-facing UTR submission on hosted checkout. Validates 12-digit numeric
 * format, allows unlimited retries while `status === "pending"` with light anti-abuse
 * protection (3-second cooldown + max 40 submissions per order; duplicate identical
 * UTR stays idempotent), and reconciles immediately when matching payment exists.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(
  request: Request,
  { params }: { params: Promise<{ orderId: string }> },
) {
  const { orderId } = await params;
  const ip = clientIp(request);

  const ipRl = await rateLimit(
    payUtrKeyIp(ip),
    RATE_LIMITS.payUtr.perIp.limit,
    RATE_LIMITS.payUtr.perIp.windowSeconds,
  );

  if (!ipRl.allowed) {
    const retryAfterSeconds = Math.max(1, Math.ceil((ipRl.resetAt - Date.now()) / 1000));
    return NextResponse.json(
      {
        error: "Please wait a few seconds and try again.",
        retryAfterSeconds,
      },
      { status: 429, headers: { ...NO_STORE, "Retry-After": String(retryAfterSeconds) } },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400, headers: NO_STORE });
  }

  const parsed = validateUtrInput(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400, headers: NO_STORE });
  }

  try {
    const existing = await findOrderById(orderId);
    if (!existing) {
      return NextResponse.json({ error: "Order not found." }, { status: 404, headers: NO_STORE });
    }

    const current = await expireOrderIfDue(existing);
    if (current.status === "paid") {
      return NextResponse.json(
        { error: "This order is already paid." },
        { status: 409, headers: NO_STORE },
      );
    }
    if (current.status !== "pending") {
      return NextResponse.json(
        { error: "Order expired. Please start a new payment." },
        { status: 409, headers: NO_STORE },
      );
    }

    // Enforce hourly anti-abuse cap only for non-idempotent UTR updates.
    if (current.submittedUtr !== parsed.value.utr) {
      const orderRl = await rateLimit(
        payUtrKeyOrder(orderId),
        RATE_LIMITS.payUtr.perOrder.limit,
        RATE_LIMITS.payUtr.perOrder.windowSeconds,
      );
      if (!orderRl.allowed) {
        const retryAfterSeconds = Math.max(1, Math.ceil((orderRl.resetAt - Date.now()) / 1000));
        return NextResponse.json(
          {
            error: "Too many UTR updates for this order. Please wait for payment confirmation.",
            retryAfterSeconds,
          },
          { status: 429, headers: { ...NO_STORE, "Retry-After": String(retryAfterSeconds) } },
        );
      }
    }

    const saved = await recordCustomerSubmittedUtr(orderId, parsed.value.utr);
    if (!saved.ok) {
      if (saved.code === "COOLDOWN") {
        const retryAfterSeconds = saved.retryAfterSeconds ?? RATE_LIMITS.payUtr.cooldownSeconds;
        return NextResponse.json(
          {
            error: "Please wait a few seconds and try again.",
            retryAfterSeconds,
          },
          { status: 429, headers: { ...NO_STORE, "Retry-After": String(retryAfterSeconds) } },
        );
      }
      if (saved.code === "MAX_SUBMISSIONS") {
        const retryAfterSeconds = saved.retryAfterSeconds ?? 60;
        return NextResponse.json(
          {
            error: "Too many UTR updates for this order. Please wait for payment confirmation.",
            retryAfterSeconds,
          },
          { status: 429, headers: { ...NO_STORE, "Retry-After": String(retryAfterSeconds) } },
        );
      }
      if (saved.code === "PAID") {
        return NextResponse.json(
          { error: "This order is already paid." },
          { status: 409, headers: NO_STORE },
        );
      }
      return NextResponse.json(
        { error: "Order expired. Please start a new payment." },
        { status: 409, headers: NO_STORE },
      );
    }

    if (!saved.idempotent) {
      await writeAudit({
        actor: "customer",
        action: "order.utr_submitted",
        merchantId: current.merchantId,
        details: {
          orderId,
          utrLast4: parsed.value.utr.slice(-4),
        },
        ip,
      });
    }

    let paid = false;
    try {
      const result = await reconcileOrder(orderId);
      paid = result.outcome === "paid" || result.outcome === "already_paid";
    } catch (error) {
      log.error("pay/utr", "Reconcile after UTR submission failed", error);
    }

    let amountSeenWithDifferentUtr = false;
    if (!paid) {
      try {
        amountSeenWithDifferentUtr = await hasRecentUnclaimedPaymentWithDifferentUtr({
          merchantId: current.merchantId,
          amountPaise: current.amountPaise,
          submittedUtr: parsed.value.utr,
          createdAt: current.createdAt,
          expiresAt: current.expiresAt,
        });
      } catch {
        amountSeenWithDifferentUtr = false;
      }
    }

    return NextResponse.json(
      paid
        ? {
            ok: true,
            status: "paid",
            amountSeenWithDifferentUtr: false,
            message: "Payment confirmed.",
          }
        : {
            ok: true,
            status: "pending",
            amountSeenWithDifferentUtr,
            message: "UTR received. Checking your payment...",
          },
      { headers: NO_STORE },
    );
  } catch (error) {
    log.error("pay/utr", "UTR submission failed", error);
    return NextResponse.json({ error: publicError(error) }, { status: 500, headers: NO_STORE });
  }
}
