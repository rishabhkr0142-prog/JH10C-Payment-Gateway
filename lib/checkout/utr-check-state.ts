import {
  MATCH_GRACE_AFTER_MS,
  MATCH_SKEW_BEFORE_MS,
} from "../inbound/match-policy.ts";
import type { OrderStatus, PaymentDocument } from "../models/gateway-types.ts";

/**
 * Pure customer post-UTR feedback states, polling intervals (2s -> 8s -> 5s),
 * and read-only server hint predicate (`amountSeenWithDifferentUtr`).
 *
 * Never alters payment matching logic and never exposes another payment's UTR or payer details.
 */

export const UTR_FAST_POLL_MS = 2000;
export const UTR_SLOW_POLL_MS = 5000;
export const UTR_IDLE_POLL_MS = 4000;
export const UTR_NOT_FOUND_THRESHOLD_MS = 8000;

export const CHECKING_PAYMENT_TITLE = "Checking your payment...";
export const NOT_FOUND_YET_MESSAGE =
  "We could not find this payment yet. If you already paid, please wait a little longer. If you typed the UTR by mistake, enter it again.";
export const DIFFERENT_UTR_HINT_MESSAGE =
  "A payment of this amount was received, but with a different UTR. Please check your UTR.";

export type UtrCheckStage = "idle" | "checking" | "not_found_yet" | "paid" | "expired";

export function resolveUtrCheckStage(params: {
  status: OrderStatus;
  utrSubmitted: boolean;
  elapsedSinceSubmitMs: number;
}): UtrCheckStage {
  if (params.status === "paid") return "paid";
  if (params.status !== "pending") return "expired";
  if (!params.utrSubmitted) return "idle";
  if (params.elapsedSinceSubmitMs >= UTR_NOT_FOUND_THRESHOLD_MS) {
    return "not_found_yet";
  }
  return "checking";
}

export function getCheckoutPollIntervalMs(params: {
  status: OrderStatus;
  utrSubmitted: boolean;
  notFoundYet: boolean;
  previewMode?: boolean;
}): number | null {
  if (params.previewMode || params.status !== "pending") {
    return null;
  }
  if (!params.utrSubmitted) {
    return UTR_IDLE_POLL_MS;
  }
  return params.notFoundYet ? UTR_SLOW_POLL_MS : UTR_FAST_POLL_MS;
}

/**
 * Pure check for whether an unclaimed recent payment matches this merchant & exact
 * amount with a *different* UTR than the customer's submitted UTR.
 * Strictly read-only hint; never used to claim or auto-match any payment.
 */
export function isRecentUnclaimedDifferentUtrPayment(
  payment: Pick<
    PaymentDocument,
    | "merchantId"
    | "amountPaise"
    | "utr"
    | "status"
    | "claimedByOrderId"
    | "paymentTimeUtc"
    | "receivedAt"
    | "createdAt"
  >,
  order: {
    merchantId: string;
    amountPaise: number;
    submittedUtr: string;
    createdAt: string;
    expiresAt: string;
  },
  nowMs = Date.now(),
): boolean {
  if (!order.submittedUtr || !payment.utr) return false;
  if (payment.merchantId !== order.merchantId) return false;
  if (payment.amountPaise !== order.amountPaise) return false;
  if (payment.status !== "unmatched" && payment.status !== "unclaimed") return false;
  if (payment.claimedByOrderId) return false;
  if (payment.utr === order.submittedUtr) return false;

  const rawPaymentTime = payment.paymentTimeUtc || payment.receivedAt || payment.createdAt;
  if (!rawPaymentTime) return false;
  const paymentMs = new Date(rawPaymentTime).getTime();
  if (!Number.isFinite(paymentMs)) return false;

  const createdMs = new Date(order.createdAt).getTime();
  const expiresMs = new Date(order.expiresAt).getTime();
  const windowStartMs = Number.isFinite(createdMs)
    ? createdMs - MATCH_SKEW_BEFORE_MS
    : nowMs - 15 * 60 * 1000;
  const windowEndMs =
    Math.max(nowMs, Number.isFinite(expiresMs) ? expiresMs : nowMs) + MATCH_GRACE_AFTER_MS;

  return paymentMs >= windowStartMs && paymentMs <= windowEndMs;
}
