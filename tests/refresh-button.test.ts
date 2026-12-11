import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  REFRESH_ERROR_MESSAGE,
  REFRESH_MIN_GAP_MS,
  canStartRefresh,
  formatRelativeUpdatedLabel,
  getRefreshMotionProps,
  runGuardedRefresh,
} from "../lib/ui/refresh-state.ts";

const ROOT = path.resolve(process.cwd());

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function listPagesUnder(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listPagesUnder(rel));
    } else if (entry.isFile() && entry.name === "page.tsx") {
      results.push(rel.replace(/\\/g, "/"));
    }
  }
  return results;
}

describe("RefreshButton state, 2s cooldown, error recovery, and reduced-motion", () => {
  it("runs perform once, ignores clicks while loading, and enforces 2s minimum gap", async () => {
    assert.equal(REFRESH_MIN_GAP_MS, 2000);

    let calls = 0;
    const t0 = 1_000_000;

    // Click 1 succeeds
    const first = await runGuardedRefresh({
      state: { loading: false, lastTriggeredMs: null },
      nowMs: t0,
      perform: async () => {
        calls += 1;
      },
    });
    assert.equal(first.skipped, false);
    if (!first.skipped) assert.equal(first.ok, true);
    assert.equal(calls, 1);

    // Click while loading is ignored
    const whileLoading = await runGuardedRefresh({
      state: { loading: true, lastTriggeredMs: t0 },
      nowMs: t0 + 3000,
      perform: async () => {
        calls += 1;
      },
    });
    assert.deepEqual(whileLoading, { skipped: true, reason: "loading" });
    assert.equal(calls, 1);

    // Click within 2 seconds is ignored
    const withinCooldown = await runGuardedRefresh({
      state: { loading: false, lastTriggeredMs: t0 },
      nowMs: t0 + 1999,
      perform: async () => {
        calls += 1;
      },
    });
    assert.deepEqual(withinCooldown, { skipped: true, reason: "cooldown" });
    assert.equal(calls, 1);

    // Click at >= 2000ms succeeds again
    const afterCooldown = await runGuardedRefresh({
      state: { loading: false, lastTriggeredMs: t0 },
      nowMs: t0 + 2000,
      perform: async () => {
        calls += 1;
      },
    });
    assert.equal(afterCooldown.skipped, false);
    if (!afterCooldown.skipped) assert.equal(afterCooldown.ok, true);
    assert.equal(calls, 2);
  });

  it("recovers from errors with clear message without crashing and formats relative time", async () => {
    const failed = await runGuardedRefresh({
      state: { loading: false, lastTriggeredMs: null },
      nowMs: 500_000,
      perform: async () => {
        throw new Error("Network failure");
      },
    });
    assert.deepEqual(failed, {
      skipped: false,
      ok: false,
      error: REFRESH_ERROR_MESSAGE,
    });
    assert.equal(failed.error, "Could not refresh. Try again.");

    // Button remains usable afterwards
    assert.deepEqual(
      canStartRefresh({ loading: false, lastTriggeredMs: 500_000 }, 502_500),
      { allowed: true },
    );

    const base = 1_700_000_000_000;
    assert.equal(formatRelativeUpdatedLabel(null, base), "");
    assert.equal(formatRelativeUpdatedLabel(base, base + 10_000), "Updated just now");
    assert.equal(formatRelativeUpdatedLabel(base, base + 90_000), "Updated 1m ago");
    assert.equal(formatRelativeUpdatedLabel(base, base + 15 * 60_000), "Updated 15m ago");
    assert.equal(formatRelativeUpdatedLabel(base, base + 2 * 60 * 60_000), "Updated 2h ago");
  });

  it("disables spin animation under prefers-reduced-motion", () => {
    const normalLoading = getRefreshMotionProps(false, true);
    assert.match(normalLoading.iconClassName, /animate-spin/);
    assert.equal(normalLoading.buttonLabel, "Refreshing…");

    const reducedLoading = getRefreshMotionProps(true, true);
    assert.equal(reducedLoading.iconClassName.includes("animate-spin"), false);
    assert.equal(reducedLoading.buttonLabel, "Updating…");
  });
});

describe("RefreshButton placement across all dashboard/admin pages and exclusion from checkout/public pages", () => {
  it("renders RefreshButton in every /dashboard/* and /admin/* page header and never on /pay/*", () => {
    const dashboardPages = listPagesUnder("app/dashboard");
    const adminPages = listPagesUnder("app/admin");
    assert(dashboardPages.length >= 13);
    assert(adminPages.length >= 9);

    for (const rel of [...dashboardPages, ...adminPages]) {
      const src = readWorkspaceFile(rel);
      if (src.includes("redirect(") && !src.includes("return (")) {
        continue;
      }
      const hasHeader =
        src.includes("DashboardPageHeader") ||
        src.includes("AdminPageHeader") ||
        src.includes("RefreshButton");
      assert.equal(
        hasHeader,
        true,
        `Expected shared refresh-enabled header on ${rel}`,
      );
    }

    const headerSrc = readWorkspaceFile("components/merchant/merchant-required.tsx");
    assert.match(headerSrc, /<RefreshButton\s*\/>/);

    const detailSrc = readWorkspaceFile("components/merchant/order-detail-view.tsx");
    assert.match(detailSrc, /<RefreshButton\s*\/>/);

    const payCheckoutSrc = readWorkspaceFile("components/checkout/pay-checkout.tsx");
    assert.equal(payCheckoutSrc.includes("RefreshButton"), false);

    const payPageSrc = readWorkspaceFile("app/pay/[orderId]/page.tsx");
    assert.equal(payPageSrc.includes("RefreshButton"), false);

    const loginSrc = readWorkspaceFile("app/login/page.tsx");
    assert.equal(loginSrc.includes("RefreshButton"), false);
  });

  it("wires custom client refresh handlers while preserving existing forwarding 10s polling", () => {
    const auditViewer = readWorkspaceFile("components/merchant/audit-logs-viewer.tsx");
    assert.match(auditViewer, /useRegisterRefreshHandler/);
    assert.match(auditViewer, /fetchLogs\(null,\s*false,\s*true\)/);

    const merchantsMgr = readWorkspaceFile("components/admin/merchants-manager.tsx");
    assert.match(merchantsMgr, /useRegisterRefreshHandler/);
    assert.match(merchantsMgr, /fetchList\(statusFilter,\s*appliedSearch,\s*page,\s*true\)/);

    const forwardingPanel = readWorkspaceFile("components/merchant/forwarding-panel.tsx");
    assert.match(forwardingPanel, /useRegisterRefreshHandler/);
    assert.match(forwardingPanel, /POLL_INTERVAL_MS = 10_000/);

    const adminsMgr = readWorkspaceFile("components/admin/admins-manager.tsx");
    assert.match(adminsMgr, /setAdmins\(initialAdmins\)/);

    const reviewsMod = readWorkspaceFile("components/admin/reviews-moderator.tsx");
    assert.match(reviewsMod, /setReviews\(initialReviews\)/);
  });
});
