import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { hashBanIdentity, maskBanEmailHint } from "../lib/auth/ban-crypto.ts";
import {
  AUDIT_ACTIONS,
  formatAuditEventLabel,
  getActionsForGroup,
  inferAuditOutcome,
  isAdminInternalAction,
} from "../lib/audit/log-core.ts";
import { canPerformAdminAction } from "../lib/auth/role-core.ts";
import { INDEX_SPECS } from "../lib/db-index-specs.ts";
import {
  applyOptimisticMerchantUpdate,
  getMerchantDisplaySummary,
  type AdminMerchantsListState,
} from "../lib/admin/merchants-ui-helpers.ts";
import type { AdminMerchantView } from "../lib/models/gateway-types.ts";
import { validateBanMerchant } from "../lib/validation-gateway.ts";

const REPO_ROOT = process.cwd();

function readRepo(relPath: string): string {
  return readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

function makeMerchantRow(overrides: Partial<AdminMerchantView> = {}): AdminMerchantView {
  return {
    id: "67a9f10b4c12ab0012345678",
    discordId: "123456789012345678",
    discordUsername: "merchant_one",
    googleLinked: false,
    googleEmail: "",
    email: "owner@store.example",
    upiId: "9999999999@fam",
    businessName: "Demo Store",
    requestReason: "Store checkout",
    status: "approved",
    requestedAt: "2026-12-01T00:00:00.000Z",
    reviewedAt: "2026-12-02T00:00:00.000Z",
    reviewedBy: "999999999999999999",
    reviewNote: "",
    pendingUpiChange: null,
    bannedAt: null,
    bannedBy: null,
    banReason: "",
    banPreviousStatus: null,
    deletedAt: null,
    deletedBy: null,
    deleteNote: "",
    mode: "live",
    hasApiKey: true,
    hasInbox: true,
    forwardingVerified: true,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-02T00:00:00.000Z",
    ...overrides,
  };
}

describe("Ban identity hashing and masking", () => {
  it("hashes identities with HMAC-SHA256 deterministically and normalizes email case/whitespace", () => {
    process.env.AUTH_SECRET = "test-secret-for-ban-crypto-0000000000000000";

    const emailA = hashBanIdentity("email", "User.Name@Example.COM ");
    const emailB = hashBanIdentity("email", "user.name@example.com");
    assert.equal(emailA, emailB);
    assert.match(emailA, /^[0-9a-f]{64}$/);
    assert.equal(emailA.includes("example.com"), false);

    const discordHash = hashBanIdentity("discord", " 123456789012345678 ");
    const googleHash = hashBanIdentity("google", "sub-123456789");
    assert.notEqual(discordHash, emailA);
    assert.notEqual(googleHash, discordHash);
    assert.equal(discordHash.includes("123456789012345678"), false);
  });

  it("masks email and identity hints without exposing raw values", () => {
    const maskedEmail = maskBanEmailHint("merchant.person@gmail.com");
    assert.equal(maskedEmail.includes("merchant.person"), false);
    assert.match(maskedEmail, /^m.*@gmail\.com$/);
  });

  it("validates BanMerchantInput (requires confirmEmail + 3-200 char reason)", () => {
    assert.equal(
      validateBanMerchant({ confirmEmail: "a@b.com", reason: "no" }).ok,
      false,
    );
    assert.equal(
      validateBanMerchant({ confirmEmail: "", reason: "Chargeback fraud" }).ok,
      false,
    );
    assert.equal(
      validateBanMerchant({
        confirmEmail: "merchant@example.com",
        reason: "x".repeat(201),
      }).ok,
      false,
    );
    const ok = validateBanMerchant({
      confirmEmail: "Merchant@Example.com",
      reason: "Confirmed abuse",
    });
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.value.confirmEmail, "merchant@example.com");
      assert.equal(ok.value.reason, "Confirmed abuse");
    }
  });
});

describe("Audit actions, RBAC permissions, and indexes for delete/ban/unban", () => {
  it("registers merchant.deleted, merchant.banned, merchant.unbanned in admin group", () => {
    for (const action of ["merchant.deleted", "merchant.banned", "merchant.unbanned"] as const) {
      assert.equal((AUDIT_ACTIONS as readonly string[]).includes(action), true);
      assert.equal(isAdminInternalAction(action), true);
      assert.equal(getActionsForGroup("admin").includes(action), true);
      assert.ok(formatAuditEventLabel(action).length > 3);
    }
    assert.equal(inferAuditOutcome("merchant.deleted"), "success");
    assert.equal(inferAuditOutcome("merchant.banned"), "success");
    assert.equal(inferAuditOutcome("merchant.unbanned"), "success");
  });

  it("restricts merchant.ban, merchant.unban, and merchant.delete strictly to super_admin", () => {
    assert.equal(canPerformAdminAction("super_admin", "merchant.ban"), true);
    assert.equal(canPerformAdminAction("super_admin", "merchant.unban"), true);
    assert.equal(canPerformAdminAction("super_admin", "merchant.delete"), true);

    assert.equal(canPerformAdminAction("admin", "merchant.ban"), false);
    assert.equal(canPerformAdminAction("admin", "merchant.unban"), false);
    assert.equal(canPerformAdminAction("admin", "merchant.delete"), false);

    assert.equal(canPerformAdminAction("merchant", "merchant.ban"), false);
    assert.equal(canPerformAdminAction("merchant", "merchant.unban"), false);
  });

  it("defines unique and lookup indexes for bans and retiredInboxes collections", () => {
    const names = new Set(INDEX_SPECS.map((s) => s.name));
    assert.equal(names.has("ban_identity_hash_unique"), true);
    assert.equal(names.has("ban_merchant_created"), true);
    assert.equal(names.has("ban_created"), true);
    assert.equal(names.has("retired_inbox_unique"), true);

    const hashIdx = INDEX_SPECS.find((s) => s.name === "ban_identity_hash_unique");
    assert.equal(hashIdx?.unique, true);
    const inboxIdx = INDEX_SPECS.find((s) => s.name === "retired_inbox_unique");
    assert.equal(inboxIdx?.unique, true);
  });
});

describe("Single-step full-clear Delete + retired inbox + Ban persistence contracts", () => {
  it("deleteMerchantCompletely writes merchant.deleted audit BEFORE deletion and clears all data", () => {
    const modelsSrc = readRepo("lib/models/merchants.ts");
    const fnStart = modelsSrc.indexOf("export async function deleteMerchantCompletely");
    const fnEnd = modelsSrc.indexOf("export type BanMerchantResult", fnStart);
    assert.ok(fnStart >= 0 && fnEnd > fnStart, "deleteMerchantCompletely should exist");
    const fnBody = modelsSrc.slice(fnStart, fnEnd);

    // Retires inbox and audits BEFORE removing records
    const retireInboxIdx = fnBody.indexOf("retiredInboxes.updateOne");
    const auditIdx = fnBody.indexOf('"merchant.deleted"');
    const deleteMerchantIdx = fnBody.indexOf("merchants.deleteOne");
    assert.ok(auditIdx > 0, "Writes merchant.deleted audit event");
    assert.ok(retireInboxIdx > 0, "Retires forwarding inboxId");
    assert.ok(retireInboxIdx < deleteMerchantIdx, "Retires inbox BEFORE removing merchant doc");
    assert.ok(auditIdx < deleteMerchantIdx, "Writes audit log BEFORE removing records");

    // Removes ALL orders (including paid), ALL payments, reviews, rateLimits, upiChanges, forwarding
    assert.match(fnBody, /orders\.deleteMany\(\{\s*merchantId\s*\}\)/);
    assert.match(fnBody, /payments\.deleteMany\(\{\s*merchantId\s*\}\)/);
    assert.match(fnBody, /reviews\.deleteMany\(\{\s*merchantId\s*\}\)/);
    assert.match(fnBody, /upiChanges\.deleteMany\(\{\s*merchantId\s*\}\)/);
    assert.match(fnBody, /forwardingVerifications\.deleteMany\(\{\s*merchantId\s*\}\)/);
    assert.match(fnBody, /rateLimits\.deleteMany/);

    // Never deletes auditLogs or bans
    assert.equal(fnBody.includes("COLLECTIONS.bans"), false);
    assert.equal(/auditLogs\.delete/.test(fnBody), false);

    // Checks retiredInboxes when generating a new inboxId
    assert.match(modelsSrc, /async function inboxIdExists[\s\S]*COLLECTIONS\.retiredInboxes/);
  });

  it("banMerchantAccount protects super admins, preserves data, and stores only hashes in bans", () => {
    const bansSrc = readRepo("lib/models/bans.ts");
    assert.equal(bansSrc.includes("hashBanIdentity"), true);
    assert.equal(bansSrc.includes("OWNER_DISCORD_IDS"), false);
    assert.equal(bansSrc.includes("isSuperAdminId"), true);
    assert.equal(bansSrc.includes("identityHash"), true);
    // Ensure bans collection never stores raw identifier fields
    assert.equal(/\bdiscordId:\s*entry\.rawValue\b/.test(bansSrc), false);
    assert.equal(/\bemail:\s*entry\.rawValue\b/.test(bansSrc), false);

    const modelsSrc = readRepo("lib/models/merchants.ts");
    const banFn = /export async function banMerchantAccount[\s\S]*?\n\}/.exec(modelsSrc);
    assert.ok(banFn);
    assert.equal(banFn[0].includes("isSuperAdminId("), true);
    assert.equal(banFn[0].includes('status: "banned"'), true);
    assert.equal(banFn[0].includes("banPreviousStatus"), true);
    assert.equal(banFn[0].includes("sessionVersion: 1"), true);
  });

  it("enforces bans fail-closed across Discord/Google OAuth, signup, API key, session, dashboard, and inbound", () => {
    const discordCb = readRepo("app/api/auth/discord/callback/route.ts");
    assert.match(discordCb, /findActiveBan\(\{\s*discordId\s*\}\)/);
    assert.match(discordCb, /errorRedirect\(request,\s*"banned"\)/);

    const googleCb = readRepo("app/api/auth/google/callback/route.ts");
    assert.match(googleCb, /findActiveBan\(/);
    assert.match(googleCb, /resolveMerchantStatus\(merchant\)\s*===\s*"banned"/);
    assert.match(googleCb, /error:\s*"banned"/);

    const signupRoute = readRepo("app/api/merchant/signup/route.ts");
    assert.match(signupRoute, /findActiveBan\(/);
    assert.match(signupRoute, /status:\s*403/);

    const gatewayGuard = readRepo("lib/auth/gateway-guard.ts");
    assert.match(gatewayGuard, /Merchant account is banned\./);
    assert.match(gatewayGuard, /status === "banned"/);

    const inboundRoute = readRepo("app/api/inbound/mime/route.ts");
    assert.match(inboundRoute, /merchantStatus === "banned"/);
    assert.match(inboundRoute, /Merchant account is banned\./);

    const dashLayout = readRepo("app/dashboard/layout.tsx");
    assert.match(dashLayout, /findActiveBan\(/);
    assert.match(dashLayout, /status:\s*"banned"/);

    const dashPage = readRepo("app/dashboard/page.tsx");
    assert.match(dashPage, /findActiveBan\(/);
    assert.match(dashPage, /status:\s*"banned"/);

    const statusCard = readRepo("components/merchant/merchant-status-card.tsx");
    assert.match(statusCard, /Your account is banned/);
  });

  it("enforces super_admin + step-up on delete/ban/unban routes and retires legacy purge endpoint cleanly", () => {
    for (const rel of [
      "app/api/admin/merchants/[id]/delete/route.ts",
      "app/api/admin/merchants/[id]/ban/route.ts",
      "app/api/admin/merchants/[id]/unban/route.ts",
    ]) {
      const src = readRepo(rel);
      assert.match(src, /requireSuperAdminStepUp\(/, rel);
      assert.match(src, /NO_STORE_HEADERS/, rel);
    }

    const purgeRoute = readRepo("app/api/admin/merchants/[id]/purge/route.ts");
    assert.match(purgeRoute, /requireSuperAdminStepUp\(/);
    assert.match(purgeRoute, /status:\s*410/);

    const purgePage = readRepo("app/admin/merchants/[id]/purge/page.tsx");
    assert.match(purgePage, /redirect\("\/admin\/merchants"\)/);
  });
});

describe("Admin UI updates: Banned tab, optimistic ban/unban, and @oauth.internal isolation", () => {
  it("switches Deleted tab to Banned tab and disables super-admin actions cleanly for plain admin", () => {
    const managerSrc = readRepo("components/admin/merchants-manager.tsx");
    assert.equal(managerSrc.includes('{ key: "banned", label: "Banned"'), true);
    assert.equal(managerSrc.includes('{ key: "deleted", label: "Deleted"'), false);
    assert.equal(managerSrc.includes("Delete (clear all data)"), true);
    assert.equal(managerSrc.includes("Delete permanently"), false);
    assert.equal(managerSrc.includes("Super admin only"), true);
    assert.equal(managerSrc.includes("orphanBans"), true);
    assert.equal(managerSrc.includes("@oauth.internal"), false);

    const deleteFormSrc = readRepo("components/admin/delete-merchant-form.tsx");
    assert.equal(
      deleteFormSrc.includes(
        "This permanently removes all data of this merchant. The person can sign up again as a new merchant.",
      ),
      true,
    );
  });

  it("updates optimistic state cleanly across ban and unban transitions without exposing @oauth.internal", () => {
    const googleRow = makeMerchantRow({
      discordId: null,
      discordUsername: "",
      googleLinked: true,
      googleEmail: "owner.google@gmail.com",
      email: "google-sub-123@oauth.internal",
      status: "approved",
    });

    const summary = getMerchantDisplaySummary(googleRow);
    assert.equal(summary.emailLabel, "owner.google@gmail.com");
    assert.equal(summary.emailLabel.includes("@oauth.internal"), false);

    const initial: AdminMerchantsListState = {
      items: [googleRow],
      total: 1,
      page: 1,
      pageSize: 15,
      totalPages: 1,
      counts: { all: 1, pending: 0, approved: 1, rejected: 0, suspended: 0, banned: 0, deleted: 0 },
    };

    const bannedRow = { ...googleRow, status: "banned" as const, banPreviousStatus: "approved" as const };
    const afterBan = applyOptimisticMerchantUpdate(initial, bannedRow, "all", "approved");
    assert.equal(afterBan.counts.approved, 0);
    assert.equal(afterBan.counts.banned, 1);
    assert.equal(afterBan.items.length, 0);

    const afterUnban = applyOptimisticMerchantUpdate(afterBan, googleRow, "banned", "banned");
    assert.equal(afterUnban.counts.banned, 0);
    assert.equal(afterUnban.counts.approved, 1);
  });
});
