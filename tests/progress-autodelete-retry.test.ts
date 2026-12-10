import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { AUDIT_ACTIONS } from "../lib/audit/log-core.ts";
import {
  AUTO_DELETE_BATCH_LIMIT,
  AUTO_DELETE_THROTTLE_SECONDS,
  DEFAULT_AUTO_DELETE_AFTER_MINUTES,
  buildAutoDeleteEligibilityFilter,
  normalizeAutoDeleteConfig,
  validateAutoDeleteInput,
} from "../lib/orders/cleanup-core.ts";
import { verifyCronSecretHeader } from "../lib/orders/cron-auth.ts";
import { buildActionProgressSteps } from "../lib/ui/action-progress-state.ts";

const ROOT = path.resolve(process.cwd());

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

describe("ActionProgress stepper state machine & UI adoption", () => {
  it("shows only real steps (omitting Verifying 2FA unless needed) and marks failed step cleanly", () => {
    assert.deepEqual(buildActionProgressSteps({ phase: "idle", needed2fa: false }), []);

    const without2fa = buildActionProgressSteps({ phase: "working", needed2fa: false });
    assert.deepEqual(
      without2fa.map((s) => [s.id, s.status]),
      [
        ["checking", "done"],
        ["working", "active"],
        ["refreshing", "pending"],
      ],
    );

    const with2fa = buildActionProgressSteps({ phase: "verifying_2fa", needed2fa: true });
    assert.deepEqual(
      with2fa.map((s) => [s.id, s.status]),
      [
        ["checking", "done"],
        ["verifying_2fa", "active"],
        ["working", "pending"],
        ["refreshing", "pending"],
      ],
    );

    const failed = buildActionProgressSteps({
      phase: "failed",
      needed2fa: false,
      failedAtPhase: "working",
    });
    assert.deepEqual(
      failed.map((s) => [s.id, s.status]),
      [
        ["checking", "done"],
        ["working", "failed"],
        ["refreshing", "pending"],
      ],
    );
  });

  it("renders Try again button, motion-reduce guard, optimistic fadeout, and is wired across key flows", () => {
    const progressSrc = readWorkspaceFile("components/ui/action-progress.tsx");
    assert.match(progressSrc, /Try again/);
    assert.match(progressSrc, /motion-reduce:/);

    const ordersTableSrc = readWorkspaceFile("components/merchant/orders-table.tsx");
    assert.match(ordersTableSrc, /ActionProgress/);
    assert.match(ordersTableSrc, /fadingIds/);
    assert.match(ordersTableSrc, /Done:\s*\$\{deletedCount\} order/);

    const settingsPanelSrc = readWorkspaceFile("components/merchant/allowed-domains-panel.tsx");
    assert.match(settingsPanelSrc, /ActionProgress/);
    assert.match(settingsPanelSrc, /Auto-delete expired orders/);

    const credsSrc = readWorkspaceFile("components/merchant/credentials-panel.tsx");
    assert.match(credsSrc, /ActionProgress/);
  });
});

describe("Checkout retry button upgrade", () => {
  it("upgrades Entered wrong UTR? Try again into a min-44px full-width bordered secondary button without changing handler", () => {
    const src = readWorkspaceFile("components/checkout/pay-checkout.tsx");
    assert.match(
      src,
      /className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-line-strong bg-surface[\s\S]*?>[\s\n]*Entered wrong UTR\? Try again \(\{attemptsLeft\} of \{MAX_UTR_ATTEMPTS\} left\)/,
    );
    assert.match(src, /setUtrSubmitted\(false\);\s*setConfirmingUtr\(false\)/);
  });
});

describe("Auto-delete expired orders config, atomic filter, step-up & cron secret", () => {
  it("defaults to OFF (30 min), caps batch at 500, and throttles every 10 minutes", () => {
    assert.equal(DEFAULT_AUTO_DELETE_AFTER_MINUTES, 30);
    assert.equal(AUTO_DELETE_BATCH_LIMIT, 500);
    assert.equal(AUTO_DELETE_THROTTLE_SECONDS, 600);

    assert.deepEqual(normalizeAutoDeleteConfig(undefined), {
      enabled: false,
      afterMinutes: 30,
    });
    assert.deepEqual(validateAutoDeleteInput({ enabled: true, afterMinutes: 30 }), {
      ok: true,
      value: { enabled: true, afterMinutes: 30 },
    });
    assert.equal(validateAutoDeleteInput({ enabled: "yes" }).ok, false);
    assert.equal(validateAutoDeleteInput({ enabled: true, afterMinutes: 1 }).ok, false);

    const nowMs = Date.parse("2026-12-10T10:00:00.000Z");
    const filter = buildAutoDeleteEligibilityFilter("merch_1", 30, nowMs);
    assert.equal(filter.merchantId, "merch_1");
    assert.equal(filter.status, "expired");
    assert.equal(filter.deletedAt, null);
    assert.equal(filter.expiresAt.$lte, "2026-12-10T09:30:00.000Z");
    assert.deepEqual(filter.$or, [
      { utrSubmissionsCount: { $exists: false } },
      { utrSubmissionsCount: 0 },
    ]);
  });

  it("enforces step-up 2FA + audit actions on auto-delete setting updates and cron bearer verification", () => {
    assert.equal((AUDIT_ACTIONS as readonly string[]).includes("auto_delete.updated"), true);
    assert.equal((AUDIT_ACTIONS as readonly string[]).includes("order.auto_deleted"), true);

    const settingsRoute = readWorkspaceFile("app/api/merchant/settings/route.ts");
    assert.match(settingsRoute, /requireStepUp\(request\)/);
    assert.match(settingsRoute, /"auto_delete\.updated"/);

    // Timing-safe CRON_SECRET verification
    const validSecret = "super_strong_cron_secret_1234567890";
    assert.equal(verifyCronSecretHeader(`Bearer ${validSecret}`, validSecret), true);
    assert.equal(verifyCronSecretHeader(`Bearer wrong_secret`, validSecret), false);
    assert.equal(verifyCronSecretHeader(undefined, validSecret), false);
    assert.equal(verifyCronSecretHeader(`Bearer ${validSecret}`, ""), false);
    assert.equal(verifyCronSecretHeader(`Bearer short`, "short"), false);

    const cronRoute = readWorkspaceFile("app/api/cron/cleanup-expired-orders/route.ts");
    assert.match(cronRoute, /verifyCronSecretHeader/);
    assert.match(cronRoute, /status:\s*401/);

    const vercelConfig = JSON.parse(readWorkspaceFile("vercel.json")) as {
      crons: Array<{ path: string; schedule: string }>;
    };
    assert.equal(vercelConfig.crons[0].path, "/api/cron/cleanup-expired-orders");
    assert.equal(vercelConfig.crons[0].schedule, "0 3 * * *");
  });
});
