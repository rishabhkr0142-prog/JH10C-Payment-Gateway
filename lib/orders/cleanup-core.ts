import type { AutoDeleteExpiredConfig } from "../models/gateway-types";

/**
 * Pure auto-delete expired orders constants, configuration normalization,
 * atomic MongoDB filter construction, and Cron secret header validation.
 */

export const DEFAULT_AUTO_DELETE_AFTER_MINUTES = 30;
export const AUTO_DELETE_BATCH_LIMIT = 500;
export const AUTO_DELETE_THROTTLE_SECONDS = 10 * 60; // 10 minutes

export function normalizeAutoDeleteConfig(
  raw: unknown,
): AutoDeleteExpiredConfig {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { enabled: false, afterMinutes: DEFAULT_AUTO_DELETE_AFTER_MINUTES };
  }
  const obj = raw as Record<string, unknown>;
  const enabled = obj.enabled === true;
  const rawMinutes = Number(obj.afterMinutes);
  const afterMinutes =
    Number.isInteger(rawMinutes) && rawMinutes >= 5 && rawMinutes <= 43_200
      ? rawMinutes
      : DEFAULT_AUTO_DELETE_AFTER_MINUTES;

  return { enabled, afterMinutes };
}

export type ValidateAutoDeleteResult =
  | { ok: true; value: AutoDeleteExpiredConfig }
  | { ok: false; error: string };

export function validateAutoDeleteInput(raw: unknown): ValidateAutoDeleteResult {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, error: "autoDeleteExpired must be an object." };
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.enabled !== "boolean") {
    return { ok: false, error: "autoDeleteExpired.enabled must be a boolean." };
  }

  let afterMinutes = DEFAULT_AUTO_DELETE_AFTER_MINUTES;
  if (obj.afterMinutes !== undefined && obj.afterMinutes !== null) {
    if (
      typeof obj.afterMinutes !== "number" ||
      !Number.isInteger(obj.afterMinutes) ||
      obj.afterMinutes < 5 ||
      obj.afterMinutes > 43_200
    ) {
      return {
        ok: false,
        error: "autoDeleteExpired.afterMinutes must be an integer between 5 and 43200.",
      };
    }
    afterMinutes = obj.afterMinutes;
  }

  return {
    ok: true,
    value: {
      enabled: obj.enabled,
      afterMinutes,
    },
  };
}

/**
 * Builds the exact atomic MongoDB predicate used by both throttled lazy cleanup
 * and daily Cron cleanup.
 *
 * Guarantees ONLY:
 * - belonging to `merchantId`
 * - `status === "expired"`
 * - `expiresAt <= now - afterMinutes`
 * - `deletedAt === null` (missing or null)
 * - NO customer UTR was submitted (`utrSubmissionsCount` missing or `0`)
 * Paid and pending orders, recent expired orders, and orders with submitted UTRs
 * are excluded deterministically.
 */
export function buildAutoDeleteEligibilityFilter(
  merchantId: string,
  afterMinutes: number,
  nowMs = Date.now(),
) {
  const safeMinutes = Math.max(5, Math.trunc(afterMinutes));
  const cutoffIso = new Date(nowMs - safeMinutes * 60_000).toISOString();

  return {
    merchantId,
    status: "expired" as const,
    expiresAt: { $lte: cutoffIso },
    deletedAt: null,
    $or: [
      { utrSubmissionsCount: { $exists: false } },
      { utrSubmissionsCount: 0 },
    ],
  };
}
