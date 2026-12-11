import type { AuditLogDocument } from "../models/gateway-types";

/**
 * Pure audit-log constants, strict allowlist sanitizer, IP/UA masking, and
 * human-readable formatting helpers.
 *
 * Kept free of `"server-only"` and DB imports so Node unit tests verify every
 * sanitizer rule, masking boundary, and RBAC filter offline.
 */

export const AUDIT_RETENTION_DAYS = 90;
export const AUDIT_RETENTION_SECONDS = AUDIT_RETENTION_DAYS * 24 * 60 * 60;
export const AUDIT_DEFAULT_PAGE_SIZE = 25;
export const AUDIT_MAX_PAGE_SIZE = 100;

export type AuditOutcome = "success" | "failure";
export type AuditActionGroup = "security" | "orders" | "forwarding" | "admin";
export type AuditActorRole = "super_admin" | "admin" | "merchant" | "system" | "user";

export const AUDIT_ACTIONS = [
  "2fa.enabled",
  "2fa.disabled",
  "2fa.verified",
  "2fa.verify_failed",
  "2fa.locked",
  "api_key.regenerated",
  "webhook.updated",
  "allowed_domains.updated",
  "store_profile.updated",
  "checkout_design.updated",
  "auto_delete.updated",
  "upi.changed",
  "upi.change_requested",
  "upi.failed_auth",
  "password.changed",
  "password.failed",
  "login.succeeded",
  "login.failed",
  "google.linked",
  "google.unlinked",
  "forwarding.verification_received",
  "forwarding.verification_cleared",
  "forwarding.address_rotated",
  "order.created",
  "order.utr_submitted",
  "order.paid",
  "order.bulk_deleted",
  "order.auto_deleted",
  "admin.created",
  "admin.removed",
  "merchant.access_granted",
  "merchant.access_revoked",
  "merchant.banned",
  "merchant.unbanned",
  "merchant.deleted",
  "merchant.soft_deleted",
  "merchant.purged",
  "merchant.moderated",
  "review.moderated",
  "review.deleted",
  "settings.updated",
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

interface ActionMetaSpec {
  label: string;
  group: AuditActionGroup;
  adminOnly?: boolean;
}

const ACTION_SPECS: Record<string, ActionMetaSpec> = {
  "2fa.enabled": { label: "Two-factor authentication enabled", group: "security" },
  "2fa.disabled": { label: "Two-factor authentication disabled", group: "security" },
  "2fa.verified": { label: "Two-factor code verified", group: "security" },
  "2fa.verify_failed": { label: "Two-factor verification failed", group: "security" },
  "2fa.locked": { label: "Two-factor authentication locked", group: "security" },
  "api_key.regenerated": { label: "API key regenerated", group: "security" },
  "webhook.updated": { label: "Webhook URL updated", group: "security" },
  "allowed_domains.updated": { label: "Allowed website domains updated", group: "security" },
  "store_profile.updated": { label: "Store display settings updated", group: "security" },
  "checkout_design.updated": { label: "Checkout design updated", group: "security" },
  "auto_delete.updated": { label: "Auto-delete expired orders setting updated", group: "security" },
  "upi.changed": { label: "UPI ID updated", group: "security" },
  "upi.change_requested": { label: "UPI ID change requested", group: "security" },
  "upi.failed_auth": { label: "UPI ID update authentication failed", group: "security" },
  "password.changed": { label: "Password changed", group: "security" },
  "password.failed": { label: "Password change failed", group: "security" },
  "login.succeeded": { label: "Signed in", group: "security" },
  "login.failed": { label: "Sign-in failed", group: "security" },
  "google.linked": { label: "Google account linked", group: "security" },
  "google.unlinked": { label: "Google account disconnected", group: "security" },

  "forwarding.verification_received": {
    label: "Gmail forwarding verification received",
    group: "forwarding",
  },
  "forwarding.verification_cleared": {
    label: "Gmail verification notice cleared",
    group: "forwarding",
  },
  "forwarding.address_rotated": {
    label: "Inbound forwarding address rotated",
    group: "forwarding",
  },

  "order.created": { label: "Order created", group: "orders" },
  "order.utr_submitted": { label: "Customer UTR submitted", group: "orders" },
  "order.paid": { label: "Order marked paid", group: "orders" },
  "order.bulk_deleted": { label: "Expired orders deleted", group: "orders" },
  "order.auto_deleted": { label: "Expired orders auto-deleted", group: "orders" },

  "admin.created": { label: "Admin added", group: "admin", adminOnly: true },
  "admin.removed": { label: "Admin removed", group: "admin", adminOnly: true },
  "merchant.access_granted": { label: "Merchant access granted", group: "admin" },
  "merchant.access_revoked": { label: "Merchant access revoked", group: "admin" },
  "merchant.banned": { label: "Merchant banned", group: "admin", adminOnly: true },
  "merchant.unbanned": { label: "Merchant unbanned", group: "admin", adminOnly: true },
  "merchant.deleted": { label: "Merchant deleted and cleared", group: "admin", adminOnly: true },
  "merchant.soft_deleted": { label: "Merchant soft deleted", group: "admin" },
  "merchant.purged": { label: "Merchant permanently purged", group: "admin", adminOnly: true },
  "merchant.moderated": { label: "Merchant status updated", group: "admin" },
  "review.moderated": { label: "Review status updated", group: "admin", adminOnly: true },
  "review.deleted": { label: "Review deleted", group: "admin", adminOnly: true },
  "settings.updated": { label: "Site settings updated", group: "admin", adminOnly: true },
};

const LEGACY_ACTION_MAP: Record<string, AuditAction> = {
  "merchant.2fa.enabled": "2fa.enabled",
  "merchant.2fa.disabled": "2fa.disabled",
  "merchant.2fa.verified": "2fa.verified",
  "merchant.2fa.verify_failed": "2fa.verify_failed",
  "merchant.api_key.rotated": "api_key.regenerated",
  "merchant.settings.webhook_updated": "webhook.updated",
  "merchant.upi.changed": "upi.changed",
  "merchant.upi.change_requested": "upi.change_requested",
  "merchant.upi.failed_auth": "upi.failed_auth",
  "merchant.upi.cancelled": "upi.changed",
  "merchant.password.changed": "password.changed",
  "merchant.password.failed": "password.failed",
  "merchant.login": "login.succeeded",
  "merchant.login.failed": "login.failed",
  "merchant.login.blocked_deleted": "login.failed",
  "merchant.forwarding.confirmation_received": "forwarding.verification_received",
  "merchant.forwarding.rotated": "forwarding.address_rotated",
  "admin.disabled": "admin.removed",
  "merchant.grant_access": "merchant.access_granted",
  "merchant.admin.approve": "merchant.access_granted",
  "merchant.revoke_access": "merchant.access_revoked",
  "merchant.admin.suspend": "merchant.access_revoked",
  "merchant.delete": "merchant.soft_deleted",
  "merchant.admin.reject": "merchant.moderated",
  "merchant.admin.reactivate": "merchant.moderated",
  "merchant.admin.approve_upi": "merchant.moderated",
  "merchant.admin.cancel_upi": "merchant.moderated",
  "review.approved": "review.moderated",
  "review.rejected": "review.moderated",
  "review.delete": "review.deleted",
};

export const ALLOWED_META_KEYS = new Set<string>([
  "prefix",
  "hasWebhook",
  "effectiveAt",
  "orderId",
  "paymentId",
  "utrLast4",
  "amountPaise",
  "method",
  "stage",
  "reason",
  "locked",
  "attempts",
  "expiredOrders",
  "source",
  "hasCode",
  "hasLink",
  "provider",
  "mode",
  "backupCodesIssued",
  "sessionVersion",
  "previousStatus",
  "nextStatus",
  "cleared",
  "rotated",
  "count",
  "deletedCount",
  "skippedCount",
  "orderIds",
  "enabled",
  "afterMinutes",
  "changedFields",
  "cooldownBypassed",
  "identityTypesCount",
  "payments",
  "orders",
  "reviews",
]);

const FORBIDDEN_SECRET_PATTERNS = [
  /https?:\/\/\S+/gi,
  /\bupg_(?:live|test)_[a-zA-Z0-9_-]{6,}/gi,
  /\bwhsec_[a-zA-Z0-9_-]{6,}/gi,
  /\bm-[a-z0-9]{10,}(?:@\S+)?/gi,
  /\b[a-z0-9._-]+@oauth\.internal\b/gi,
  /otpauth:\/\/\S+/gi,
  /\b[a-f0-9]{32,}\b/gi,
];

export function normalizeAuditAction(rawAction: string): string {
  const trimmed = rawAction.trim();
  if (ACTION_SPECS[trimmed]) return trimmed;
  if (LEGACY_ACTION_MAP[trimmed]) return LEGACY_ACTION_MAP[trimmed];
  return trimmed;
}

export function getAuditActionGroup(action: string): AuditActionGroup {
  const normalized = normalizeAuditAction(action);
  if (ACTION_SPECS[normalized]) return ACTION_SPECS[normalized].group;
  if (normalized.startsWith("order.") || normalized.startsWith("payment.")) return "orders";
  if (normalized.startsWith("merchant.forwarding") || normalized.startsWith("forwarding.")) {
    return "forwarding";
  }
  if (normalized.startsWith("admin.") || normalized.startsWith("settings.") || normalized.startsWith("review.")) {
    return "admin";
  }
  return "security";
}

export function isAdminInternalAction(action: string): boolean {
  const normalized = normalizeAuditAction(action);
  if (ACTION_SPECS[normalized]?.adminOnly) return true;
  if (normalized.startsWith("admin.") || normalized.startsWith("settings.") || normalized.startsWith("review.")) {
    return true;
  }
  return false;
}

export function formatAuditEventLabel(action: string): string {
  const normalized = normalizeAuditAction(action);
  if (ACTION_SPECS[normalized]) {
    return ACTION_SPECS[normalized].label;
  }
  return normalized
    .replace(/[._]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .slice(0, 80);
}

/**
 * Masks IP addresses:
 * - IPv4 `a.b.c.d` -> `a.b.*.*`
 * - IPv6 -> truncated prefix + `::*`
 */
export function maskIp(ip: string | null | undefined): string {
  const trimmed = (ip ?? "").trim().replace(/^::ffff:/i, "");
  if (!trimmed || trimmed === "unknown") return "unknown";

  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(trimmed);
  if (ipv4Match) {
    return `${ipv4Match[1]}.${ipv4Match[2]}.*.*`;
  }

  if (trimmed.includes(":")) {
    if (trimmed === "::1") return "::1";
    const segments = trimmed.split(":").filter((seg, idx) => seg.length > 0 || idx < 2);
    const prefix = segments.slice(0, 3).join(":");
    return prefix ? `${prefix}::*` : "::*";
  }

  return "masked";
}

export function shortenUserAgent(userAgent: string | null | undefined): string {
  const ua = (userAgent ?? "").trim();
  if (!ua) return "";
  let browser = "Client";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = "Chrome";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Safari\//i.test(ua) && !/Chrome/i.test(ua)) browser = "Safari";
  else if (/curl/i.test(ua)) browser = "curl";
  else if (/node/i.test(ua)) browser = "Node.js";

  let os = "";
  if (/Windows/i.test(ua)) os = "Windows";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/iPhone|iPad|iOS/i.test(ua)) os = "iOS";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  return os ? `${browser} · ${os}` : browser;
}

export function maskUtrValue(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length >= 4) {
    return `••••${digits.slice(-4)}`;
  }
  return "••••";
}

function sanitizeScalarValue(key: string, value: unknown): string | number | boolean | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;

  const trimmed = value.trim();
  if (!trimmed) return "";

  if (key === "utrLast4") {
    const digits = trimmed.replace(/\D/g, "");
    return digits.length >= 4 ? digits.slice(-4) : "";
  }

  // Mask standalone 12-digit UTRs inside allowed strings cleanly.
  let cleaned = trimmed.replace(/\b(\d{12})\b/g, (_, utr: string) => maskUtrValue(utr));

  for (const pattern of FORBIDDEN_SECRET_PATTERNS) {
    cleaned = cleaned.replace(pattern, "[redacted]");
  }

  return cleaned.slice(0, 80);
}

/**
 * Strict allowlist sanitizer for audit metadata. Rejects secrets, tokens, URLs,
 * codes, backup hashes, and unapproved keys; masks 12-digit UTRs to last 4 digits.
 */
export function sanitizeAuditMeta(
  input: Record<string, unknown> | null | undefined,
): Record<string, string | number | boolean> {
  if (!input || typeof input !== "object") return {};
  const sanitized: Record<string, string | number | boolean> = {};

  for (const [key, rawValue] of Object.entries(input)) {
    if (!ALLOWED_META_KEYS.has(key)) continue;
    const safe = sanitizeScalarValue(key, rawValue);
    if (safe !== null && safe !== "") {
      sanitized[key] = safe;
    }
  }

  // Also explicitly convert a supplied full `utr` if passed by legacy callers cleanly into `utrLast4`.
  if (typeof input.utr === "string" && !sanitized.utrLast4) {
    const digits = input.utr.replace(/\D/g, "");
    if (digits.length >= 4) {
      sanitized.utrLast4 = digits.slice(-4);
    }
  }

  return sanitized;
}

export function sanitizeActorId(raw: string | null | undefined): string {
  let clean = (raw ?? "system").trim();
  if (!clean) clean = "system";
  for (const pattern of FORBIDDEN_SECRET_PATTERNS) {
    clean = clean.replace(pattern, "[redacted]");
  }
  return clean.slice(0, 120);
}

export function inferAuditOutcome(action: string, explicit?: AuditOutcome): AuditOutcome {
  if (explicit) return explicit;
  const lower = action.toLowerCase();
  if (
    lower.includes("fail") ||
    lower.includes("reject") ||
    lower.includes("blocked") ||
    lower.includes("locked") ||
    lower.includes("revoke") ||
    lower.includes("suspend")
  ) {
    return "failure";
  }
  return "success";
}

export interface SafeAuditLogView {
  id: string;
  createdAt: string;
  actorId: string;
  actorRole: AuditActorRole;
  merchantId: string | null;
  action: string;
  eventLabel: string;
  actionGroup: AuditActionGroup;
  targetType: string | null;
  targetId: string | null;
  outcome: AuditOutcome;
  ipMasked: string;
  userAgentShort: string;
  meta: Record<string, string | number | boolean>;
}

/**
 * Normalizes new and historical `auditLogs` documents into a strict secret-free API/UI view.
 */
export function toSafeAuditLogView(
  doc: AuditLogDocument & { _id: { toHexString(): string } },
): SafeAuditLogView {
  const rawAction = doc.action ?? "unknown";
  const normalizedAction = normalizeAuditAction(rawAction);
  const rawMeta = {
    ...(doc.details ?? {}),
    ...(doc.meta ?? {}),
  };

  const roleCandidate = (doc.actorRole ?? doc.role ?? "system") as AuditActorRole;
  const ipCandidate = doc.ipMasked ?? maskIp(doc.ip);

  return {
    id: doc._id.toHexString(),
    createdAt: doc.createdAt ?? doc.time ?? "",
    actorId: sanitizeActorId(doc.actorId ?? doc.actor),
    actorRole: roleCandidate,
    merchantId: doc.merchantId ?? null,
    action: normalizedAction,
    eventLabel: formatAuditEventLabel(rawAction),
    actionGroup: getAuditActionGroup(rawAction),
    targetType: typeof doc.targetType === "string" ? doc.targetType : null,
    targetId: doc.targetId ?? null,
    outcome: inferAuditOutcome(rawAction, doc.outcome),
    ipMasked: ipCandidate,
    userAgentShort: doc.userAgentShort ?? "",
    meta: sanitizeAuditMeta(rawMeta),
  };
}

export function getActionsForGroup(group: AuditActionGroup): string[] {
  const result = new Set<string>();
  for (const [action, spec] of Object.entries(ACTION_SPECS)) {
    if (spec.group === group) result.add(action);
  }
  for (const [legacy, mapped] of Object.entries(LEGACY_ACTION_MAP)) {
    if (ACTION_SPECS[mapped]?.group === group) result.add(legacy);
  }
  if (group === "orders") {
    result.add("payment.ingested");
    result.add("payment.inbound_duplicate");
  }
  if (group === "forwarding") {
    result.add("merchant.forwarding.confirmation_received");
    result.add("merchant.forwarding.rotated");
  }
  return Array.from(result);
}

export function getAdminInternalRawActions(): string[] {
  const result = new Set<string>();
  for (const [action, spec] of Object.entries(ACTION_SPECS)) {
    if (spec.adminOnly) result.add(action);
  }
  for (const [legacy, mapped] of Object.entries(LEGACY_ACTION_MAP)) {
    if (ACTION_SPECS[mapped]?.adminOnly) result.add(legacy);
  }
  return Array.from(result);
}
