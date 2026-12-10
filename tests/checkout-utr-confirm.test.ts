import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import {
  formatUtrWarning,
  isValidUtrDigits,
  normalizeDigitsOnlyUtr,
} from "../lib/checkout/utr-attempts.ts";

const ROOT = path.resolve(process.cwd());

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

describe("Hosted checkout unlimited UTR retries & digit normalization", () => {
  it("normalizes pasted digits cleanly and exposes unlimited retry warning without 3-attempt copy", () => {
    assert.equal(
      formatUtrWarning(),
      "Enter your UTR carefully (12 digits). If you made a mistake, you can enter it again until the timer ends.",
    );

    const ordersSrc = readWorkspaceFile("lib/models/orders.ts");
    assert.match(ordersSrc, /MAX_UTR_SUBMISSIONS_PER_ORDER/);
    assert.match(ordersSrc, /UTR_COOLDOWN_MS/);
    assert.equal(ordersSrc.includes("MAX_UTR_ATTEMPTS"), false);

    assert.equal(normalizeDigitsOnlyUtr("UTR: 4123 4567 8901 "), "412345678901");
    assert.equal(normalizeDigitsOnlyUtr("123456789012999"), "123456789012");
    assert.equal(isValidUtrDigits("412345678901"), true);
    assert.equal(isValidUtrDigits("41234567890"), false);
  });
});

describe("PayCheckout warning, confirm step, edit flow, and expired/rate-limit states", () => {
  it("gates submission behind Confirm and submit, supports Edit with focus restore, and hides attempts counter", () => {
    const src = readWorkspaceFile("components/checkout/pay-checkout.tsx");

    // 1. Warning text without any 3-attempt counter
    assert.match(src, /formatUtrWarning\(\)/);
    assert.equal(src.includes("Attempts left:"), false);
    assert.equal(src.includes("No attempts left"), false);

    // 2. Form submit only enters confirm step — never hits fetch directly
    const prepareMatch = src.match(/function onPrepareUtrConfirm\([\s\S]*?\n  \}/);
    assert.ok(prepareMatch);
    assert.equal(prepareMatch[0].includes("fetch("), false, "onPrepareUtrConfirm must not call fetch");
    assert.match(prepareMatch[0], /setConfirmingUtr\(true\)/);

    // 3. Only Confirm and submit triggers submitConfirmedUtr()
    assert.match(src, /Check this UTR before submitting\./);
    assert.match(src, /onClick=\{\(\) => void submitConfirmedUtr\(\)\}[\s\S]*?>[\s\S]*?Confirm and submit/);
    assert.match(src, /onClick=\{handleEditUtr\}[\s\S]*?>[\s\S]*?Edit/);

    // 4. Edit restores focus to input without consuming an attempt
    const editMatch = src.match(/function handleEditUtr\([\s\S]*?\n  \}/);
    assert.ok(editMatch);
    assert.match(editMatch[0], /setConfirmingUtr\(false\)/);
    assert.match(editMatch[0], /utrInputRef\.current\?\.focus\(\)/);
    assert.equal(editMatch[0].includes("fetch("), false);

    // 5. Expired state shows exact message and keeps UTR form only under status === "pending"
    assert.match(src, /Order expired\. Please start a new payment\./);
    assert.match(src, /response\.status === 429/);
    assert.match(src, /Please wait a few seconds and try again\./);

    // 6. Never logs UTR to console
    assert.equal(/console\.(log|warn|error)\([^)]*utrInput/.test(src), false);
    assert.equal(/console\.(log|warn|error)\([^)]*cleaned/.test(src), false);
  });

  it("preserves Pay with UPI app button without changing UPI link", () => {
    const checkoutSrc = readWorkspaceFile("components/checkout/pay-checkout.tsx");
    assert.match(checkoutSrc, /href=\{upiLink\}[\s\S]*?>[\s\S]*?Pay with UPI app/);
  });
});
