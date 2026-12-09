import { NextResponse } from "next/server";
import { log, publicError } from "@/lib/logging";
import { writeAudit } from "@/lib/models/audit";
import {
  expireOrderIfDue,
  findOrderById,
  recordCustomerSubmittedUtr,
} from "@/lib/models/orders";
import { reconcileOrder } from "@/lib/models/reconcile";
import { clientIp, rateLimitAll } from "@/lib/rate-limit";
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
 * format, enforces <= 3 submissions per pending order + strict rate limiting,
 * and records `submittedUtr` + `utrSubmittedAt`. Stage 4: if the DKIM-verified payment
 * is already stored, the order is settled right away; otherwise it settles when the
 * credit email arrives (see `reconcileInboundPayment`).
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

  const rl = await rateLimitAll([
    { key: payUtrKeyOrder(orderId), ...RATE_LIMITS.payUtr.perOrder },
    { key: payUtrKeyIp(ip), ...RATE_LIMITS.payUtr.perIp },
  ]);

  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many UTR submissions. Please wait and try again later." },
      { status: 429, headers: { ...NO_STORE, "Retry-After": String(rl.retryAfterSeconds) } },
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
    if (current.status !== "pending") {
      return NextResponse.json(
        { error: "Order is no longer open for payment." },
        { status: 409, headers: NO_STORE },
      );
    }

    const saved = await recordCustomerSubmittedUtr(orderId, parsed.value.utr);
    if (!saved.ok) {
      if (saved.code === "MAX_SUBMISSIONS") {
        return NextResponse.json(
          { error: "Maximum UTR submissions reached for this order." },
          { status: 429, headers: NO_STORE },
        );
      }
      return NextResponse.json(
        { error: "Order is no longer open for payment." },
        { status: 409, headers: NO_STORE },
      );
    }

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

    let paid = false;
    try {
      const result = await reconcileOrder(orderId);
      paid = result.outcome === "paid" || result.outcome === "already_paid";
    } catch (error) {
      log.error("pay/utr", "Reconcile after UTR submission failed", error);
    }

    return NextResponse.json(
      paid
        ? { ok: true, status: "paid", message: "Payment confirmed." }
        : { ok: true, status: "pending", message: "UTR received. Waiting for payment confirmation." },
      { headers: NO_STORE },
    );
  } catch (error) {
    log.error("pay/utr", "UTR submission failed", error);
    return NextResponse.json({ error: publicError(error) }, { status: 500, headers: NO_STORE });
  }
}
