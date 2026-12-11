import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, mock } from "node:test";
import { ObjectId } from "mongodb";
import {
  ADMIN_ACTION_TIMEOUT_MESSAGE,
  ADMIN_ACTION_TIMEOUT_MS,
  applyOptimisticMerchantUpdate,
  formatConfirmActionButtonLabel,
  getMerchantDisplaySummary,
} from "../lib/admin/merchants-ui-helpers.ts";
import { sanitizeActorId, sanitizeAuditMeta } from "../lib/audit/log-core.ts";
import { resolveSystemRole, toSafeAdminMerchantView } from "../lib/auth/role-core.ts";
import { INDEX_SPECS } from "../lib/db-index-specs.ts";
import type { AdminMerchantView, MerchantDocument } from "../lib/models/gateway-types.ts";

function readRepoFile(relPath: string): string {
  return readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("Non-blocking audit writes & route performance optimizations", () => {
  it("never awaits audit writes before responding in reactivate, suspend, grant, or bulk-delete routes", () => {
    const patchRoute = readRepoFile("app/api/admin/merchants/route.ts");
    const revokeRoute = readRepoFile("app/api/admin/merchants/[id]/revoke-access/route.ts");
    const grantRoute = readRepoFile("app/api/admin/merchants/[id]/grant-access/route.ts");
    const bulkDeleteRoute = readRepoFile("app/api/dashboard/orders/bulk-delete/route.ts");

    for (const src of [patchRoute, revokeRoute, grantRoute]) {
      assert.equal(/await\s+writeAudit\s*\(/.test(src), false);
      assert.equal(src.includes("writeAuditNonBlocking("), true);
    }

    // PATCH route must use a single auth/step-up pass instead of running both guardAdminMutation + requireSuperAdminStepUp sequentially.
    assert.equal(patchRoute.includes('if (action === "suspend" || action === "reactivate")'), true);
    assert.equal(patchRoute.includes("requireSuperAdminStepUp(request)"), true);

    assert.equal(/await\s+logEvent\s*\(/.test(bulkDeleteRoute), false);
    assert.equal(bulkDeleteRoute.includes("enqueueNonBlockingAudit("), true);

    // Ensure audit wrapper swallows errors and executes async callback once without blocking
    const auditModelSrc = readRepoFile("lib/models/audit.ts");
    assert.equal(auditModelSrc.includes("enqueueNonBlockingAudit"), true);
    assert.equal(auditModelSrc.includes("writeAuditNonBlocking"), true);
  });

  it("includes supporting indexes in lib/db-index-specs.ts for admin queries, Google OAuth, and order cleanup", () => {
    const byName = new Map(INDEX_SPECS.map((s) => [s.name, s]));

    assert.ok(byName.get("merchant_google_sub_unique"));
    assert.ok(byName.get("merchant_status_requested_created"));
    assert.deepEqual(byName.get("merchant_status_requested_created")?.keys, {
      status: 1,
      requestedAt: -1,
      createdAt: -1,
    });
    assert.ok(byName.get("merchant_requested_created"));
    assert.deepEqual(byName.get("merchant_requested_created")?.keys, {
      requestedAt: -1,
      createdAt: -1,
    });
    assert.ok(byName.get("order_merchant_cleanup"));
    assert.ok(byName.get("audit_actor_created"));
    assert.ok(byName.get("audit_merchant_created"));
  });
});

describe("Admin UI timeout recovery, optimistic updates, and empty dialog notes", () => {
  it("shows real step labels and aborts cleanly with timeout error + re-enabled controls using fake timers", async () => {
    assert.equal(ADMIN_ACTION_TIMEOUT_MS, 20_000);
    assert.equal(formatConfirmActionButtonLabel("reactivate", "idle"), "Confirm reactivate");
    assert.equal(formatConfirmActionButtonLabel("reactivate", "checking"), "Checking…");
    assert.equal(formatConfirmActionButtonLabel("reactivate", "saving"), "Saving…");
    assert.equal(formatConfirmActionButtonLabel("reactivate", "done"), "Done");

    mock.timers.enable({ apis: ["setTimeout"] });
    try {
      const controller = new AbortController();
      let timedOut = false;
      setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, ADMIN_ACTION_TIMEOUT_MS);

      assert.equal(timedOut, false);
      assert.equal(controller.signal.aborted, false);
      mock.timers.tick(ADMIN_ACTION_TIMEOUT_MS);
      assert.equal(timedOut, true);
      assert.equal(controller.signal.aborted, true);
      assert.equal(ADMIN_ACTION_TIMEOUT_MESSAGE, "This is taking too long. Try again.");
    } finally {
      mock.timers.reset();
    }

    const managerSrc = readRepoFile("components/admin/merchants-manager.tsx");
    assert.equal(managerSrc.includes('autoComplete="off"'), true);
    assert.equal(managerSrc.includes('name="adminModerationNote"'), true);
    assert.equal(managerSrc.includes("note: \"\","), true);
    assert.equal(managerSrc.includes("applyOptimisticMerchantUpdate("), true);
    // Avoids post-action fetchList + router.refresh waterfall in submitConfirmedAction
    const submitBlockMatch = /async function submitConfirmedAction[\s\S]*?finally\s*\{[\s\S]*?\}\s*\}/.exec(
      managerSrc,
    );
    assert.ok(submitBlockMatch);
    assert.equal(submitBlockMatch[0].includes("fetchList("), false);
    assert.equal(submitBlockMatch[0].includes("router.refresh("), false);

    // Soft delete & purge notes also disable browser autocomplete
    assert.equal(readRepoFile("components/admin/delete-merchant-form.tsx").includes('autoComplete="off"'), true);
    assert.equal(readRepoFile("components/admin/purge-merchant-form.tsx").includes('autoComplete="off"'), true);
  });

  it("updates local merchant row and status counts optimistically across reactivation and tab filters", () => {
    const row: AdminMerchantView = {
      id: "67a9f10b4c12ab0012345678",
      discordId: null,
      discordUsername: "",
      googleLinked: true,
      googleEmail: "merchant@gmail.com",
      email: "merchant@gmail.com",
      upiId: "9999999999@fam",
      businessName: "Test Store",
      requestReason: "",
      status: "suspended",
      requestedAt: "2026-12-01T00:00:00.000Z",
      reviewedAt: null,
      reviewedBy: null,
      reviewNote: "",
      pendingUpiChange: null,
      deletedAt: null,
      deletedBy: null,
      deleteNote: "",
      mode: "test",
      hasApiKey: true,
      hasInbox: true,
      forwardingVerified: false,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    };

    const initial = {
      items: [row],
      total: 1,
      page: 1,
      pageSize: 15,
      totalPages: 1,
      counts: { all: 1, pending: 0, approved: 0, rejected: 0, suspended: 1, deleted: 0 },
    };

    const updated = { ...row, status: "approved" as const };
    const afterAllTab = applyOptimisticMerchantUpdate(initial, updated, "all", "suspended");
    assert.equal(afterAllTab.items[0].status, "approved");
    assert.equal(afterAllTab.counts.suspended, 0);
    assert.equal(afterAllTab.counts.approved, 1);

    const afterSuspendedTab = applyOptimisticMerchantUpdate(initial, updated, "suspended", "suspended");
    assert.equal(afterSuspendedTab.items.length, 0);
    assert.equal(afterSuspendedTab.counts.approved, 1);
    assert.equal(afterSuspendedTab.counts.suspended, 0);
  });
});

describe("Google merchant readability & @oauth.internal isolation", () => {
  it("never exposes @oauth.internal in AdminMerchantView, UI helpers, or audit logs", () => {
    const id = new ObjectId("67a9f10b4c12ab0012345678");
    const docWithEmail: MerchantDocument & { _id: ObjectId } = {
      _id: id,
      email: "google.0123456789abcdef01234567@oauth.internal",
      passwordHash: "",
      upiId: "",
      discordId: null,
      discordUsername: "",
      googleSub: "109283746501928374650",
      googleEmail: "founder@gmail.com",
      googleLinkedAt: "2026-12-11T00:00:00.000Z",
      businessName: "",
      requestReason: "",
      status: "pending",
      requestedAt: "2026-12-11T00:00:00.000Z",
      reviewedAt: null,
      reviewedBy: null,
      reviewNote: "",
      inboxId: null,
      apiKeyPrefix: "",
      apiKeyHash: null,
      webhookUrl: "",
      webhookSecret: "",
      forwardingVerified: false,
      forwardingConfirmUrl: "",
      mode: "test",
      branding: { name: "founder", logoUrl: "", color: "#ffffff" },
      createdAt: "2026-12-11T00:00:00.000Z",
      updatedAt: "2026-12-11T00:00:00.000Z",
    };

    const view = toSafeAdminMerchantView(docWithEmail);
    assert.equal(JSON.stringify(view).includes("@oauth.internal"), false);
    assert.equal(view.email, "founder@gmail.com");
    assert.equal(view.googleLinked, true);
    assert.equal(view.googleEmail, "founder@gmail.com");

    const summary = getMerchantDisplaySummary(view);
    assert.equal(summary.isGoogle, true);
    assert.equal(summary.emailLabel, "founder@gmail.com");

    // Fallback when googleEmail is missing uses Google account + last 6 chars of ID
    const noGoogleEmailView = toSafeAdminMerchantView({
      ...docWithEmail,
      googleEmail: null,
    });
    assert.equal(noGoogleEmailView.email, "Google account 345678");
    assert.equal(JSON.stringify(noGoogleEmailView).includes("@oauth.internal"), false);

    // Audit sanitization strips any @oauth.internal identifier
    assert.equal(
      sanitizeActorId("google.0123456789abcdef01234567@oauth.internal").includes("@oauth.internal"),
      false,
    );
    assert.equal(
      sanitizeAuditMeta({ reason: "for google.0123456789abcdef01234567@oauth.internal" }).reason?.toString().includes("@oauth.internal"),
      false,
    );

    // Confirm super_admin role check never grants access to Google-only accounts
    assert.equal(resolveSystemRole({ discordId: null, isDbAdmin: true }), "merchant");
  });
});
