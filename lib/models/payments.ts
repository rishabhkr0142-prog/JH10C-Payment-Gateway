import "server-only";

import type { Collection, Filter, WithId } from "mongodb";
import { COLLECTIONS, getDb } from "@/lib/db";
import type { PaymentDocument, PaymentStatus } from "@/lib/models/gateway-types";

/**
 * Payment model — one document per UPI credit observed in a merchant's inbox.
 *
 * Created by the inbound-email parser (Stage 3), consumed by the verifier
 * (Stage 4). Until then this module only provides the read/query surface the
 * dashboard needs, so Stage 1 can ship without pretending the parser works.
 *
 * `status`:
 *   - "unverified" → DKIM failed; stored for the merchant to inspect, never
 *                    auto-approved.
 *   - "unclaimed"  → verified, waiting for a matching order claim.
 *   - "claimed"    → atomically attached to exactly one paid order.
 */

export async function paymentsCollection(): Promise<Collection<PaymentDocument>> {
  const db = await getDb();
  return db.collection<PaymentDocument>(COLLECTIONS.payments);
}

export async function findPaymentByUtr(
  merchantId: string,
  utr: string,
): Promise<WithId<PaymentDocument> | null> {
  const collection = await paymentsCollection();
  return collection.findOne({ merchantId, utr });
}

/** "Unmatched payments" page: credits that never found an order. */
export async function listUnmatchedPayments(
  merchantId: string,
  limit = 25,
): Promise<WithId<PaymentDocument>[]> {
  const collection = await paymentsCollection();
  const filter: Filter<PaymentDocument> = { merchantId, status: "unclaimed" };

  return collection.find(filter).sort({ receivedAt: -1 }).limit(Math.min(limit, 100)).toArray();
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
    .sort({ receivedAt: -1 })
    .limit(Math.min(options.limit ?? 25, 100))
    .toArray();
}

export async function countUnmatchedPayments(merchantId: string): Promise<number> {
  const collection = await paymentsCollection();
  return collection.countDocuments({ merchantId, status: "unclaimed" });
}
