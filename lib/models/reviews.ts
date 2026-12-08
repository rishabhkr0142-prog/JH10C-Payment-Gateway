import "server-only";

import type { Collection, ObjectId, WithId } from "mongodb";
import { COLLECTIONS, getDb } from "@/lib/db";
import { ordersCollection } from "@/lib/models/orders";
import type { AdminReview, PublicReview, ReviewStatus } from "@/lib/types";

/**
 * Verified merchant reviews (`reviews` collection).
 *
 * Rules enforced by model + API:
 *   - Unique index on `merchantId` (one review per merchant)
 *   - Only merchants with >= 1 real `paid` order in `orders` can submit
 *   - Only `approved` reviews ever appear on the public landing page
 *   - Display name uses business name (never email)
 */

export interface ReviewDocument {
  _id?: ObjectId;
  merchantId: string;
  authorName: string;
  rating: number;
  text: string;
  status: ReviewStatus;
  createdAt: Date;
  updatedAt?: Date;
}

export async function reviewsCollection(): Promise<Collection<ReviewDocument>> {
  const db = await getDb();
  return db.collection<ReviewDocument>(COLLECTIONS.reviews);
}

/** Ensures an email address is never displayed publicly as a reviewer name. */
export function resolveMerchantAuthorName(
  businessName: string | null | undefined,
  discordUsername?: string | null,
): string {
  const cleanBusiness = String(businessName ?? "")
    .replace(/[<>]/g, "")
    .trim()
    .slice(0, 60);
  if (cleanBusiness && !cleanBusiness.includes("@")) {
    return cleanBusiness;
  }

  const cleanDiscord = String(discordUsername ?? "")
    .replace(/[<>]/g, "")
    .trim()
    .slice(0, 60);
  if (cleanDiscord && !cleanDiscord.includes("@")) {
    return cleanDiscord;
  }

  return "Verified Merchant";
}

function toPublicReview(doc: WithId<ReviewDocument>): PublicReview {
  return {
    id: doc._id.toString(),
    authorName: doc.authorName,
    rating: doc.rating,
    text: doc.text,
    createdAt:
      doc.createdAt instanceof Date
        ? doc.createdAt.toISOString()
        : String(doc.createdAt ?? ""),
  };
}

function toAdminReview(doc: WithId<ReviewDocument>): AdminReview {
  return {
    ...toPublicReview(doc),
    merchantId: doc.merchantId,
    status: doc.status,
  };
}

export async function countPaidOrdersForMerchant(merchantId: string): Promise<number> {
  const orders = await ordersCollection();
  return orders.countDocuments({ merchantId, status: "paid" });
}

export async function findReviewByMerchantId(merchantId: string): Promise<AdminReview | null> {
  const collection = await reviewsCollection();
  const doc = await collection.findOne({ merchantId });
  return doc ? toAdminReview(doc) : null;
}

export async function insertReview(input: {
  merchantId: string;
  authorName: string;
  rating: number;
  text: string;
}): Promise<AdminReview> {
  const collection = await reviewsCollection();
  const now = new Date();
  const doc: ReviewDocument = {
    merchantId: input.merchantId,
    authorName: input.authorName,
    rating: input.rating,
    text: input.text,
    status: "pending",
    createdAt: now,
    updatedAt: now,
  };

  const result = await collection.insertOne(doc);
  return {
    id: result.insertedId.toString(),
    merchantId: doc.merchantId,
    authorName: doc.authorName,
    rating: doc.rating,
    text: doc.text,
    status: doc.status,
    createdAt: now.toISOString(),
  };
}

export async function listApprovedReviews(limit = 12): Promise<PublicReview[]> {
  const collection = await reviewsCollection();
  const docs = await collection
    .find({ status: "approved" })
    .sort({ createdAt: -1 })
    .limit(limit)
    .toArray();
  return docs.map(toPublicReview);
}

export async function listAllReviewsForAdmin(limit = 100): Promise<AdminReview[]> {
  const collection = await reviewsCollection();
  const docs = await collection
    .find({})
    .sort({ createdAt: -1 })
    .limit(limit)
    .toArray();
  return docs.map(toAdminReview);
}

export async function updateReviewStatus(
  id: string,
  status: Extract<ReviewStatus, "approved" | "rejected">,
): Promise<AdminReview | null> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(id)) return null;

  const collection = await reviewsCollection();
  const updated = await collection.findOneAndUpdate(
    { _id: new ObjectId(id) },
    { $set: { status, updatedAt: new Date() } },
    { returnDocument: "after", includeResultMetadata: false },
  );
  return updated ? toAdminReview(updated) : null;
}

export async function deleteReviewById(id: string): Promise<boolean> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(id)) return false;

  const collection = await reviewsCollection();
  const result = await collection.deleteOne({ _id: new ObjectId(id) });
  return result.deletedCount === 1;
}
