import type {
  AdminBanView,
  AdminMerchantView,
  MerchantStatus,
} from "../models/gateway-types";

export interface MerchantStatusCounts {
  all: number;
  pending: number;
  approved: number;
  rejected: number;
  suspended: number;
  banned: number;
  deleted: number;
}

/**
 * Pure UI state helpers for `/admin/merchants`:
 * - Timeout & real step button labels (`Checking…`, `Saving…`, `Done`)
 * - Optimistic single-merchant row & status-count updates (avoids list+page+drawer waterfalls)
 * - Readable merchant display helpers that never expose `@oauth.internal`
 */

export const ADMIN_ACTION_TIMEOUT_MS = 20_000;
export const ADMIN_ACTION_TIMEOUT_MESSAGE = "This is taking too long. Try again.";

export type AdminActionPhase = "idle" | "checking" | "saving" | "done";

export interface AdminMerchantsListState {
  items: AdminMerchantView[];
  orphanBans?: AdminBanView[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  counts: MerchantStatusCounts;
}

export function formatConfirmActionButtonLabel(
  action: string,
  phase: AdminActionPhase,
): string {
  if (phase === "checking") return "Checking…";
  if (phase === "saving") return "Saving…";
  if (phase === "done") return "Done";
  return `Confirm ${action}`;
}

export function isSyntheticPlaceholderEmail(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().toLowerCase().endsWith("@oauth.internal");
}

export function getMerchantDisplaySummary(
  merchant: Pick<
    AdminMerchantView,
    "id" | "businessName" | "discordId" | "discordUsername" | "googleLinked" | "googleEmail" | "email"
  >,
): {
  isGoogle: boolean;
  isDiscord: boolean;
  primaryName: string;
  emailLabel: string;
  discordLabel: string;
} {
  const isGoogle = Boolean(merchant.googleLinked || isSyntheticPlaceholderEmail(merchant.email));
  const isDiscord = Boolean(merchant.discordId || merchant.discordUsername);
  const shortId = merchant.id.slice(-6).toUpperCase();
  const safeGoogleEmail = (merchant.googleEmail ?? "").trim();

  const emailLabel = isSyntheticPlaceholderEmail(merchant.email)
    ? safeGoogleEmail || `Google account ${shortId}`
    : merchant.email || safeGoogleEmail || `Google account ${shortId}`;

  const business = (merchant.businessName ?? "").trim();
  const primaryName =
    business ||
    (isGoogle
      ? safeGoogleEmail || `Google account ${shortId}`
      : merchant.discordUsername
        ? `@${merchant.discordUsername}`
        : emailLabel);

  const discordLabel = merchant.discordUsername
    ? `@${merchant.discordUsername}`
    : merchant.discordId
      ? merchant.discordId
      : isGoogle
        ? "Google sign-in"
        : "Legacy";

  return {
    isGoogle,
    isDiscord,
    primaryName,
    emailLabel,
    discordLabel,
  };
}

function adjustCountBucket(
  counts: MerchantStatusCounts,
  status: MerchantStatus,
  delta: number,
): void {
  if (status === "deleted") {
    counts.deleted = Math.max(0, counts.deleted + delta);
    return;
  }
  if (status === "banned") {
    counts.banned = Math.max(0, counts.banned + delta);
    return;
  }
  counts.all = Math.max(0, counts.all + delta);
  if (status === "pending") counts.pending = Math.max(0, counts.pending + delta);
  else if (status === "approved") counts.approved = Math.max(0, counts.approved + delta);
  else if (status === "rejected") counts.rejected = Math.max(0, counts.rejected + delta);
  else if (status === "suspended") counts.suspended = Math.max(0, counts.suspended + delta);
}

/**
 * Updates the current admin merchant table & status counters optimistically
 * using the server's `{ merchant, previousStatus }` response without forcing
 * a redundant `fetchList()` + `router.refresh()` waterfall.
 */
export function applyOptimisticMerchantUpdate(
  current: AdminMerchantsListState,
  updated: AdminMerchantView,
  statusFilter: "all" | MerchantStatus,
  explicitPreviousStatus?: MerchantStatus,
): AdminMerchantsListState {
  const existingRow = current.items.find((item) => item.id === updated.id);
  const prevStatus = explicitPreviousStatus ?? existingRow?.status;
  const nextCounts: MerchantStatusCounts = { ...current.counts };

  if (prevStatus && prevStatus !== updated.status) {
    adjustCountBucket(nextCounts, prevStatus, -1);
    adjustCountBucket(nextCounts, updated.status, 1);
  }

  const stillMatchesTab =
    statusFilter === "all"
      ? updated.status !== "deleted" && updated.status !== "banned"
      : updated.status === statusFilter;

  let nextItems: AdminMerchantView[];
  let nextTotal = current.total;

  if (stillMatchesTab) {
    nextItems = existingRow
      ? current.items.map((item) => (item.id === updated.id ? updated : item))
      : [updated, ...current.items].slice(0, current.pageSize);
  } else {
    nextItems = current.items.filter((item) => item.id !== updated.id);
    if (existingRow) {
      nextTotal = Math.max(0, nextTotal - 1);
    }
  }

  return {
    ...current,
    items: nextItems,
    total: nextTotal,
    totalPages: Math.max(1, Math.ceil(nextTotal / current.pageSize)),
    counts: nextCounts,
  };
}
