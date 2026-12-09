import "server-only";

import type { Collection, Filter, WithId } from "mongodb";
import { COLLECTIONS, getDb } from "@/lib/db";
import type { OrderDocument, OrderStatus } from "@/lib/models/gateway-types";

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
  const filter: Filter<OrderDocument> = { merchantId: options.merchantId };
  if (options.status) filter.status = options.status;

  return collection
    .find(filter)
    .sort({ createdAt: -1 })
    .limit(Math.min(options.limit ?? 25, 100))
    .toArray();
}

/** Aggregate revenue figures, in paise. Used by the dashboard. */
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
        { $match: { merchantId, status: "paid" } },
        { $group: { _id: null, count: { $sum: 1 }, total: { $sum: "$amountPaise" } } },
      ])
      .toArray(),
    collection.countDocuments({ merchantId, status: "pending" }),
    collection.countDocuments({ merchantId, status: "expired" }),
    collection
      .aggregate<{ total: number }>([
        {
          $match: {
            merchantId,
            status: "paid",
            paidAt: { $gte: startOfToday.toISOString() },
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
  | { ok: true; order: WithId<OrderDocument> }
  | { ok: false; code: "NOT_PENDING" | "MAX_SUBMISSIONS" };

/**
 * Atomically records a customer-submitted 12-digit UTR while enforcing
 * status === "pending" and at most 3 submissions per order.
 */
export async function recordCustomerSubmittedUtr(
  orderId: string,
  utr: string,
): Promise<SubmitUtrResult> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(orderId)) return { ok: false, code: "NOT_PENDING" };

  const collection = await ordersCollection();
  const now = new Date().toISOString();

  const updated = await collection.findOneAndUpdate(
    {
      _id: new ObjectId(orderId),
      status: "pending",
      $or: [
        { utrSubmissionsCount: { $exists: false } },
        { utrSubmissionsCount: { $lt: 3 } },
      ],
    },
    {
      $set: {
        submittedUtr: utr,
        utrSubmittedAt: now,
      },
      $inc: { utrSubmissionsCount: 1 },
    },
    { returnDocument: "after", includeResultMetadata: false },
  );

  if (updated) {
    return { ok: true, order: updated };
  }

  const latest = await findOrderById(orderId);
  if (latest && latest.status === "pending" && (latest.utrSubmissionsCount ?? 0) >= 3) {
    return { ok: false, code: "MAX_SUBMISSIONS" };
  }
  return { ok: false, code: "NOT_PENDING" };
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
}

/** Read-only non-secret order view for `admin` and `super_admin`. */
export async function listOrdersForAdmin(options: {
  status?: string;
  limit?: number;
} = {}): Promise<AdminOrderView[]> {
  const collection = await ordersCollection();
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
  const filter: Record<string, unknown> = {};
  if (options.status && ["pending", "paid", "expired"].includes(options.status)) {
    filter.status = options.status;
  }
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
    };
  });
}
