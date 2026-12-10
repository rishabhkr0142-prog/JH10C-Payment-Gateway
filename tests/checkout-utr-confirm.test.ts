import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import {
  MAX_UTR_ATTEMPTS,
  computeAttemptsLeft,
  formatUtrLimitWarning,
  isValidUtrDigits,
  normalizeDigitsOnlyUtr,
} from "../lib/checkout/utr-attempts.ts";

const ROOT = path.resolve(process.cwd());

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

describe("Hosted checkout UTR limit & digit normalization", () => {
  it("matches the server's real attempt limit (3) and normalizes pasted digits cleanly", () => {
    assert.equal(MAX_UTR_ATTEMPTS, 3);
    assert.equal(
      formatUtrLimitWarning(),
      "Enter your UTR carefully. You can submit a UTR only 3 times for this order. Copy it from your UPI app, 12 digits. It is used only to verify your payment.",
    );

    const ordersSrc = readWorkspaceFile("lib/models/orders.ts");
    assert.match(ordersSrc, /\$lt:\s*MAX_UTR_ATTEMPTS/);
    assert.match(ordersSrc, />=\s*MAX_UTR_ATTEMPTS/);

    assert.equal(normalizeDigitsOnlyUtr("UTR: 4123 4567 8901 "), "412345678901");
    assert.equal(normalizeDigitsOnlyUtr("123456789012999"), "123456789012");
    assert.equal(isValidUtrDigits("412345678901"), true);
    assert.equal(isValidUtrDigits("41234567890"), false);

    assert.equal(computeAttemptsLeft(0), 3);
    assert.equal(computeAttemptsLeft(1), 2);
    assert.equal(computeAttemptsLeft(3), 0);
    assert.equal(computeAttemptsLeft(5), 0);
  });
});

describe("PayCheckout warning, confirm step, edit flow, and 0-attempts state", () => {
  it("gates submission behind Confirm and submit, supports Edit with focus restore, and hides form at 0 attempts", () => {
    const src = readWorkspaceFile("components/checkout/pay-checkout.tsx");

    // 1. Warning text & attempts counter present
    assert.match(src, /formatUtrLimitWarning\(\)/);
    assert.match(src, /Attempts left:\s*\{attemptsLeft\}\s*of\s*\{MAX_UTR_ATTEMPTS\}/);

    // 2. Form submit only enters confirm step — never hits fetch directly
    const prepareMatch = src.match(/function onPrepareUtrConfirm\([\s\S]*?\n  \}/);
    assert.ok(prepareMatch);
    assert.equal(prepareMatch[0].includes("fetch("), false, "onPrepareUtrConfirm must not call fetch");
    assert.match(prepareMatch[0], /setConfirmingUtr\(true\)/);

    // 3. Only Confirm and submit triggers submitConfirmedUtr()
    assert.match(src, /Check this UTR\. Wrong UTR uses one attempt\./);
    assert.match(src, /onClick=\{\(\) => void submitConfirmedUtr\(\)\}[\s\S]*?>[\s\S]*?Confirm and submit/);
    assert.match(src, /onClick=\{handleEditUtr\}[\s\S]*?>[\s\S]*?Edit/);

    // 4. Edit restores focus to input without consuming an attempt
    const editMatch = src.match(/function handleEditUtr\([\s\S]*?\n  \}/);
    assert.ok(editMatch);
    assert.match(editMatch[0], /setConfirmingUtr\(false\)/);
    assert.match(editMatch[0], /utrInputRef\.current\?\.focus\(\)/);
    assert.equal(editMatch[0].includes("fetch("), false);
    assert.equal(editMatch[0].includes("setAttemptsUsed"), false);

    // 5. At 0 attempts left, form is replaced with support message and footer stays visible
    assert.match(src, /attemptsLeft <= 0/);
    assert.match(src, /No attempts left for this order\. Contact the store support\./);

    // 6. Never logs UTR to console
    assert.equal(/console\.(log|warn|error)\([^)]*utrInput/.test(src), false);
    assert.equal(/console\.(log|warn|error)\([^)]*cleaned/.test(src), false);
  });

  it("reads real utrSubmissionsCount on /pay/[id] page without changing Pay with UPI app or API routes", () => {
    const pageSrc = readWorkspaceFile("app/pay/[orderId]/page.tsx");
    assert.match(pageSrc, /initialUtrAttemptsUsed=\{order\.utrSubmissionsCount \?\? 0\}/);

    const checkoutSrc = readWorkspaceFile("components/checkout/pay-checkout.tsx");
    assert.match(checkoutSrc, /href=\{upiLink\}[\s\S]*?>[\s\S]*?Pay with UPI app/);
  });
});
