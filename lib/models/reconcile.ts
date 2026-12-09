import "server-only";

import type { ObjectId, WithId } from "mongodb";
import { evaluateMatch, type MatchRejectReason } from "@/lib/inbound/match-policy";
import { writeAudit } from "@/lib/models/audit";
import type { OrderDocument, PaymentDocument } from "@/lib/models/gateway-types";
import { findOrderById, ordersCollection } from "@/lib/models/orders";
import { findPaymentByUtr, paymentsCollection } from "@/lib/models/payments";

/**
 * Stage 4 reconciliation: settle a pending order against a DKIM-verified payment.
 *
 * Two triggers call this, because either side can arrive first:
 *   - customer submits a UTR            -> `reconcileOrder(orderId)`
 *   - FamApp credit email is ingested   -> `reconcileInboundPayment(merchantId, utr)`
 *
 * Atomicity without multi-document transactions (works on any Mongo tier):
 *   1. CLAIM the payment: one conditional update (free -> claimed, owner = order).
 *      Only one caller can win it, so a payment can never settle two orders.
 *   2. MARK the order paid: conditional update (pending -> paid). The partial unique
 *      index `order_merchant_utr_unique` additionally refuses a second order with
 *      the same UTR for the same merchant.
 *   3. If step 2 fails, RELEASE the claim we made so the payment stays unmatched.
 * If the process dies between 1 and 2, the next reconcile of that order sees
 * "claimed by this order" and finishes step 2 (see `resumingOwnClaim` in the policy).
 */

export type ReconcileOutcome =
  | { outcome: "paid"; orderId: string; paymentId: string }
  | { outcome: "already_paid"; orderId: string }
  | { outcome: "no_match"; reason: MatchRejectReason | "order_not_found" | "payment_not_received" | "no_pending_order" | "lost_race" | "utr_already_used" };

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: number }).code === 11000
  );
}

async function settle(
  order: WithId<OrderDocument>,
  payment: WithId<PaymentDocument>,
): Promise<ReconcileOutcome> {
  const orderId = order._id.toString();
  const paymentId = payment._id.toString();
  const payments = await paymentsCollection();
  const orders = await ordersCollection();
  const now = new Date().toISOString();

  const resuming = payment.status === "claimed" && payment.claimedByOrderId === orderId;
  let weClaimed = false;

  if (!resuming) {
    const claimed = await payments.findOneAndUpdate(
      {
        _id: payment._id as ObjectId,
        status: { $in: ["unmatched", "unclaimed"] },
        $or: [{ claimedByOrderId: null }, { claimedByOrderId: { $exists: false } }],
      },
      { $set: { status: "claimed", claimedByOrderId: orderId, claimedAt: now } },
      { returnDocument: "after", includeResultMetadata: false },
    );
    if (!claimed) return { outcome: "no_match", reason: "lost_race" };
    weClaimed = true;
  }

  const release = async () => {
    if (!weClaimed) return;
    await payments.updateOne(
      { _id: payment._id as ObjectId, status: "claimed", claimedByOrderId: orderId },
      { $set: { status: "unmatched", claimedByOrderId: null }, $unset: { claimedAt: "" } },
    );
  };

  try {
    const paid = await orders.findOneAndUpdate(
      { _id: order._id, status: "pending", deletedAt: null },
      {
        $set: {
          status: "paid",
          paidAt: now,
          utr: payment.utr,
          paymentId,
          amountLock: null,
        },
      },
      { returnDocument: "after", includeResultMetadata: false },
    );

    if (!paid) {
      await release();
      return { outcome: "no_match", reason: "order_not_pending" };
    }
  } catch (error) {
    await release();
    if (isDuplicateKeyError(error)) return { outcome: "no_match", reason: "utr_already_used" };
    throw error;
  }

  await writeAudit({
    actor: "system:reconcile",
    role: "system",
    action: "order.paid",
    targetType: "order",
    targetId: orderId,
    merchantId: order.merchantId,
    outcome: "success",
    details: {
      orderId,
      paymentId,
      utrLast4: payment.utr.slice(-4),
      amountPaise: payment.amountPaise,
    },
  });

  return { outcome: "paid", orderId, paymentId };
}

/** Trigger A: the customer just submitted (or re-checks) a UTR for this order. */
export async function reconcileOrder(orderId: string): Promise<ReconcileOutcome> {
  const order = await findOrderById(orderId);
  if (!order || order.deletedAt) return { outcome: "no_match", reason: "order_not_found" };
  if (order.status === "paid") return { outcome: "already_paid", orderId };

  const submitted = (order.submittedUtr ?? "").trim();
  if (!submitted) return { outcome: "no_match", reason: "no_submitted_utr" };

  const payment = await findPaymentByUtr(order.merchantId, submitted);
  if (!payment) return { outcome: "no_match", reason: "payment_not_received" };

  const decision = evaluateMatch(order, orderId, payment);
  if (!decision.ok) return { outcome: "no_match", reason: decision.reason };

  return settle(order, payment);
}

/** Trigger B: a verified credit was just stored; settle the order waiting for it, if any. */
export async function reconcileInboundPayment(
  merchantId: string,
  utr: string,
): Promise<ReconcileOutcome> {
  const payment = await findPaymentByUtr(merchantId, utr);
  if (!payment) return { outcome: "no_match", reason: "payment_not_received" };

  const orders = await ordersCollection();
  const order = await orders.findOne(
    {
      merchantId,
      status: "pending",
      deletedAt: null,
      submittedUtr: utr,
      amountPaise: payment.amountPaise,
    },
    { sort: { createdAt: 1 } },
  );
  if (!order) return { outcome: "no_match", reason: "no_pending_order" };

  const decision = evaluateMatch(order, order._id.toString(), payment);
  if (!decision.ok) return { outcome: "no_match", reason: decision.reason };

  return settle(order, payment);
}
