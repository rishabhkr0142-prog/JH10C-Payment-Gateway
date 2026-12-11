import type { AdminMerchantView, MerchantDocument, SystemRole } from "../models/gateway-types";

/**
 * Pure role-resolution and permission helpers.
 *
 * Kept free of `"server-only"` and database imports so unit tests can run directly
 * with `node --test` alongside Next.js server routes and components.
 */

export const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
} as const;

export type AdminPermission =
  | "admin.read"
  | "merchant.list"
  | "merchant.grant"
  | "merchant.revoke"
  | "merchant.ban"
  | "merchant.unban"
  | "merchant.delete"
  | "merchant.purge"
  | "orders.read"
  | "payments.read"
  | "reviews.moderate"
  | "reviews.delete"
  | "settings.update"
  | "admins.manage";

const ADMIN_PERMISSIONS = new Set<AdminPermission>([
  "admin.read",
  "merchant.list",
  "merchant.grant",
  "orders.read",
  "payments.read",
  "reviews.moderate",
  "settings.update",
]);

/**
 * Parses comma-separated super-admin Discord IDs from env.
 * Fail closed: returns an empty list when unset or blank.
 */
export function parseSuperAdminIds(rawEnv?: string): string[] {
  const source = rawEnv !== undefined ? rawEnv : (process.env.OWNER_DISCORD_IDS ?? "");
  if (!source.trim()) return [];
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const part of source.split(",")) {
    const trimmed = part.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    ids.push(trimmed);
  }
  return ids;
}

export function isSuperAdminId(userId: string | null | undefined, rawEnv?: string): boolean {
  const trimmed = (userId ?? "").trim();
  if (!trimmed) return false;
  return parseSuperAdminIds(rawEnv).includes(trimmed);
}

/**
 * Resolves the caller's effective system role without mutating or leaking env IDs.
 * Priority: env `OWNER_DISCORD_IDS` (`super_admin`) > active DB admin (`admin`) > `merchant`.
 */
export function resolveSystemRole(input: {
  discordId?: string | null;
  isDbAdmin?: boolean;
  rawOwnerEnv?: string;
}): SystemRole {
  if (isSuperAdminId(input.discordId, input.rawOwnerEnv)) {
    return "super_admin";
  }
  if (input.discordId?.trim() && input.isDbAdmin) {
    return "admin";
  }
  return "merchant";
}

export function isAdminOrSuperRole(role: SystemRole | null | undefined): boolean {
  return role === "super_admin" || role === "admin";
}

export function canPerformAdminAction(
  role: SystemRole | null | undefined,
  permission: AdminPermission,
): boolean {
  if (role === "super_admin") return true;
  if (role === "admin") return ADMIN_PERMISSIONS.has(permission);
  return false;
}

/**
 * Strict Discord user ID syntax check (numeric snowflake, 15-22 digits).
 */
export function isValidDiscordUserId(value: unknown): value is string {
  return typeof value === "string" && /^\d{15,22}$/.test(value.trim());
}

export function isInternalPlaceholderEmail(email: string | null | undefined): boolean {
  return typeof email === "string" && email.trim().toLowerCase().endsWith("@oauth.internal");
}

export function formatSafeAdminMerchantEmail(input: {
  id: string;
  email: string;
  googleEmail?: string | null;
}): string {
  if (!isInternalPlaceholderEmail(input.email)) {
    return input.email;
  }
  const realGoogleEmail = typeof input.googleEmail === "string" ? input.googleEmail.trim() : "";
  if (realGoogleEmail) return realGoogleEmail;
  const suffix = input.id.slice(-6).toUpperCase();
  return `Google account ${suffix}`;
}

export function formatAdminMerchantPrimaryName(
  merchant: Pick<
    AdminMerchantView,
    "id" | "businessName" | "discordUsername" | "googleLinked" | "googleEmail" | "email"
  >,
): string {
  const biz = (merchant.businessName ?? "").trim();
  if (biz) return biz;
  if (merchant.googleLinked) {
    const gMail = (merchant.googleEmail ?? "").trim();
    if (gMail) return gMail;
    return `Google account · ${merchant.id.slice(-6).toUpperCase()}`;
  }
  if (merchant.discordUsername) return `@${merchant.discordUsername}`;
  return merchant.email || `Merchant · ${merchant.id.slice(-6).toUpperCase()}`;
}

/**
 * Maps a raw merchant document to a safe admin response without exposing
 * API keys, API key prefixes/hashes, webhook secrets, inbound addresses, TOTP secrets,
 * or internal placeholder `@oauth.internal` emails.
 */
export function toSafeAdminMerchantView(
  document: MerchantDocument & { _id: { toHexString(): string } },
): AdminMerchantView {
  const id = document._id.toHexString();
  const googleLinked = Boolean(document.googleSub || isInternalPlaceholderEmail(document.email));
  const googleEmail =
    typeof document.googleEmail === "string" && document.googleEmail.trim()
      ? document.googleEmail.trim()
      : null;

  return {
    id,
    discordId: document.discordId ?? null,
    discordUsername: document.discordUsername ?? "",
    googleLinked,
    googleEmail,
    email: formatSafeAdminMerchantEmail({
      id,
      email: document.email,
      googleEmail,
    }),
    upiId: document.upiId,
    businessName: document.businessName ?? document.branding?.name ?? "",
    requestReason: document.requestReason ?? "",
    status: document.status ?? "approved",
    requestedAt: document.requestedAt ?? document.createdAt,
    reviewedAt: document.reviewedAt ?? null,
    reviewedBy: document.reviewedBy ?? null,
    reviewNote: document.reviewNote ?? "",
    pendingUpiChange: document.pendingUpiChange ?? null,
    deletedAt: document.deletedAt ?? null,
    deletedBy: document.deletedBy ?? null,
    deleteNote: document.deleteNote ?? "",
    bannedAt: document.bannedAt ?? null,
    bannedBy: document.bannedBy ?? null,
    banReason: document.banReason ?? "",
    banPreviousStatus: document.banPreviousStatus ?? null,
    mode: document.mode,
    hasApiKey: Boolean(document.apiKeyPrefix || document.apiKeyHash),
    hasInbox: Boolean(document.inboxId),
    forwardingVerified: document.forwardingVerified,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}
