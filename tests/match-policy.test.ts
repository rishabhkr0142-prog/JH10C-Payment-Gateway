import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MATCH_GRACE_AFTER_MS,
  MATCH_SKEW_BEFORE_MS,
  evaluateMatch,
  type MatchOrderInput,
  type MatchPaymentInput,
} from "../lib/inbound/match-policy.ts";

const T0 = Date.parse("2026-12-09T08:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();

function order(over: Partial<MatchOrderInput> = {}): MatchOrderInput {
  return {
    merchantId: "m1",
    status: "pending",
    amountPaise: 100,
    createdAt: iso(T0),
    expiresAt: iso(T0 + 15 * 60 * 1000),
    submittedUtr: "619812143565",
    ...over,
  };
}

function payment(over: Partial<MatchPaymentInput> = {}): MatchPaymentInput {
  return {
    merchantId: "m1",
    utr: "619812143565",
    amountPaise: 100,
    status: "unmatched",
    paymentTimeUtc: iso(T0 + 60 * 1000),
    timeMismatch: false,
    claimedByOrderId: null,
    ...over,
  };
}

const reason = (o: MatchOrderInput, p: MatchPaymentInput, id = "o1") => {
  const d = evaluateMatch(o, id, p);
  return d.ok ? "ok" : d.reason;
};

describe("evaluateMatch", () => {
  it("accepts exact UTR + amount inside the window", () => {
    assert.equal(reason(order(), payment()), "ok");
  });

  it("accepts a legacy 'unclaimed' payment", () => {
    assert.equal(reason(order(), payment({ status: "unclaimed" })), "ok");
  });

  it("rejects wrong UTR", () => {
    assert.equal(reason(order({ submittedUtr: "619812143566" }), payment()), "utr_mismatch");
  });

  it("rejects when no UTR was submitted", () => {
    assert.equal(reason(order({ submittedUtr: null }), payment()), "no_submitted_utr");
    assert.equal(reason(order({ submittedUtr: "  " }), payment()), "no_submitted_utr");
  });

  it("rejects underpayment and overpayment (exact amount only)", () => {
    assert.equal(reason(order(), payment({ amountPaise: 99 })), "amount_mismatch");
    assert.equal(reason(order(), payment({ amountPaise: 101 })), "amount_mismatch");
  });

  it("rejects non-integer amounts", () => {
    assert.equal(reason(order({ amountPaise: 100.5 }), payment({ amountPaise: 100.5 })), "amount_mismatch");
  });

  it("rejects a different merchant's payment", () => {
    assert.equal(reason(order(), payment({ merchantId: "m2" })), "merchant_mismatch");
  });

  it("rejects an order that is not pending", () => {
    assert.equal(reason(order({ status: "paid" }), payment()), "order_not_pending");
    assert.equal(reason(order({ status: "expired" }), payment()), "order_not_pending");
  });

  it("rejects a payment already claimed by another order", () => {
    assert.equal(
      reason(order(), payment({ status: "claimed", claimedByOrderId: "other" })),
      "payment_not_available",
    );
  });

  it("allows resuming a payment this same order already claimed", () => {
    assert.equal(reason(order(), payment({ status: "claimed", claimedByOrderId: "o1" })), "ok");
  });

  it("rejects payments with missing or suspect time", () => {
    assert.equal(reason(order(), payment({ paymentTimeUtc: undefined })), "payment_time_missing");
    assert.equal(reason(order(), payment({ paymentTimeUtc: "garbage" })), "payment_time_missing");
    assert.equal(reason(order(), payment({ timeMismatch: true })), "payment_time_suspect");
  });

  it("rejects an old credit reused for a new order", () => {
    const old = payment({ paymentTimeUtc: iso(T0 - MATCH_SKEW_BEFORE_MS - 1000) });
    assert.equal(reason(order(), old), "payment_before_order");
  });

  it("allows small clock skew before the order", () => {
    const skewed = payment({ paymentTimeUtc: iso(T0 - MATCH_SKEW_BEFORE_MS + 1000) });
    assert.equal(reason(order(), skewed), "ok");
  });

  it("allows a last-minute payment inside the grace, rejects after it", () => {
    const expiresMs = T0 + 15 * 60 * 1000;
    assert.equal(
      reason(order(), payment({ paymentTimeUtc: iso(expiresMs + MATCH_GRACE_AFTER_MS - 1000) })),
      "ok",
    );
    assert.equal(
      reason(order(), payment({ paymentTimeUtc: iso(expiresMs + MATCH_GRACE_AFTER_MS + 1000) })),
      "payment_after_expiry",
    );
  });
});
