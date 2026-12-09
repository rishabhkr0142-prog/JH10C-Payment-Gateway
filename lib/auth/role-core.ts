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

/**
 * Maps a raw merchant document to a safe admin response without exposing
 * API keys, API key prefixes/hashes, webhook secrets, inbound addresses, or TOTP secrets.
 */
export function toSafeAdminMerchantView(
  document: MerchantDocument & { _id: { toHexString(): string } },
): AdminMerchantView {
  return {
    id: document._id.toHexString(),
    discordId: document.discordId ?? null,
    discordUsername: document.discordUsername ?? "",
    email: document.email,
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
    mode: document.mode,
    hasApiKey: Boolean(document.apiKeyPrefix || document.apiKeyHash),
    hasInbox: Boolean(document.inboxId),
    forwardingVerified: document.forwardingVerified,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}
