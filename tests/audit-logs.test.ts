import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  AUDIT_ACTIONS,
  AUDIT_DEFAULT_PAGE_SIZE,
  AUDIT_MAX_PAGE_SIZE,
  AUDIT_RETENTION_DAYS,
  AUDIT_RETENTION_SECONDS,
  formatAuditEventLabel,
  getActionsForGroup,
  getAdminInternalRawActions,
  inferAuditOutcome,
  isAdminInternalAction,
  maskIp,
  maskUtrValue,
  normalizeAuditAction,
  sanitizeActorId,
  sanitizeAuditMeta,
  shortenUserAgent,
  toSafeAuditLogView,
} from "../lib/audit/log-core.ts";

const ROOT = path.resolve(process.cwd());

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("Audit retention defaults to 90 days with TTL index in db-index-specs", () => {
  assert.equal(AUDIT_RETENTION_DAYS, 90);
  assert.equal(AUDIT_RETENTION_SECONDS, 90 * 24 * 60 * 60);
  assert.equal(AUDIT_DEFAULT_PAGE_SIZE, 25);
  assert.equal(AUDIT_MAX_PAGE_SIZE, 100);

  const indexSpecs = readWorkspaceFile("lib/db-index-specs.ts");
  assert.match(indexSpecs, /audit_merchant_created/);
  assert.match(indexSpecs, /audit_actor_created/);
  assert.match(indexSpecs, /audit_expires_ttl/);
  assert.match(indexSpecs, /expireAfterSeconds:\s*0/);
});

test("Sanitizer strips secrets, links, backup codes, passwords, and unapproved keys", () => {
  const dirtyMeta: Record<string, unknown> = {
    apiKey: "upg_live_supersecretvalue12345",
    webhookSecret: "whsec_secret987654",
    totpSecret: "JBSWY3DPEHPK3PXP",
    totpCode: "123456",
    backupCodes: ["ABCD-1234", "EFGH-5678"],
    verificationLink: "https://mail.google.com/mail/vf-secret-token",
    inboxAddress: "m-0123456789abcdefghij@inbound.example.com",
    password: "SuperSecretPassword123!",
    cookie: "upg_session=eyJhbGciOiJIUzI1NiJ9",
    token: "discord_oauth_access_token_xyz",
    utr: "299064507101",
    prefix: "upg_live_abc",
    reason: "See https://evil.example/phish for token upg_live_12345678 and 299064507101",
    stage: "completed",
    hasWebhook: true,
    attempts: 3,
  };

  const safe = sanitizeAuditMeta(dirtyMeta);

  // Forbidden secret keys must not appear
  for (const forbidden of [
    "apiKey",
    "webhookSecret",
    "totpSecret",
    "totpCode",
    "backupCodes",
    "verificationLink",
    "inboxAddress",
    "password",
    "cookie",
    "token",
    "utr",
  ]) {
    assert.equal(Object.prototype.hasOwnProperty.call(safe, forbidden), false, `Key ${forbidden} leaked`);
  }

  // Allowed keys survive cleanly with secrets redacted and UTR masked to last 4 digits
  assert.equal(safe.utrLast4, "7101");
  assert.equal(safe.stage, "completed");
  assert.equal(safe.hasWebhook, true);
  assert.equal(safe.attempts, 3);
  assert.equal(typeof safe.reason, "string");
  assert.equal(String(safe.reason).includes("https://"), false);
  assert.equal(String(safe.reason).includes("upg_live_12345678"), false);
  assert.equal(String(safe.reason).includes("299064507101"), false);
  assert.match(String(safe.reason), /••••7101/);
  assert.match(String(safe.reason), /\[redacted\]/);
});

test("IP masking, UTR masking, UA shortening, and actorId sanitization protect PII", () => {
  assert.equal(maskIp("192.168.12.45"), "192.168.*.*");
  assert.equal(maskIp("::ffff:10.20.30.40"), "10.20.*.*");
  assert.equal(maskIp("2001:0db8:85a3:0000:0000:8a2e:0370:7334"), "2001:0db8:85a3::*");
  assert.equal(maskIp("::1"), "::1");
  assert.equal(maskIp(""), "unknown");
  assert.equal(maskIp(undefined), "unknown");

  assert.equal(maskUtrValue("299064507101"), "••••7101");
  assert.equal(maskUtrValue("12"), "••••");

  assert.equal(
    shortenUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/125.0.0.0"),
    "Chrome · Windows",
  );
  assert.equal(shortenUserAgent("curl/8.4.0"), "curl");
  assert.equal(shortenUserAgent(""), "");

  assert.equal(sanitizeActorId("https://evil.test/login").includes("https://"), false);
  assert.equal(sanitizeActorId("upg_live_abc123def456").includes("upg_live_"), false);
});

test("toSafeAuditLogView sanitizes both new and historical audit log documents", () => {
  const legacyDoc = {
    _id: { toHexString: () => "65f01234567890abcdef1234" },
    actor: "merchant:m1",
    action: "merchant.upi.failed_auth",
    targetId: "merchant-1",
    merchantId: "merchant-1",
    ip: "203.0.113.99",
    time: "2026-12-01T10:00:00.000Z",
    createdAt: "2026-12-01T10:00:00.000Z",
    details: {
      secretLeak: "do-not-expose",
      utr: "987654321098",
      method: "password_check",
    },
  };

  const view = toSafeAuditLogView(legacyDoc);
  assert.equal(view.id, "65f01234567890abcdef1234");
  assert.equal(view.action, "upi.failed_auth");
  assert.equal(view.eventLabel, "UPI ID update authentication failed");
  assert.equal(view.outcome, "failure");
  assert.equal(view.ipMasked, "203.0.*.*");
  assert.equal(view.meta.utrLast4, "1098");
  assert.equal(view.meta.method, "password_check");
  assert.equal(Object.prototype.hasOwnProperty.call(view.meta, "secretLeak"), false);
});

test("logEvent failure never throws or breaks the calling action (best-effort invariant)", () => {
  const logSource = readWorkspaceFile("lib/audit/log.ts");
  assert.match(logSource, /export async function logEvent\(/);
  // Entire body wrapped in try { ... } catch (error) without rethrow
  assert.match(logSource, /try\s*\{[\s\S]*await collection\.insertOne\([\s\S]*\}\s*catch\s*\(error\)/);
  const catchSection = logSource.slice(logSource.indexOf("catch (error)"), logSource.indexOf("export interface QueryAuditEventsOptions"));
  assert.equal(catchSection.includes("throw "), false, "logEvent must never rethrow");
  assert.equal(catchSection.includes("input.meta"), false, "catch handler must never log meta");
});

test("Append-only invariant: no update or delete path exists for audit logs", () => {
  const logSource = readWorkspaceFile("lib/audit/log.ts");
  const modelSource = readWorkspaceFile("lib/models/audit.ts");
  const routeSource = readWorkspaceFile("app/api/dashboard/audit-logs/route.ts");

  for (const src of [logSource, modelSource, routeSource]) {
    assert.equal(/\.(updateOne|updateMany|findOneAndUpdate|replaceOne|deleteOne|deleteMany|findOneAndDelete)\(/.test(src), false);
    assert.equal(/export\s+async\s+function\s+(DELETE|PATCH|PUT|POST)\b/.test(src), false);
  }
});

test("RBAC & isolation rules: admin-internal filtering, route auth guards, and pagination cap", () => {
  const adminInternal = getAdminInternalRawActions();
  assert.equal(adminInternal.includes("admin.created"), true);
  assert.equal(adminInternal.includes("admin.removed"), true);
  assert.equal(adminInternal.includes("settings.updated"), true);
  assert.equal(adminInternal.includes("review.moderated"), true);
  assert.equal(adminInternal.includes("merchant.purged"), true);
  assert.equal(adminInternal.includes("api_key.regenerated"), false);

  assert.equal(isAdminInternalAction("admin.created"), true);
  assert.equal(isAdminInternalAction("admin.disabled"), true);
  assert.equal(isAdminInternalAction("order.paid"), false);

  const securityActions = getActionsForGroup("security");
  assert.equal(securityActions.includes("2fa.enabled"), true);
  assert.equal(securityActions.includes("login.succeeded"), true);
  assert.equal(securityActions.includes("admin.created"), false);

  const routeSource = readWorkspaceFile("app/api/dashboard/audit-logs/route.ts");
  // Unauthenticated merchant / visitor fails via requireMerchantCookie (401)
  assert.match(routeSource, /requireMerchantCookie\(request\)/);
  // Merchant attempting group=admin or foreign merchantId gets 403
  assert.match(routeSource, /if\s*\(rawGroup === "admin"\)[\s\S]*status:\s*403/);
  assert.match(routeSource, /if\s*\(rawMerchantFilter && rawMerchantFilter !== sessionMerchantId\)[\s\S]*status:\s*403/);
  // Merchant query forces sessionMerchantId & excludeAdminInternal
  assert.match(routeSource, /merchantId:\s*viewerRole === "merchant"\s*\?\s*sessionMerchantId/);
  assert.match(routeSource, /excludeAdminInternal:\s*viewerRole === "merchant"/);
  // Limit capped to AUDIT_MAX_PAGE_SIZE (100) and cursor keyset pagination used
  assert.match(routeSource, /AUDIT_MAX_PAGE_SIZE/);
  assert.match(routeSource, /NO_STORE_HEADERS/);

  const logSource = readWorkspaceFile("lib/audit/log.ts");
  assert.match(logSource, /Math\.min\(\s*Math\.max\(options\.limit \?\? AUDIT_DEFAULT_PAGE_SIZE,\s*1\),\s*AUDIT_MAX_PAGE_SIZE,?\s*\)/);
  assert.match(logSource, /_id:\s*\{\s*\$lt:\s*cursorId\s*\}/);
});

test("All required actions map to readable labels, outcomes, and emit once from expected routes", () => {
  const requiredActionChecks: Array<{
    rawAction: string;
    canonicalAction: string;
    expectedOutcome: "success" | "failure";
    filePath: string;
  }> = [
    { rawAction: "2fa.enabled", canonicalAction: "2fa.enabled", expectedOutcome: "success", filePath: "app/api/dashboard/2fa/enable/route.ts" },
    { rawAction: "2fa.disabled", canonicalAction: "2fa.disabled", expectedOutcome: "success", filePath: "app/api/dashboard/2fa/disable/route.ts" },
    { rawAction: "2fa.verify_failed", canonicalAction: "2fa.verify_failed", expectedOutcome: "failure", filePath: "app/api/dashboard/2fa/verify/route.ts" },
    { rawAction: "2fa.locked", canonicalAction: "2fa.locked", expectedOutcome: "failure", filePath: "app/api/dashboard/2fa/verify/route.ts" },
    { rawAction: "api_key.regenerated", canonicalAction: "api_key.regenerated", expectedOutcome: "success", filePath: "app/api/merchant/api-key/route.ts" },
    { rawAction: "webhook.updated", canonicalAction: "webhook.updated", expectedOutcome: "success", filePath: "app/api/merchant/settings/route.ts" },
    { rawAction: "upi.change_requested", canonicalAction: "upi.change_requested", expectedOutcome: "success", filePath: "app/api/merchant/upi/route.ts" },
    { rawAction: "password.changed", canonicalAction: "password.changed", expectedOutcome: "success", filePath: "app/api/merchant/password/route.ts" },
    { rawAction: "merchant.forwarding.confirmation_received", canonicalAction: "forwarding.verification_received", expectedOutcome: "success", filePath: "app/api/inbound/mime/route.ts" },
    { rawAction: "forwarding.verification_cleared", canonicalAction: "forwarding.verification_cleared", expectedOutcome: "success", filePath: "app/api/dashboard/forwarding-verification/route.ts" },
    { rawAction: "order.paid", canonicalAction: "order.paid", expectedOutcome: "success", filePath: "lib/models/reconcile.ts" },
    { rawAction: "admin.created", canonicalAction: "admin.created", expectedOutcome: "success", filePath: "app/api/admin/admins/route.ts" },
    { rawAction: "admin.disabled", canonicalAction: "admin.removed", expectedOutcome: "success", filePath: "app/api/admin/admins/[id]/route.ts" },
    { rawAction: "merchant.grant_access", canonicalAction: "merchant.access_granted", expectedOutcome: "success", filePath: "app/api/admin/merchants/[id]/grant-access/route.ts" },
    { rawAction: "merchant.revoke_access", canonicalAction: "merchant.access_revoked", expectedOutcome: "failure", filePath: "app/api/admin/merchants/[id]/revoke-access/route.ts" },
    { rawAction: "merchant.deleted", canonicalAction: "merchant.deleted", expectedOutcome: "success", filePath: "lib/models/merchants.ts" },
    { rawAction: "merchant.banned", canonicalAction: "merchant.banned", expectedOutcome: "success", filePath: "app/api/admin/merchants/[id]/ban/route.ts" },
    { rawAction: "merchant.unbanned", canonicalAction: "merchant.unbanned", expectedOutcome: "success", filePath: "app/api/admin/merchants/[id]/unban/route.ts" },
    { rawAction: "login.succeeded", canonicalAction: "login.succeeded", expectedOutcome: "success", filePath: "app/api/auth/discord/callback/route.ts" },
    { rawAction: "login.failed", canonicalAction: "login.failed", expectedOutcome: "failure", filePath: "app/api/auth/discord/callback/route.ts" },
  ];

  for (const check of requiredActionChecks) {
    assert.equal(
      (AUDIT_ACTIONS as readonly string[]).includes(check.canonicalAction),
      true,
      `Missing canonical action ${check.canonicalAction}`,
    );
    assert.equal(normalizeAuditAction(check.rawAction), check.canonicalAction);
    assert.equal(inferAuditOutcome(check.rawAction), check.expectedOutcome);
    assert.ok(formatAuditEventLabel(check.rawAction).length > 3);

    const fileSrc = readWorkspaceFile(check.filePath);
    assert.equal(
      fileSrc.includes(`"${check.rawAction}"`),
      true,
      `Expected ${check.filePath} to emit "${check.rawAction}"`,
    );
  }

  // Inbound mime auto-clear should also emit forwarding.verification_cleared
  const inboundSrc = readWorkspaceFile("app/api/inbound/mime/route.ts");
  assert.equal(inboundSrc.includes('"forwarding.verification_cleared"'), true);
});
