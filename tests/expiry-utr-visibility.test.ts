import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  HIDDEN_NO_UTR_CLEANUP_AFTER_MINUTES,
  MAX_UTR_SUBMISSIONS_PER_ORDER,
  ORDER_EXPIRY_MINUTES,
  ORDER_EXPIRY_MS,
  ORDER_EXPIRY_SECONDS,
  UTR_COOLDOWN_MS,
  UTR_COOLDOWN_SECONDS,
} from "../lib/orders/constants.ts";
import {
  VISIBLE_ORDER_FILTER,
  isOrderVisibleInList,
} from "../lib/orders/details-core.ts";
import { RATE_LIMITS } from "../lib/rate-limit-policy.ts";
import { buildAiIntegrationPrompt } from "../lib/setup/guide-content.ts";
import { validateCreateOrder } from "../lib/validation-gateway.ts";

const ROOT = path.resolve(process.cwd());

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

describe("5-minute order expiry, unlimited UTR anti-abuse, and UTR-only order visibility", () => {
  it("defines shared ORDER_EXPIRY_SECONDS = 300 and uses it without hardcoded 15-minute expiry", () => {
    assert.equal(ORDER_EXPIRY_SECONDS, 300);
    assert.equal(ORDER_EXPIRY_MINUTES, 5);
    assert.equal(ORDER_EXPIRY_MS, 300_000);
    assert.equal(UTR_COOLDOWN_SECONDS, 3);
    assert.equal(UTR_COOLDOWN_MS, 3_000);
    assert.equal(MAX_UTR_SUBMISSIONS_PER_ORDER, 40);
    assert.equal(HIDDEN_NO_UTR_CLEANUP_AFTER_MINUTES, 1440);

    const createRouteSrc = readWorkspaceFile("app/api/orders/route.ts");
    assert.match(createRouteSrc, /ORDER_EXPIRY_MS/);
    assert.equal(createRouteSrc.includes("15 * 60"), false);

    const statusRouteSrc = readWorkspaceFile("app/api/pay/[orderId]/status/route.ts");
    assert.match(statusRouteSrc, /ORDER_EXPIRY_SECONDS/);

    const customExpiryRejected = validateCreateOrder({
      amountPaise: 30000,
      externalOrderId: "ord_custom_exp_1",
      expiresAt: "2099-01-01T00:00:00.000Z",
    });
    assert.equal(customExpiryRejected.ok, false);

    const docsSrc = readWorkspaceFile("app/docs/page.tsx");
    assert.equal(/15-minute|15 minute/i.test(docsSrc), false);

    const setupSrc = readWorkspaceFile("app/dashboard/setup/page.tsx");
    assert.equal(/15-min|15 minute/i.test(setupSrc), false);
    assert.equal(/maximum 3 submissions|max 3 UTR/i.test(setupSrc), false);

    const prompt = buildAiIntegrationPrompt("https://jh10cpay.online");
    assert.equal(/15 minute|at most 3 times|3-UTR limit/i.test(prompt), false);
    assert(prompt.includes("5 minutes (300 seconds)"));
    assert(prompt.includes("Orders list after the customer submits a UTR"));
  });

  it("enforces light server-side UTR anti-abuse (3s cooldown, 40 per order, idempotent repeat)", () => {
    assert.equal(RATE_LIMITS.payUtr.cooldownSeconds, 3);
    assert.equal(RATE_LIMITS.payUtr.perOrder.limit, 40);
    assert(RATE_LIMITS.payUtr.perIp.limit >= 40);

    const utrRouteSrc = readWorkspaceFile("app/api/pay/[orderId]/utr/route.ts");
    assert.match(utrRouteSrc, /retryAfterSeconds/);
    assert.match(utrRouteSrc, /saved\.code === "COOLDOWN"/);
    assert.match(utrRouteSrc, /saved\.code === "MAX_SUBMISSIONS"/);
    assert.match(utrRouteSrc, /Please wait a few seconds and try again\./);
    assert.match(utrRouteSrc, /Order expired\. Please start a new payment\./);

    const ordersModelSrc = readWorkspaceFile("lib/models/orders.ts");
    assert.match(ordersModelSrc, /current\.submittedUtr === utr[\s\S]*idempotent: true/);
  });

  it("hides no-UTR orders from merchant and admin lists while keeping paid and UTR-submitted orders", () => {
    assert.equal(
      isOrderVisibleInList({ status: "pending", utrSubmissionsCount: 0, submittedUtr: null }),
      false,
    );
    assert.equal(
      isOrderVisibleInList({ status: "expired", utrSubmissionsCount: 0, submittedUtr: "" }),
      false,
    );
    assert.equal(
      isOrderVisibleInList({
        status: "pending",
        utrSubmissionsCount: 1,
        submittedUtr: "412345678901",
      }),
      true,
    );
    assert.equal(
      isOrderVisibleInList({
        status: "expired",
        utrSubmissionsCount: 2,
        submittedUtr: "412345678909",
      }),
      true,
    );
    assert.equal(
      isOrderVisibleInList({ status: "paid", utrSubmissionsCount: 0, submittedUtr: null }),
      true,
    );

    assert.equal(Array.isArray(VISIBLE_ORDER_FILTER.$or), true);

    const ordersModelSrc = readWorkspaceFile("lib/models/orders.ts");
    const merchantListFn = ordersModelSrc.match(/export async function listOrdersForMerchant[\s\S]*?\n\}/);
    const totalsFn = ordersModelSrc.match(/export async function merchantTotals[\s\S]*?\n\}/);
    const adminIdx = ordersModelSrc.indexOf("export async function listOrdersForAdmin");
    const bulkIdx = ordersModelSrc.indexOf("export interface BulkDeleteSkippedItem");
    assert.ok(merchantListFn && totalsFn && adminIdx >= 0 && bulkIdx > adminIdx);
    const adminListFn = ordersModelSrc.slice(adminIdx, bulkIdx);
    assert.match(merchantListFn[0], /VISIBLE_ORDER_FILTER/);
    assert.match(totalsFn[0], /VISIBLE_ORDER_FILTER/);
    assert.match(adminListFn, /VISIBLE_ORDER_FILTER/);

    // Direct lookup & matching do NOT restrict by dashboard visibility filter.
    const findByIdFn = ordersModelSrc.match(/export async function findOrderById[\s\S]*?\n\}/);
    assert.ok(findByIdFn);
    assert.equal(findByIdFn[0].includes("VISIBLE_ORDER_FILTER"), false);

    const emptyStatePage = readWorkspaceFile("app/dashboard/orders/page.tsx");
    assert.match(emptyStatePage, /Orders appear here after the customer submits a UTR\./);
  });

  it("cleans hidden no-UTR expired orders older than 24h in background for all approved merchants", () => {
    const ordersModelSrc = readWorkspaceFile("lib/models/orders.ts");
    assert.match(ordersModelSrc, /HIDDEN_NO_UTR_CLEANUP_AFTER_MINUTES/);
    assert.match(ordersModelSrc, /buildAutoDeleteEligibilityFilter/);
    assert.equal(
      ordersModelSrc.includes('"autoDeleteExpired.enabled": true'),
      false,
      "cron batch should check all approved merchants so >24h hidden no-UTR orders clean up too",
    );
  });
});
