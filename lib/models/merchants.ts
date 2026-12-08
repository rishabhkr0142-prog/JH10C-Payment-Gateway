import "server-only";

import type { Collection, WithId } from "mongodb";
import { COLLECTIONS, getDb } from "@/lib/db";
import type { MerchantDocument, MerchantView } from "@/lib/models/gateway-types";

/**
 * Merchant model.
 *
 * Every function here deals in `MerchantDocument` for internal use and
 * `MerchantView` for anything that leaves the server. `toMerchantView` is the
 * only converter — it drops `passwordHash`, `apiKeyHash` and `webhookSecret`.
 */

/**
 * Mongo's own `WithId<MerchantDocument>` would be the natural type here, but the
 * rest of the codebase passes ids around as strings. This alias keeps the
 * `_id: ObjectId` that the driver actually returns, and `merchantIdString()`
 * is the single place that converts it for storage in audit logs / orders.
 */
export type MerchantDocumentWithId = WithId<MerchantDocument>;

export function merchantIdString(merchant: MerchantDocumentWithId): string {
  return merchant._id.toString();
}

export async function merchantsCollection(): Promise<Collection<MerchantDocument>> {
  const db = await getDb();
  return db.collection<MerchantDocument>(COLLECTIONS.merchants);
}

export function inboundDomain(): string {
  return (process.env.INBOUND_DOMAIN || "inbound.localhost").trim();
}

export function forwardingAddress(inboxId: string): string {
  return `${inboxId}@${inboundDomain()}`;
}

/** Strips secrets. The ONLY function allowed to produce a `MerchantView`. */
export function toMerchantView(document: WithId<MerchantDocument>): MerchantView {
  return {
    id: document._id.toString(),
    email: document.email,
    upiId: document.upiId,
    inboxId: document.inboxId,
    forwardingAddress: forwardingAddress(document.inboxId),
    apiKeyPrefix: document.apiKeyPrefix,
    webhookUrl: document.webhookUrl,
    forwardingVerified: Boolean(document.forwardingVerified),
    forwardingConfirmUrl: document.forwardingConfirmUrl ?? "",
    mode: document.mode,
    branding: {
      name: document.branding?.name || "Store",
      logoUrl: document.branding?.logoUrl || "",
      color: document.branding?.color || "#ffffff",
    },
    createdAt: document.createdAt,
  };
}

export async function findMerchantByEmail(email: string): Promise<MerchantDocumentWithId | null> {
  const collection = await merchantsCollection();
  const document = await collection.findOne({ email: email.trim().toLowerCase() });
  return document as MerchantDocumentWithId | null;
}

export async function findMerchantById(id: string): Promise<MerchantDocumentWithId | null> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(id)) return null;

  const collection = await merchantsCollection();
  const document = await collection.findOne({ _id: new ObjectId(id) });
  return document as MerchantDocumentWithId | null;
}

export async function findMerchantByInboxId(inboxId: string): Promise<MerchantDocumentWithId | null> {
  const collection = await merchantsCollection();
  const document = await collection.findOne({ inboxId: inboxId.trim().toLowerCase() });
  return document as MerchantDocumentWithId | null;
}

/** Finds a merchant by the SHA-256 digest of their API key. */
export async function findMerchantByApiKeyHash(
  apiKeyHash: string,
): Promise<MerchantDocumentWithId | null> {
  const collection = await merchantsCollection();
  const document = await collection.findOne({ apiKeyHash });
  return document as MerchantDocumentWithId | null;
}

export interface CreateMerchantInput {
  email: string;
  passwordHash: string;
  upiId: string;
  inboxId: string;
  apiKeyPrefix: string;
  apiKeyHash: string;
  webhookSecret: string;
  brandingName: string;
}

export async function insertMerchant(input: CreateMerchantInput): Promise<MerchantDocumentWithId> {
  const collection = await merchantsCollection();
  const now = new Date().toISOString();

  const document: MerchantDocument = {
    email: input.email,
    passwordHash: input.passwordHash,
    upiId: input.upiId,
    inboxId: input.inboxId,
    apiKeyPrefix: input.apiKeyPrefix,
    apiKeyHash: input.apiKeyHash,
    webhookUrl: "",
    webhookSecret: input.webhookSecret,
    forwardingVerified: false,
    forwardingConfirmUrl: "",
    mode: "test", // every merchant starts in test mode; live is enabled manually
    branding: { name: input.brandingName, logoUrl: "", color: "#ffffff" },
    createdAt: now,
    updatedAt: now,
  };

  const result = await collection.insertOne(document);
  return { ...document, _id: result.insertedId };
}

/** Replaces the API key hash/prefix and returns nothing secret. */
export async function rotateMerchantApiKey(
  merchantId: string,
  apiKeyPrefix: string,
  apiKeyHash: string,
): Promise<void> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(merchantId)) throw new Error("Invalid merchant id.");

  const collection = await merchantsCollection();
  await collection.updateOne(
    { _id: new ObjectId(merchantId) },
    { $set: { apiKeyPrefix, apiKeyHash, updatedAt: new Date().toISOString() } },
  );
}

export async function updateMerchant(
  merchantId: string,
  patch: Partial<Omit<MerchantDocument, "_id" | "email" | "passwordHash">>,
): Promise<void> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(merchantId)) throw new Error("Invalid merchant id.");

  const collection = await merchantsCollection();
  await collection.updateOne(
    { _id: new ObjectId(merchantId) },
    { $set: { ...patch, updatedAt: new Date().toISOString() } },
  );
}

/** Used by the signup retry loop when an inboxId collides. */
export async function inboxIdExists(inboxId: string): Promise<boolean> {
  const collection = await merchantsCollection();
  const count = await collection.countDocuments({ inboxId }, { limit: 1 });
  return count > 0;
}

export async function listMerchants(limit = 100): Promise<MerchantDocumentWithId[]> {
  const collection = await merchantsCollection();
  const documents = await collection.find({}).sort({ createdAt: -1 }).limit(limit).toArray();
  return documents as MerchantDocumentWithId[];
}
