import "server-only";

import type { Collection, Filter, WithId } from "mongodb";
import { logEvent } from "@/lib/audit/log";
import { COLLECTIONS, getDb } from "@/lib/db";
import type { MerchantDocument, OrderDocument, OrderStatus } from "@/lib/models/gateway-types";
import {
  AUTO_DELETE_BATCH_LIMIT,
  AUTO_DELETE_THROTTLE_SECONDS,
  buildAutoDeleteEligibilityFilter,
  normalizeAutoDeleteConfig,
} from "@/lib/orders/cleanup-core";
import {
  HIDDEN_NO_UTR_CLEANUP_AFTER_MINUTES,
  MAX_UTR_SUBMISSIONS_PER_ORDER,
  UTR_COOLDOWN_MS,
} from "@/lib/orders/constants";
import { VISIBLE_ORDER_FILTER, isOrderDeletable } from "@/lib/orders/details-core";
import { rateLimit } from "@/lib/rate-limit";

const NOT_DELETED_FILTER: Filter<OrderDocument> = {
  $or: [{ deletedAt: null }, { deletedAt: { $exists: false } }],
};

/**
 * Multi-merchant order model (replaces the old single-store schema).
 *
 * Money is ALWAYS integer paise. There is no `amount` in rupees anywhere.
 *
 * The landing page stats strip keeps working because `lib/data.ts` counts this
 * same collection — no change needed there.
 *
 * Indexes live in `lib/db-index-specs.ts`; `order_merchant_utr_unique` and
 * `order_merchant_amountlock_unique` are partial indexes, which matters for
 * correctness in Stage 2 (unique-amount locking).
 */

export async function ordersCollection(): Promise<Collection<OrderDocument>> {
  const db = await getDb();
  return db.collection<OrderDocument>(COLLECTIONS.orders);
}

export async function findOrderById(orderId: string): Promise<WithId<OrderDocument> | null> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(orderId)) return null;

  const collection = await ordersCollection();
  return collection.findOne({ _id: new ObjectId(orderId) });
}

export async function findOrderByExternalId(
  merchantId: string,
  externalOrderId: string,
): Promise<WithId<OrderDocument> | null> {
  const collection = await ordersCollection();
  return collection.findOne({ merchantId, externalOrderId });
}

/**
 * Lazily expires a single order on read.
 * Returns true when the order was pending and is now expired.
 *
 * This duplicates work that the cron also does — deliberate: a checkout page hit
 * at minute 16 must show "expired" immediately, not up to a day later.
 */
export async function expireOrderIfDue(
  order: WithId<OrderDocument>,
): Promise<WithId<OrderDocument>> {
  if (order.status !== "pending") return order;
  if (new Date(order.expiresAt).getTime() > Date.now()) return order;

  const collection = await ordersCollection();
  const updated = await collection.findOneAndUpdate(
    { _id: order._id, status: "pending" },
    { $set: { status: "expired", amountLock: null } },
    { returnDocument: "after", includeResultMetadata: false },
  );

  return updated ?? order;
}

export interface ListOrdersOptions {
  merchantId: string;
  status?: OrderStatus;
  limit?: number;
}

export async function listOrdersForMerchant(
  options: ListOrdersOptions,
): Promise<WithId<OrderDocument>[]> {
  const collection = await ordersCollection();
  const andClauses: Filter<OrderDocument>[] = [
    { merchantId: options.merchantId },
    NOT_DELETED_FILTER,
    VISIBLE_ORDER_FILTER,
  ];
  if (options.status) andClauses.push({ status: options.status });

  return collection
    .find({ $and: andClauses })
    .sort({ createdAt: -1 })
    .limit(Math.min(options.limit ?? 25, 100))
    .toArray();
}

/** Aggregate revenue figures, in paise (excludes soft-deleted orders). Used by the dashboard. */
export interface MerchantTotals {
  paidCount: number;
  pendingCount: number;
  expiredCount: number;
  revenuePaise: number;
  todayRevenuePaise: number;
}

export async function merchantTotals(merchantId: string): Promise<MerchantTotals> {
  const collection = await ordersCollection();

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const [paid, pending, expired, todayPaid] = await Promise.all([
    collection
      .aggregate<{ count: number; total: number }>([
        { $match: { $and: [{ merchantId, status: "paid" }, NOT_DELETED_FILTER] } },
        { $group: { _id: null, count: { $sum: 1 }, total: { $sum: "$amountPaise" } } },
      ])
      .toArray(),
    collection.countDocuments({
      $and: [{ merchantId, status: "pending" }, NOT_DELETED_FILTER, VISIBLE_ORDER_FILTER],
    }),
    collection.countDocuments({
      $and: [{ merchantId, status: "expired" }, NOT_DELETED_FILTER, VISIBLE_ORDER_FILTER],
    }),
    collection
      .aggregate<{ total: number }>([
        {
          $match: {
            $and: [
              {
                merchantId,
                status: "paid",
                paidAt: { $gte: startOfToday.toISOString() },
              },
              NOT_DELETED_FILTER,
            ],
          },
        },
        { $group: { _id: null, total: { $sum: "$amountPaise" } } },
      ])
      .toArray(),
  ]);

  return {
    paidCount: paid[0]?.count ?? 0,
    pendingCount: pending,
    expiredCount: expired,
    revenuePaise: paid[0]?.total ?? 0,
    todayRevenuePaise: todayPaid[0]?.total ?? 0,
  };
}

/**
 * Inserts an order while storing an immutable snapshot of the merchant UPI ID
 * active at creation time so subsequent merchant UPI edits never break orders.
 */
export async function insertOrderWithSnapshot(
  input: Omit<OrderDocument, "upiIdSnapshot"> & { upiIdSnapshot: string },
): Promise<WithId<OrderDocument>> {
  const collection = await ordersCollection();
  const document: OrderDocument = {
    ...input,
    upiIdSnapshot: input.upiIdSnapshot.trim().toLowerCase(),
  };
  const result = await collection.insertOne(document);
  return { ...document, _id: result.insertedId };
}

/** Expires all pending orders for a soft-deleted merchant and releases amount locks. */
export async function expirePendingOrdersForMerchant(merchantId: string): Promise<number> {
  const collection = await ordersCollection();
  const result = await collection.updateMany(
    { merchantId, status: "pending" },
    { $set: { status: "expired", amountLock: null } },
  );
  return result.modifiedCount;
}

export type SubmitUtrResult =
  | { ok: true; order: WithId<OrderDocument>; idempotent?: boolean }
  | {
      ok: false;
      code: "NOT_PENDING" | "PAID" | "COOLDOWN" | "MAX_SUBMISSIONS";
      retryAfterSeconds?: number;
    };

/**
 * Atomically records a customer-submitted 12-digit UTR while `status === "pending"`.
 * - Submitting the same UTR twice is idempotent and does not consume a submission.
 * - Enforces a minimum 3-second cooldown between distinct UTR updates and a safety
 *   cap of 40 submissions per order while pending within the 5-minute window.
 */
export async function recordCustomerSubmittedUtr(
  orderId: string,
  utr: string,
): Promise<SubmitUtrResult> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(orderId)) return { ok: false, code: "NOT_PENDING" };

  const existing = await findOrderById(orderId);
  if (!existing) return { ok: false, code: "NOT_PENDING" };

  const current = await expireOrderIfDue(existing);
  if (current.status === "paid") return { ok: false, code: "PAID" };
  if (current.status !== "pending") return { ok: false, code: "NOT_PENDING" };

  // Idempotent when customer re-submits the exact same UTR on a pending order.
  if (current.submittedUtr === utr) {
    return { ok: true, order: current, idempotent: true };
  }

  const collection = await ordersCollection();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const cooldownCutoffIso = new Date(nowMs - UTR_COOLDOWN_MS).toISOString();

  const updated = await collection.findOneAndUpdate(
    {
      _id: new ObjectId(orderId),
      status: "pending",
      $and: [
        {
          $or: [
            { utrSubmissionsCount: { $exists: false } },
            { utrSubmissionsCount: { $lt: MAX_UTR_SUBMISSIONS_PER_ORDER } },
          ],
        },
        {
          $or: [
            { utrSubmittedAt: null },
            { utrSubmittedAt: { $exists: false } },
            { utrSubmittedAt: { $lte: cooldownCutoffIso } },
          ],
        },
      ],
    },
    {
      $set: {
        submittedUtr: utr,
        utrSubmittedAt: nowIso,
      },
      $inc: { utrSubmissionsCount: 1 },
    },
    { returnDocument: "after", includeResultMetadata: false },
  );

  if (updated) {
    return { ok: true, order: updated, idempotent: false };
  }

  const latest = await findOrderById(orderId);
  if (!latest) return { ok: false, code: "NOT_PENDING" };

  const freshLatest = await expireOrderIfDue(latest);
  if (freshLatest.status === "paid") return { ok: false, code: "PAID" };
  if (freshLatest.status !== "pending") return { ok: false, code: "NOT_PENDING" };
  if (freshLatest.submittedUtr === utr) {
    return { ok: true, order: freshLatest, idempotent: true };
  }

  if ((freshLatest.utrSubmissionsCount ?? 0) >= MAX_UTR_SUBMISSIONS_PER_ORDER) {
    const expiryRetry = Math.max(
      1,
      Math.ceil((new Date(freshLatest.expiresAt).getTime() - Date.now()) / 1000),
    );
    return {
      ok: false,
      code: "MAX_SUBMISSIONS",
      retryAfterSeconds: expiryRetry,
    };
  }

  const submittedMs = freshLatest.utrSubmittedAt
    ? new Date(freshLatest.utrSubmittedAt).getTime()
    : Date.now();
  const elapsedMs = Math.max(0, Date.now() - submittedMs);
  const retryAfterSeconds = Math.max(1, Math.ceil((UTR_COOLDOWN_MS - elapsedMs) / 1000));
  return {
    ok: false,
    code: "COOLDOWN",
    retryAfterSeconds,
  };
}

export interface AdminOrderView {
  id: string;
  merchantId: string;
  merchantName: string;
  externalOrderId: string;
  amountPaise: number;
  status: string;
  createdAt: string;
  expiresAt: string;
  paidAt: string | null;
  utrLast4: string | null;
  testMode: boolean;
  deletedAt: string | null;
}

/** Read-only non-secret order view for `admin` and `super_admin`. */
export async function listOrdersForAdmin(options: {
  status?: string;
  limit?: number;
  includeDeleted?: boolean;
} = {}): Promise<AdminOrderView[]> {
  const collection = await ordersCollection();
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
  const andClauses: Filter<OrderDocument>[] = [VISIBLE_ORDER_FILTER];
  if (!options.includeDeleted) {
    andClauses.push(NOT_DELETED_FILTER);
  }
  if (options.status && ["pending", "paid", "expired"].includes(options.status)) {
    andClauses.push({ status: options.status as OrderStatus });
  }
  const filter: Filter<OrderDocument> =
    andClauses.length === 1 ? andClauses[0] : { $and: andClauses };

  const docs = await collection.find(filter).sort({ createdAt: -1 }).limit(limit).toArray();
  return docs.map((doc) => {
    const rawUtr = doc.utr ?? doc.submittedUtr ?? null;
    return {
      id: doc._id.toHexString(),
      merchantId: doc.merchantId,
      merchantName: doc.merchantNameSnapshot ?? "",
      externalOrderId: doc.externalOrderId,
      amountPaise: doc.amountPaise,
      status: doc.status,
      createdAt: doc.createdAt,
      expiresAt: doc.expiresAt,
      paidAt: doc.paidAt ?? null,
      utrLast4: rawUtr ? rawUtr.slice(-4) : null,
      testMode: Boolean(doc.testMode),
      deletedAt: doc.deletedAt ? new Date(doc.deletedAt).toISOString() : null,
    };
  });
}

export interface BulkDeleteSkippedItem {
  id: string;
  reason: string;
}

export interface BulkDeleteResult {
  deleted: string[];
  skipped: BulkDeleteSkippedItem[];
}

/**
 * Atomically soft-deletes eligible (`status === "expired"` and not yet deleted)
 * orders belonging to `merchantId`. Foreign IDs report the exact same `"not_found"`
 * reason as missing IDs so existence is never leaked.
 */
export async function bulkSoftDeleteExpiredOrders(options: {
  orderIds: string[];
  merchantId: string;
  deletedBy: string;
}): Promise<BulkDeleteResult> {
  const { ObjectId } = await import("mongodb");
  const collection = await ordersCollection();

  const uniqueIds = Array.from(new Set(options.orderIds.map((id) => id.trim()).filter(Boolean)));
  const validObjectIds = uniqueIds
    .filter((id) => ObjectId.isValid(id))
    .map((id) => new ObjectId(id));

  const existingDocs =
    validObjectIds.length > 0
      ? await collection
          .find({ _id: { $in: validObjectIds } })
          .toArray()
      : [];

  const docById = new Map(existingDocs.map((doc) => [doc._id.toHexString(), doc]));
  const skipped: BulkDeleteSkippedItem[] = [];
  const candidateIds: string[] = [];

  for (const id of uniqueIds) {
    const doc = docById.get(id);
    if (!doc || doc.merchantId !== options.merchantId) {
      skipped.push({ id, reason: "not_found" });
      continue;
    }
    if (doc.deletedAt !== null && doc.deletedAt !== undefined) {
      skipped.push({ id, reason: "already_deleted" });
      continue;
    }
    if (!isOrderDeletable(doc)) {
      skipped.push({
        id,
        reason: doc.status === "paid" ? "paid_order" : "pending_order",
      });
      continue;
    }
    candidateIds.push(id);
  }

  if (candidateIds.length === 0) {
    return { deleted: [], skipped };
  }

  const candidateObjectIds = candidateIds.map((id) => new ObjectId(id));
  const deleteNow = new Date();

  const updateRes = await collection.updateMany(
    {
      _id: { $in: candidateObjectIds },
      merchantId: options.merchantId,
      status: "expired",
      deletedAt: null,
    },
    {
      $set: {
        deletedAt: deleteNow,
        deletedBy: options.deletedBy,
      },
    },
  );

  // Fast path: every eligible candidate won the atomic conditional update.
  if (updateRes.modifiedCount === candidateIds.length) {
    return { deleted: candidateIds, skipped };
  }

  // Concurrent race occurred between read and updateMany: inspect exact final state per candidate.
  const afterDocs = await collection
    .find({ _id: { $in: candidateObjectIds }, merchantId: options.merchantId })
    .toArray();
  const afterMap = new Map(afterDocs.map((d) => [d._id.toHexString(), d]));
  const deleted: string[] = [];

  for (const id of candidateIds) {
    const doc = afterMap.get(id);
    if (!doc) {
      skipped.push({ id, reason: "not_found" });
      continue;
    }
    const deletedMs = doc.deletedAt ? new Date(doc.deletedAt).getTime() : null;
    if (deletedMs === deleteNow.getTime()) {
      deleted.push(id);
    } else if (doc.status === "paid") {
      skipped.push({ id, reason: "paid_order" });
    } else if (doc.status === "pending") {
      skipped.push({ id, reason: "pending_order" });
    } else {
      skipped.push({ id, reason: "already_deleted" });
    }
  }

  return { deleted, skipped };
}

export interface AutoDeleteRunResult {
  ran: boolean;
  throttled?: boolean;
  deletedCount: number;
}

/**
 * Shared atomic cleanup for auto-delete expired orders.
 * Soft-deletes up to `AUTO_DELETE_BATCH_LIMIT` (500) orders where:
 *  - `merchantId` matches
 *  - `status === "expired"`
 *  - `expiresAt <= now - afterMinutes`
 *  - `deletedAt === null` (unset)
 *  - NO customer UTR was submitted (`utrSubmissionsCount` missing or 0)
 * Never modifies paid orders, pending orders, recent expired orders, or orders with submitted UTRs.
 */
export async function runAutoDeleteExpiredOrdersForMerchant(options: {
  merchant: Pick<WithId<MerchantDocument>, "_id" | "autoDeleteExpired">;
  source: "orders_page" | "create_order" | "cron";
  nowMs?: number;
}): Promise<AutoDeleteRunResult> {
  const config = normalizeAutoDeleteConfig(options.merchant.autoDeleteExpired);
  // If merchant opted into 30-min auto-delete, use that; otherwise still clean
  // hidden no-UTR expired orders older than 24 hours in the background.
  const effectiveAfterMinutes = config.enabled
    ? config.afterMinutes
    : HIDDEN_NO_UTR_CLEANUP_AFTER_MINUTES;

  const merchantId = options.merchant._id.toHexString();
  const nowMs = options.nowMs ?? Date.now();
  const eligibility = buildAutoDeleteEligibilityFilter(merchantId, effectiveAfterMinutes, nowMs);
  const strictNoUtrFilter: Filter<OrderDocument> = {
    $and: [
      eligibility as Filter<OrderDocument>,
      {
        $or: [
          { submittedUtr: null },
          { submittedUtr: { $exists: false } },
          { submittedUtr: "" },
        ],
      },
      {
        $or: [{ utr: null }, { utr: { $exists: false } }, { utr: "" }],
      },
    ],
  };
  const collection = await ordersCollection();

  const candidates = await collection
    .find(strictNoUtrFilter, { projection: { _id: 1 } })
    .sort({ expiresAt: 1 })
    .limit(AUTO_DELETE_BATCH_LIMIT)
    .toArray();

  if (candidates.length === 0) {
    return { ran: true, deletedCount: 0 };
  }

  const candidateObjectIds = candidates.map((doc) => doc._id);
  const res = await collection.updateMany(
    {
      _id: { $in: candidateObjectIds },
      ...strictNoUtrFilter,
    } as Filter<OrderDocument>,
    {
      $set: {
        deletedAt: new Date(nowMs),
        deletedBy: "system:auto_delete",
      },
    },
  );

  const deletedCount = res.modifiedCount;
  if (deletedCount > 0) {
    // Emit one audit entry only when rows were removed; never blocks failure recovery.
    await logEvent({
      actorId: "system:auto_delete",
      actorRole: "system",
      merchantId,
      action: "order.auto_deleted",
      targetType: "order",
      targetId: merchantId,
      outcome: "success",
      meta: {
        deletedCount,
        afterMinutes: effectiveAfterMinutes,
        source: options.source,
      },
    });
  }

  return { ran: true, deletedCount };
}

/**
 * Throttled lazy cleanup wrapper (at most once per 10 minutes per merchant).
 * Runs either the 30-min merchant setting (when enabled) or the baseline 24-hour
 * hidden no-UTR expired order cleanup cleanly in the background.
 */
export async function maybeRunThrottledAutoDeleteForMerchant(options: {
  merchant: Pick<WithId<MerchantDocument>, "_id" | "autoDeleteExpired">;
  source: "orders_page" | "create_order";
  nowMs?: number;
}): Promise<AutoDeleteRunResult> {
  const merchantId = options.merchant._id.toHexString();
  const rl = await rateLimit(
    `autodelete:merchant:${merchantId}`,
    1,
    AUTO_DELETE_THROTTLE_SECONDS,
  );
  if (!rl.allowed) {
    return { ran: false, throttled: true, deletedCount: 0 };
  }

  return runAutoDeleteExpiredOrdersForMerchant(options);
}

/** Daily Vercel Cron batch runner across all approved merchants (30m if enabled, else 24h for hidden no-UTR orders). */
export async function runAutoDeleteCronBatch(options?: {
  nowMs?: number;
}): Promise<{ merchantsChecked: number; totalDeleted: number }> {
  const db = await getDb();
  const merchants = await db
    .collection<MerchantDocument>(COLLECTIONS.merchants)
    .find(
      { status: "approved" },
      { projection: { _id: 1, autoDeleteExpired: 1 } },
    )
    .limit(250)
    .toArray();

  let totalDeleted = 0;
  for (const merchant of merchants) {
    const res = await runAutoDeleteExpiredOrdersForMerchant({
      merchant,
      source: "cron",
      nowMs: options?.nowMs,
    });
    totalDeleted += res.deletedCount;
  }

  return {
    merchantsChecked: merchants.length,
    totalDeleted,
  };
}
