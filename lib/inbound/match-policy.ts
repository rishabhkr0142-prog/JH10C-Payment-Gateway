/**
 * Pure matching policy for Stage 4 (no DB, no `server-only`, unit-testable).
 *
 * A DKIM-verified FamApp credit may settle a pending order only when ALL hold:
 *   - same merchant
 *   - order is still `pending`
 *   - the UTR the customer submitted equals the payment UTR
 *   - amountPaise is EXACTLY equal (no under/over payment auto-settles)
 *   - the payment is still free (or already claimed by this very order: crash-resume)
 *   - the payment time is known, its email Date/body time did not disagree
 *     (`timeMismatch`), and it falls inside the order's validity window
 *
 * The time window stops a customer from submitting the UTR of an OLD, unrelated
 * credit of the same amount to get an order marked paid.
 */

/** Payment may be stamped slightly before the order (clock skew between systems). */
export const MATCH_SKEW_BEFORE_MS = 2 * 60 * 1000;
/** Payment may land slightly after the order expired (customer paid at the last minute). */
export const MATCH_GRACE_AFTER_MS = 5 * 60 * 1000;

export type MatchRejectReason =
  | "merchant_mismatch"
  | "order_not_pending"
  | "no_submitted_utr"
  | "utr_mismatch"
  | "amount_mismatch"
  | "payment_not_available"
  | "payment_time_missing"
  | "payment_time_suspect"
  | "payment_before_order"
  | "payment_after_expiry";

export type MatchDecision = { ok: true } | { ok: false; reason: MatchRejectReason };

export interface MatchOrderInput {
  merchantId: string;
  status: string;
  amountPaise: number;
  createdAt: string;
  expiresAt: string;
  submittedUtr?: string | null;
}

export interface MatchPaymentInput {
  merchantId: string;
  utr: string;
  amountPaise: number;
  status: string;
  paymentTimeUtc?: string;
  timeMismatch?: boolean;
  claimedByOrderId?: string | null;
}

export function evaluateMatch(
  order: MatchOrderInput,
  orderId: string,
  payment: MatchPaymentInput,
): MatchDecision {
  if (order.merchantId !== payment.merchantId) return { ok: false, reason: "merchant_mismatch" };
  if (order.status !== "pending") return { ok: false, reason: "order_not_pending" };

  const submitted = (order.submittedUtr ?? "").trim();
  if (!submitted) return { ok: false, reason: "no_submitted_utr" };
  if (submitted !== payment.utr) return { ok: false, reason: "utr_mismatch" };

  if (
    !Number.isInteger(order.amountPaise) ||
    !Number.isInteger(payment.amountPaise) ||
    order.amountPaise !== payment.amountPaise
  ) {
    return { ok: false, reason: "amount_mismatch" };
  }

  const resumingOwnClaim = payment.status === "claimed" && payment.claimedByOrderId === orderId;
  const free = payment.status === "unmatched" || payment.status === "unclaimed";
  if (!free && !resumingOwnClaim) return { ok: false, reason: "payment_not_available" };

  if (!payment.paymentTimeUtc) return { ok: false, reason: "payment_time_missing" };
  if (payment.timeMismatch) return { ok: false, reason: "payment_time_suspect" };

  const paidMs = Date.parse(payment.paymentTimeUtc);
  const createdMs = Date.parse(order.createdAt);
  const expiresMs = Date.parse(order.expiresAt);
  if (!Number.isFinite(paidMs) || !Number.isFinite(createdMs) || !Number.isFinite(expiresMs)) {
    return { ok: false, reason: "payment_time_missing" };
  }

  if (paidMs < createdMs - MATCH_SKEW_BEFORE_MS) return { ok: false, reason: "payment_before_order" };
  if (paidMs > expiresMs + MATCH_GRACE_AFTER_MS) return { ok: false, reason: "payment_after_expiry" };

  return { ok: true };
}
