import "server-only";

import type { Collection, Filter, WithId } from "mongodb";
import { COLLECTIONS, getDb } from "@/lib/db";
import { isRecentUnclaimedDifferentUtrPayment } from "@/lib/checkout/utr-check-state";
import { ensureInboundIndexes } from "@/lib/models/inbound-tokens";
import type { ParsedFamAppPayment } from "@/lib/inbound/parser";
import type { PaymentDocument, PaymentStatus } from "@/lib/models/gateway-types";

/**
 * Payment model — one document per UPI credit observed in a merchant's inbox.
 *
 * `status`:
 *   - "unmatched"  → DKIM-verified & parsed in Stage 3, waiting for Stage 4 matching.
 *   - "unclaimed"  → legacy Stage 1 unmatched status alias.
 *   - "unverified" → legacy unverified status.
 *   - "claimed"    → atomically attached to exactly one paid order (Stage 4).
 */

export async function paymentsCollection(): Promise<Collection<PaymentDocument>> {
  const db = await getDb();
  return db.collection<PaymentDocument>(COLLECTIONS.payments);
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: number }).code === 11000
  );
}

export type InsertInboundPaymentResult =
  | { outcome: "accepted"; paymentId: string }
  | { outcome: "duplicate" };

/**
 * Inserts a DKIM-verified FamApp credit as `"unmatched"`.
 * Relies on `(merchantId, utr)` and `(merchantId, messageIdHash)` unique indexes
 * so duplicate or concurrent deliveries are strictly idempotent.
 */
export async function insertInboundPayment(
  merchantId: string,
  payment: ParsedFamAppPayment,
): Promise<InsertInboundPaymentResult> {
  await ensureInboundIndexes();
  const collection = await paymentsCollection();

  const document: PaymentDocument = {
    merchantId,
    utr: payment.utr,
    amountPaise: payment.amountPaise,
    paymentTimeUtc: payment.paymentTimeUtc,
    famTransactionId: payment.famTransactionId,
    messageIdHash: payment.messageIdHash,
    rawSha256: payment.rawSha256,
    status: "unmatched",
    timeMismatch: payment.timeMismatch,
    createdAt: new Date().toISOString(),
  };

  try {
    const result = await collection.insertOne(document);
    return { outcome: "accepted", paymentId: result.insertedId.toString() };
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      return { outcome: "duplicate" };
    }
    throw error;
  }
}

export async function findPaymentByUtr(
  merchantId: string,
  utr: string,
): Promise<WithId<PaymentDocument> | null> {
  const collection = await paymentsCollection();
  return collection.findOne({ merchantId, utr });
}

/** "Unmatched payments" page: verified credits waiting for matching or manual settlement. */
export async function listUnmatchedPayments(
  merchantId: string,
  limit = 50,
): Promise<WithId<PaymentDocument>[]> {
  const collection = await paymentsCollection();
  const filter: Filter<PaymentDocument> = {
    merchantId,
    status: { $in: ["unmatched", "unclaimed"] },
  };

  return collection
    .find(filter)
    .sort({ paymentTimeUtc: -1, createdAt: -1, receivedAt: -1 })
    .limit(Math.min(limit, 100))
    .toArray();
}

export async function listPaymentsForMerchant(options: {
  merchantId: string;
  status?: PaymentStatus;
  limit?: number;
}): Promise<WithId<PaymentDocument>[]> {
  const collection = await paymentsCollection();
  const filter: Filter<PaymentDocument> = { merchantId: options.merchantId };
  if (options.status) filter.status = options.status;

  return collection
    .find(filter)
    .sort({ paymentTimeUtc: -1, createdAt: -1, receivedAt: -1 })
    .limit(Math.min(options.limit ?? 25, 100))
    .toArray();
}

export async function countUnmatchedPayments(merchantId: string): Promise<number> {
  const collection = await paymentsCollection();
  return collection.countDocuments({
    merchantId,
    status: { $in: ["unmatched", "unclaimed"] },
  });
}

export interface AdminPaymentView {
  id: string;
  merchantId: string;
  utrLast4: string;
  amountPaise: number;
  paymentTimeUtc: string;
  status: string;
  timeMismatch: boolean;
  createdAt: string;
}

/** Read-only non-secret payment receipts view for `admin` and `super_admin`. */
export async function listPaymentsForAdmin(options: {
  status?: string;
  limit?: number;
} = {}): Promise<AdminPaymentView[]> {
  const collection = await paymentsCollection();
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
  const filter: Record<string, unknown> = {};
  if (options.status && ["unmatched", "unclaimed", "unverified", "claimed"].includes(options.status)) {
    filter.status = options.status;
  } else {
    filter.status = { $in: ["unmatched", "unclaimed"] };
  }
  const docs = await collection.find(filter).sort({ createdAt: -1 }).limit(limit).toArray();
  return docs.map((doc) => ({
    id: doc._id.toHexString(),
    merchantId: doc.merchantId,
    utrLast4: doc.utr ? doc.utr.slice(-4) : "",
    amountPaise: doc.amountPaise,
    paymentTimeUtc: doc.paymentTimeUtc ?? doc.receivedAt ?? doc.createdAt ?? "",
    status: doc.status,
    timeMismatch: Boolean(doc.timeMismatch),
    createdAt: doc.createdAt ?? "",
  }));
}

/**
 * Returns strictly a boolean indicating whether THIS merchant has recently received
 * an unclaimed payment of the exact same `amountPaise` with a different UTR.
 * Never exposes any UTR or payer info and never modifies payment/order state.
 */
export async function hasRecentUnclaimedPaymentWithDifferentUtr(params: {
  merchantId: string;
  amountPaise: number;
  submittedUtr: string;
  createdAt: string;
  expiresAt: string;
}): Promise<boolean> {
  if (!params.merchantId || !params.submittedUtr) return false;
  const collection = await paymentsCollection();
  const docs = await collection
    .find(
      {
        merchantId: params.merchantId,
        amountPaise: params.amountPaise,
        status: { $in: ["unmatched", "unclaimed"] },
        utr: { $ne: params.submittedUtr },
        $or: [{ claimedByOrderId: null }, { claimedByOrderId: { $exists: false } }],
      },
      {
        projection: {
          merchantId: 1,
          amountPaise: 1,
          status: 1,
          claimedByOrderId: 1,
          utr: 1,
          paymentTimeUtc: 1,
          receivedAt: 1,
          createdAt: 1,
        },
      },
    )
    .sort({ _id: -1 })
    .limit(10)
    .toArray();

  return docs.some((doc) => isRecentUnclaimedDifferentUtrPayment(doc, params));
}
