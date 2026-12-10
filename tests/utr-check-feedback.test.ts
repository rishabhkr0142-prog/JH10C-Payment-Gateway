import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  CHECKING_PAYMENT_TITLE,
  DIFFERENT_UTR_HINT_MESSAGE,
  NOT_FOUND_YET_MESSAGE,
  UTR_FAST_POLL_MS,
  UTR_NOT_FOUND_THRESHOLD_MS,
  UTR_SLOW_POLL_MS,
  getCheckoutPollIntervalMs,
  isRecentUnclaimedDifferentUtrPayment,
  resolveUtrCheckStage,
} from "../lib/checkout/utr-check-state.ts";
import { evaluateMatch } from "../lib/inbound/match-policy.ts";

const ROOT = path.resolve(process.cwd());

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

describe("Post-UTR feedback timeline: immediate checking (2s) -> 8s not found yet (5s)", () => {
  it("shows Checking within 8s and flips directly to paid without entering not_found_yet", () => {
    assert.equal(UTR_FAST_POLL_MS, 2000);
    assert.equal(UTR_SLOW_POLL_MS, 5000);
    assert.equal(UTR_NOT_FOUND_THRESHOLD_MS, 8000);

    // Within 8 seconds (e.g., 3s after submit) -> checking
    assert.equal(
      resolveUtrCheckStage({
        status: "pending",
        utrSubmitted: true,
        elapsedSinceSubmitMs: 3000,
      }),
      "checking",
    );
    assert.equal(
      getCheckoutPollIntervalMs({
        status: "pending",
        utrSubmitted: true,
        notFoundYet: false,
      }),
      2000,
    );

    // Becomes paid at 4s (< 8s) -> paid directly, polling stops (null)
    assert.equal(
      resolveUtrCheckStage({
        status: "paid",
        utrSubmitted: true,
        elapsedSinceSubmitMs: 4000,
      }),
      "paid",
    );
    assert.equal(
      getCheckoutPollIntervalMs({
        status: "paid",
        utrSubmitted: true,
        notFoundYet: false,
      }),
      null,
    );
  });

  it("switches to neutral not_found_yet at 8s with 5s background polling and flips to paid later", () => {
    assert.equal(
      resolveUtrCheckStage({
        status: "pending",
        utrSubmitted: true,
        elapsedSinceSubmitMs: 8000,
      }),
      "not_found_yet",
    );
    assert.equal(
      getCheckoutPollIntervalMs({
        status: "pending",
        utrSubmitted: true,
        notFoundYet: true,
      }),
      5000,
    );

    // Later transitions to paid cleanly
    assert.equal(
      resolveUtrCheckStage({
        status: "paid",
        utrSubmitted: true,
        elapsedSinceSubmitMs: 14000,
      }),
      "paid",
    );
    assert.equal(
      getCheckoutPollIntervalMs({
        status: "paid",
        utrSubmitted: true,
        notFoundYet: true,
      }),
      null,
    );
  });

  it("stops polling cleanly on expired, paid, or previewMode and handles visibility changes in PayCheckout", () => {
    assert.equal(
      getCheckoutPollIntervalMs({
        status: "expired",
        utrSubmitted: true,
        notFoundYet: true,
      }),
      null,
    );
    assert.equal(
      getCheckoutPollIntervalMs({
        status: "pending",
        utrSubmitted: true,
        notFoundYet: false,
        previewMode: true,
      }),
      null,
    );

    const paySrc = readWorkspaceFile("components/checkout/pay-checkout.tsx");
    assert.match(paySrc, /CHECKING_PAYMENT_TITLE/);
    assert.match(paySrc, /NOT_FOUND_YET_MESSAGE/);
    assert.match(paySrc, /DIFFERENT_UTR_HINT_MESSAGE/);
    assert.match(paySrc, /Enter UTR again/);
    assert.match(paySrc, /document\.visibilityState === "hidden"/);
    assert.match(paySrc, /stopPolling\(\)/);
    assert.match(paySrc, /document\.removeEventListener\("visibilitychange", onVisibility\)/);
    assert.match(paySrc, /motion-reduce:hidden/);

    // Never uses a "wrong UTR" verdict anywhere in checkout UI or state copy
    assert.equal(/wrong utr/i.test(paySrc), false);
    assert.equal(/wrong utr/i.test(NOT_FOUND_YET_MESSAGE), false);
    assert.equal(/wrong utr/i.test(CHECKING_PAYMENT_TITLE), false);
    assert.equal(/wrong utr/i.test(DIFFERENT_UTR_HINT_MESSAGE), false);
  });
});

describe("Different-UTR same-amount hint scoping, privacy, and unchanged matching", () => {
  const nowMs = Date.parse("2026-12-10T12:03:00.000Z");
  const baseOrder = {
    merchantId: "merchant_A",
    amountPaise: 30000,
    submittedUtr: "111122223333",
    createdAt: "2026-12-10T12:00:00.000Z",
    expiresAt: "2026-12-10T12:05:00.000Z",
  };

  it("returns true ONLY for same merchant, same exact amount, recent unclaimed payment with different UTR", () => {
    // True case: merchant A, exact Rs 300 (30000), unclaimed, different UTR
    assert.equal(
      isRecentUnclaimedDifferentUtrPayment(
        {
          merchantId: "merchant_A",
          amountPaise: 30000,
          utr: "999988887777",
          status: "unmatched",
          claimedByOrderId: null,
          paymentTimeUtc: "2026-12-10T12:02:00.000Z",
        },
        baseOrder,
        nowMs,
      ),
      true,
    );

    // Other merchant (merchant B) -> false
    assert.equal(
      isRecentUnclaimedDifferentUtrPayment(
        {
          merchantId: "merchant_B",
          amountPaise: 30000,
          utr: "999988887777",
          status: "unmatched",
          claimedByOrderId: null,
          paymentTimeUtc: "2026-12-10T12:02:00.000Z",
        },
        baseOrder,
        nowMs,
      ),
      false,
    );

    // Different amount -> false
    assert.equal(
      isRecentUnclaimedDifferentUtrPayment(
        {
          merchantId: "merchant_A",
          amountPaise: 30100,
          utr: "999988887777",
          status: "unmatched",
          claimedByOrderId: null,
          paymentTimeUtc: "2026-12-10T12:02:00.000Z",
        },
        baseOrder,
        nowMs,
      ),
      false,
    );

    // Already claimed by another order -> false
    assert.equal(
      isRecentUnclaimedDifferentUtrPayment(
        {
          merchantId: "merchant_A",
          amountPaise: 30000,
          utr: "999988887777",
          status: "claimed",
          claimedByOrderId: "order_other",
          paymentTimeUtc: "2026-12-10T12:02:00.000Z",
        },
        baseOrder,
        nowMs,
      ),
      false,
    );

    // Old payment outside order window -> false
    assert.equal(
      isRecentUnclaimedDifferentUtrPayment(
        {
          merchantId: "merchant_A",
          amountPaise: 30000,
          utr: "999988887777",
          status: "unmatched",
          claimedByOrderId: null,
          paymentTimeUtc: "2026-12-10T10:00:00.000Z",
        },
        baseOrder,
        nowMs,
      ),
      false,
    );
  });

  it("keeps strict matching rules untouched and exposes boolean amountSeenWithDifferentUtr only", () => {
    // Even when exact amount unclaimed payment exists with another UTR, matching rejects!
    const matchDecision = evaluateMatch(
      {
        merchantId: "merchant_A",
        status: "pending",
        amountPaise: 30000,
        createdAt: "2026-12-10T12:00:00.000Z",
        expiresAt: "2026-12-10T12:05:00.000Z",
        submittedUtr: "111122223333",
      },
      "order_1",
      {
        merchantId: "merchant_A",
        utr: "999988887777",
        amountPaise: 30000,
        status: "unmatched",
        paymentTimeUtc: "2026-12-10T12:02:00.000Z",
      },
    );
    assert.deepEqual(matchDecision, { ok: false, reason: "utr_mismatch" });

    const statusSrc = readWorkspaceFile("app/api/pay/[orderId]/status/route.ts");
    assert.match(statusSrc, /amountSeenWithDifferentUtr/);
    assert.equal(statusSrc.includes("payer"), false);

    const utrSrc = readWorkspaceFile("app/api/pay/[orderId]/utr/route.ts");
    assert.match(utrSrc, /amountSeenWithDifferentUtr/);
  });
});
