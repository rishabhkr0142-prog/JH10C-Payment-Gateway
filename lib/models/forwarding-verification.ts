import "server-only";

import type { Collection } from "mongodb";
import { COLLECTIONS, getDb } from "@/lib/db";
import { normalizeAndValidateGoogleForwardingUrl } from "@/lib/inbound/google-link";
import type {
  ForwardingVerificationDocument,
  ForwardingVerificationView,
} from "@/lib/models/gateway-types";
import { ensureInboundIndexes } from "@/lib/models/inbound-tokens";

const VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_VERIFICATIONS_PER_MERCHANT = 3;

export async function forwardingVerificationsCollection(): Promise<
  Collection<ForwardingVerificationDocument>
> {
  const db = await getDb();
  return db.collection<ForwardingVerificationDocument>(COLLECTIONS.forwardingVerifications);
}

/**
 * Persists a validated Google forwarding confirmation link for a merchant,
 * keeping at most the newest 3 active links and expiring each after 24 hours.
 * Never logs or exposes the link string.
 */
export async function saveForwardingVerification(
  merchantId: string,
  rawLink: string,
  now = new Date(),
): Promise<{ saved: true; id: string } | { saved: false; reason: "invalid_link" }> {
  const safeLink = normalizeAndValidateGoogleForwardingUrl(rawLink);
  if (!safeLink) {
    return { saved: false, reason: "invalid_link" };
  }

  await ensureInboundIndexes();
  const collection = await forwardingVerificationsCollection();
  const expiresAt = new Date(now.getTime() + VERIFICATION_TTL_MS);

  const upserted = await collection.findOneAndUpdate(
    { merchantId, link: safeLink },
    {
      $set: {
        merchantId,
        link: safeLink,
        receivedAt: now,
        expiresAt,
      },
    },
    { upsert: true, returnDocument: "after", includeResultMetadata: false },
  );

  // Trim older records so a merchant holds at most MAX_VERIFICATIONS_PER_MERCHANT rows.
  const active = await collection
    .find({ merchantId })
    .sort({ receivedAt: -1 })
    .project({ _id: 1 })
    .toArray();

  if (active.length > MAX_VERIFICATIONS_PER_MERCHANT) {
    const staleIds = active.slice(MAX_VERIFICATIONS_PER_MERCHANT).map((doc) => doc._id);
    if (staleIds.length > 0) {
      await collection.deleteMany({ _id: { $in: staleIds }, merchantId });
    }
  }

  return {
    saved: true,
    id: upserted?._id.toString() ?? active[0]?._id.toString() ?? "",
  };
}

/** Returns only non-expired verification links belonging to `merchantId`. */
export async function listActiveForwardingVerifications(
  merchantId: string,
  now = new Date(),
): Promise<ForwardingVerificationView[]> {
  const collection = await forwardingVerificationsCollection();
  const docs = await collection
    .find({ merchantId, expiresAt: { $gt: now } })
    .sort({ receivedAt: -1 })
    .limit(MAX_VERIFICATIONS_PER_MERCHANT)
    .toArray();

  return docs.map((doc) => ({
    id: doc._id.toString(),
    link: doc.link,
    receivedAt: doc.receivedAt.toISOString(),
    expiresAt: doc.expiresAt.toISOString(),
  }));
}

export async function clearMerchantForwardingVerifications(merchantId: string): Promise<number> {
  const collection = await forwardingVerificationsCollection();
  const res = await collection.deleteMany({ merchantId });
  return res.deletedCount ?? 0;
}
