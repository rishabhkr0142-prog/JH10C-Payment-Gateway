import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { MERCHANT_SIDEBAR_ITEMS } from "../lib/console-nav.ts";
import {
  computeOrderItemsBreakdown,
  toSafeOrderDetailView,
} from "../lib/orders/details-core.ts";
import {
  buildAiIntegrationPrompt,
  buildIntegrationSnippets,
} from "../lib/setup/guide-content.ts";
import { validateCreateOrder } from "../lib/validation-gateway.ts";

const ROOT = path.resolve(process.cwd());

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

describe("Order detail, isolation, and Views without external redirects", () => {
  it("replaces Open with internal /dashboard/orders/[id] View link and keeps Copy link only for pending orders", () => {
    const tableSrc = readWorkspaceFile("components/merchant/orders-table.tsx");
    assert.match(tableSrc, /const detailHref = `\/dashboard\/orders\/\$\{encodeURIComponent\(order\.orderId\)\}`/);
    assert.match(tableSrc, />[\s\n]*View[\s\n]*</);
    assert.equal(tableSrc.includes("/pay/${"), false, "Orders table must not link directly to /pay/ or external returnUrl");
    assert.match(tableSrc, /order\.status === "pending" && order\.checkoutUrl/);

    const ordersPageSrc = readWorkspaceFile("app/dashboard/orders/page.tsx");
    assert.equal(ordersPageSrc.includes("Open checkout page"), false);
  });

  it("enforces session merchant isolation and redacts secrets/full UTR on GET /api/dashboard/orders/[id]", () => {
    const apiSrc = readWorkspaceFile("app/api/dashboard/orders/[id]/route.ts");
    assert.match(apiSrc, /requireMerchantCookie\(request\)/);
    assert.match(apiSrc, /order\.merchantId !== sessionMerchantId[\s\S]*status:\s*404/);
    assert.match(apiSrc, /NO_STORE_HEADERS/);
    assert.match(apiSrc, /toSafeOrderDetailView/);

    const safe = toSafeOrderDetailView({
      _id: { toString: () => "67a9f10b4c12ab0012345678" },
      merchantId: "merch_1",
      externalOrderId: "ext_900",
      upiIdSnapshot: "secretstore@fam",
      merchantNameSnapshot: "Acme",
      description: "Pro Plan",
      items: [
        { name: "Pro Plan", category: "SaaS", quantity: 1, unitAmountPaise: 25000 },
      ],
      amountPaise: 30000,
      baseAmountPaise: 30000,
      amountLock: null,
      status: "paid",
      expiresAt: "2026-12-09T12:15:00.000Z",
      createdAt: "2026-12-09T12:00:00.000Z",
      paidAt: "2026-12-09T12:03:00.000Z",
      utr: "299064507101",
      submittedUtr: "299064507101",
      utrSubmittedAt: "2026-12-09T12:02:00.000Z",
      returnUrl: "https://shop.example/return?secret=1",
      paymentId: "pay_1",
      metadata: {},
      testMode: false,
    });

    assert.equal(safe.utrLast4, "••••7101");
    assert.equal(safe.otherChargesPaise, 5000);
    assert.equal(safe.itemsSubtotalPaise, 25000);
    const json = JSON.stringify(safe);
    assert.equal(json.includes("299064507101"), false);
    assert.equal(json.includes("secretstore@fam"), false);
    assert.equal(json.includes("shop.example"), false);
  });
});

describe("Optional order items & description validation (backward compatible)", () => {
  it("accepts legacy POST /api/orders payloads without items or description", () => {
    const legacy = validateCreateOrder({
      amountPaise: 30000,
      externalOrderId: "order_legacy_1",
      customerNote: "Quick note",
    });
    assert.equal(legacy.ok, true);
    if (legacy.ok) {
      assert.equal(legacy.value.description, "");
      assert.deepEqual(legacy.value.items, []);
    }
  });

  it("validates items, strips control chars, computes Other charges, and rejects sums above amountPaise", () => {
    const valid = validateCreateOrder({
      amountPaise: 30000,
      externalOrderId: "order_items_1",
      description: "Bundle\norder\u0000summary",
      items: [
        {
          name: "Starter\tPack",
          category: "Software\nPlans",
          quantity: 2,
          unitAmountPaise: 12000,
        },
      ],
    });
    assert.equal(valid.ok, true);
    if (valid.ok) {
      assert.equal(valid.value.description, "Bundle order summary");
      assert.equal(valid.value.items[0].name, "Starter Pack");
      assert.equal(valid.value.items[0].category, "Software Plans");
      const breakdown = computeOrderItemsBreakdown(valid.value.items, valid.value.amountPaise);
      assert.equal(breakdown.itemsSubtotalPaise, 24000);
      assert.equal(breakdown.otherChargesPaise, 6000);
    }

    const exceeding = validateCreateOrder({
      amountPaise: 30000,
      externalOrderId: "order_items_over",
      items: [
        { name: "Widget", category: "Hardware", quantity: 2, unitAmountPaise: 16000 },
      ],
    });
    assert.equal(exceeding.ok, false);

    const tooManyItems = validateCreateOrder({
      amountPaise: 30000,
      externalOrderId: "order_items_21",
      items: Array.from({ length: 21 }, (_, idx) => ({
        name: `Item ${idx}`,
        category: "Cat",
        quantity: 1,
        unitAmountPaise: 100,
      })),
    });
    assert.equal(tooManyItems.ok, false);
  });
});

describe("Stale Stage badges removal & Account mode", () => {
  it("removes Stage badges from sidebar nav, Unmatched page, and Orders page", () => {
    for (const item of MERCHANT_SIDEBAR_ITEMS) {
      assert.equal(
        Boolean(item.badge && /stage/i.test(item.badge)),
        false,
        `Sidebar item "${item.label}" still has Stage badge "${item.badge}"`,
      );
    }

    const unmatchedSrc = readWorkspaceFile("app/dashboard/unmatched/page.tsx");
    assert.equal(/\bStage\s*\d+/i.test(unmatchedSrc), false);
    assert.equal(unmatchedSrc.includes("ships in Stage"), false);
    assert.match(unmatchedSrc, /Account mode/);

    const ordersSrc = readWorkspaceFile("app/dashboard/orders/page.tsx");
    assert.equal(/\bStage\s*\d+/i.test(ordersSrc), false);
  });
});

describe("Hosted checkout clean summary, Pay with UPI app href preservation & UPI logos fallback", () => {
  it("exposes no raw internal identifiers like amountPaise in payer checkout JSX and preserves upi:// button", () => {
    const payCheckoutSrc = readWorkspaceFile("components/checkout/pay-checkout.tsx");
    const jsxStart = payCheckoutSrc.indexOf("return (");
    const jsxBody = payCheckoutSrc.slice(jsxStart);

    // Zero developer field names or raw internal IDs rendered visibly to payers
    assert.equal(/>[^<{]*\bamountPaise\b/.test(jsxBody), false);
    assert.equal(/\{amountPaise\}/.test(jsxBody), false);
    assert.equal(/\{orderId\}/.test(jsxBody), false);
    assert.match(jsxBody, /href=\{upiLink\}/);
    assert.match(jsxBody, />[\s\n]*Pay with UPI app[\s\n]*</);
    assert.match(jsxBody, /Pay with any UPI app/);
    assert.match(jsxBody, /aria-hidden="true"/);

    // Server helper checks public/upi-apps/<id>.png with text chip fallback
    const payPageSrc = readWorkspaceFile("app/pay/[orderId]/page.tsx");
    assert.match(payPageSrc, /public", "upi-apps"/);
    assert.match(payPageSrc, /\/upi-apps\//);
  });
});

describe("Setup guide consent checkboxes & prompt contract", () => {
  it("includes both required checkboxes, disabled logic, server consent check, and preserves Rs 300 = 30000", () => {
    const prompt = buildAiIntegrationPrompt("https://jh10cpay.online");
    assert.match(prompt, /I agree to the Terms and Privacy Policy/);
    assert.match(
      prompt,
      /I understand I must pay the exact amount shown; a different amount will not be matched/,
    );
    assert.match(prompt, /consentAt/);
    assert.match(prompt, /acceptedTerms === true/);
    assert.match(prompt, /acceptedExactAmount === true/);
    assert.match(prompt, /description/);
    assert.match(prompt, /items/);
    assert.match(prompt, /Rs 300 = 30000/);
    assert.match(prompt, /POST https:\/\/jh10cpay\.online\/api\/orders/);
    assert.match(prompt, /GET https:\/\/jh10cpay\.online\/api\/orders\/\{orderId\}/);

    const snippets = buildIntegrationSnippets("https://jh10cpay.online");
    assert.match(snippets.htmlPopup, /type="checkbox"/);
    assert.match(snippets.htmlPopup, /disabled aria-disabled="true"/);
    assert.match(snippets.htmlPopup, /I agree to the/);
    assert.match(
      snippets.htmlPopup,
      /I understand I must pay the exact amount shown; a different amount will not be matched/,
    );
  });
});
