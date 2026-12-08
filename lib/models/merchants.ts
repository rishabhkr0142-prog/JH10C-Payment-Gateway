import "server-only";

import type { Collection, Filter, WithId } from "mongodb";
import { COLLECTIONS, getDb } from "@/lib/db";
import {
  generateApiKey,
  generateInboxId,
  generateWebhookSecret,
  sealOneTimeApiKey,
  unsealOneTimeApiKey,
} from "@/lib/auth/gateway-crypto";
import type {
  AdminMerchantView,
  MerchantDocument,
  MerchantStatus,
  MerchantView,
} from "@/lib/models/gateway-types";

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

export function forwardingAddress(inboxId: string | null | undefined): string {
  if (!inboxId) return "";
  return `${inboxId}@${inboundDomain()}`;
}

export function resolveMerchantStatus(document: Pick<MerchantDocument, "status">): MerchantStatus {
  return document.status ?? "pending";
}

/** Strips secrets. The ONLY function allowed to produce a `MerchantView`. */
export function toMerchantView(document: WithId<MerchantDocument>): MerchantView {
  return {
    id: document._id.toString(),
    email: document.email,
    upiId: document.upiId,
    discordId: document.discordId ?? null,
    discordUsername: document.discordUsername ?? "",
    businessName: document.businessName ?? document.branding?.name ?? "",
    status: resolveMerchantStatus(document),
    requestedAt: document.requestedAt ?? document.createdAt,
    reviewedAt: document.reviewedAt ?? null,
    reviewNote: document.reviewNote ?? "",
    inboxId: document.inboxId ?? null,
    forwardingAddress: forwardingAddress(document.inboxId),
    apiKeyPrefix: document.apiKeyPrefix ?? "",
    webhookUrl: document.webhookUrl ?? "",
    forwardingVerified: Boolean(document.forwardingVerified),
    forwardingConfirmUrl: document.forwardingConfirmUrl ?? "",
    mode: document.mode,
    branding: {
      name: document.branding?.name || document.businessName || "Store",
      logoUrl: document.branding?.logoUrl || "",
      color: document.branding?.color || "#ffffff",
    },
    createdAt: document.createdAt,
  };
}

/** Admin UI view — omits passwordHash, apiKeyHash, webhookSecret, and initialApiKeySealed. */
export function toAdminMerchantView(document: WithId<MerchantDocument>): AdminMerchantView {
  return {
    id: document._id.toString(),
    discordId: document.discordId ?? null,
    discordUsername: document.discordUsername ?? "",
    email: document.email,
    upiId: document.upiId,
    businessName: document.businessName ?? document.branding?.name ?? "",
    requestReason: document.requestReason ?? "",
    status: resolveMerchantStatus(document),
    requestedAt: document.requestedAt ?? document.createdAt,
    reviewedAt: document.reviewedAt ?? null,
    reviewedBy: document.reviewedBy ?? null,
    reviewNote: document.reviewNote ?? "",
    mode: document.mode,
    apiKeyPrefix: document.apiKeyPrefix ?? "",
    inboxId: document.inboxId ?? null,
    forwardingVerified: Boolean(document.forwardingVerified),
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}

export async function findMerchantByEmail(email: string): Promise<MerchantDocumentWithId | null> {
  const collection = await merchantsCollection();
  const document = await collection.findOne({ email: email.trim().toLowerCase() });
  return document as MerchantDocumentWithId | null;
}

export async function findMerchantByDiscordId(
  discordId: string,
): Promise<MerchantDocumentWithId | null> {
  if (!discordId) return null;
  const collection = await merchantsCollection();
  const document = await collection.findOne({ discordId: discordId.trim() });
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

export interface CreatePendingMerchantInput {
  email: string;
  passwordHash: string;
  upiId: string;
  discordId: string;
  discordUsername: string;
  businessName: string;
  requestReason: string;
}

/**
 * Inserts a merchant onboarding request in `"pending"` status.
 * Generates NO API key, NO webhook secret, and NO inbox address before admin approval.
 */
export async function insertPendingMerchant(
  input: CreatePendingMerchantInput,
): Promise<MerchantDocumentWithId> {
  const collection = await merchantsCollection();
  const now = new Date().toISOString();
  const fallbackName = input.businessName || input.discordUsername || input.email.split("@")[0].slice(0, 40) || "Store";

  const document: MerchantDocument = {
    email: input.email,
    passwordHash: input.passwordHash,
    upiId: input.upiId,
    discordId: input.discordId,
    discordUsername: input.discordUsername,
    businessName: input.businessName,
    requestReason: input.requestReason,
    status: "pending",
    requestedAt: now,
    reviewedAt: null,
    reviewedBy: null,
    reviewNote: "",
    inboxId: null,
    apiKeyPrefix: "",
    apiKeyHash: null,
    webhookUrl: "",
    webhookSecret: "",
    initialApiKeySealed: null,
    forwardingVerified: false,
    forwardingConfirmUrl: "",
    mode: "test",
    branding: { name: fallbackName, logoUrl: "", color: "#ffffff" },
    createdAt: now,
    updatedAt: now,
  };

  const result = await collection.insertOne(document);
  return { ...document, _id: result.insertedId };
}

async function allocateUniqueInboxId(): Promise<string> {
  let inboxId = generateInboxId();
  for (let attempt = 0; attempt < 6; attempt += 1) {
    if (!(await inboxIdExists(inboxId))) return inboxId;
    inboxId = generateInboxId();
  }
  return generateInboxId();
}

export type MerchantModerationResult =
  | { ok: true; merchant: AdminMerchantView; previousStatus: MerchantStatus }
  | { ok: false; code: "NOT_FOUND" | "INVALID_TRANSITION"; message: string };

/**
 * Approves a pending merchant request, generating its API key, webhook secret,
 * and inbound forwarding address ONLY at approval time.
 */
export async function approveMerchantAccount(
  merchantId: string,
  options: { adminDiscordId: string; note?: string },
): Promise<MerchantModerationResult> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(merchantId)) {
    return { ok: false, code: "NOT_FOUND", message: "Merchant not found." };
  }

  const current = await findMerchantById(merchantId);
  if (!current) {
    return { ok: false, code: "NOT_FOUND", message: "Merchant not found." };
  }

  const previousStatus = resolveMerchantStatus(current);
  if (previousStatus !== "pending") {
    return {
      ok: false,
      code: "INVALID_TRANSITION",
      message: `Only pending requests can be approved (currently ${previousStatus}).`,
    };
  }

  const mode = current.mode ?? "test";
  const apiKey = generateApiKey(mode);
  const webhookSecret = generateWebhookSecret();
  const inboxId = await allocateUniqueInboxId();
  const initialApiKeySealed = sealOneTimeApiKey(apiKey.key);
  const now = new Date().toISOString();

  const collection = await merchantsCollection();
  const updated = await collection.findOneAndUpdate(
    { _id: new ObjectId(merchantId), status: "pending" },
    {
      $set: {
        status: "approved",
        reviewedAt: now,
        reviewedBy: options.adminDiscordId,
        reviewNote: (options.note ?? "").trim(),
        inboxId,
        apiKeyPrefix: apiKey.prefix,
        apiKeyHash: apiKey.hash,
        webhookSecret,
        initialApiKeySealed,
        updatedAt: now,
      },
    },
    { returnDocument: "after", includeResultMetadata: false },
  );

  if (!updated) {
    return {
      ok: false,
      code: "INVALID_TRANSITION",
      message: "Request state changed concurrently. Reload and try again.",
    };
  }

  return { ok: true, merchant: toAdminMerchantView(updated), previousStatus };
}

export async function rejectMerchantAccount(
  merchantId: string,
  options: { adminDiscordId: string; note: string },
): Promise<MerchantModerationResult> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(merchantId)) {
    return { ok: false, code: "NOT_FOUND", message: "Merchant not found." };
  }

  const current = await findMerchantById(merchantId);
  if (!current) {
    return { ok: false, code: "NOT_FOUND", message: "Merchant not found." };
  }

  const previousStatus = resolveMerchantStatus(current);
  if (previousStatus !== "pending") {
    return {
      ok: false,
      code: "INVALID_TRANSITION",
      message: `Only pending requests can be rejected (currently ${previousStatus}).`,
    };
  }

  const now = new Date().toISOString();
  const collection = await merchantsCollection();
  const updated = await collection.findOneAndUpdate(
    { _id: new ObjectId(merchantId), status: "pending" },
    {
      $set: {
        status: "rejected",
        reviewedAt: now,
        reviewedBy: options.adminDiscordId,
        reviewNote: options.note.trim(),
        updatedAt: now,
      },
    },
    { returnDocument: "after", includeResultMetadata: false },
  );

  if (!updated) {
    return {
      ok: false,
      code: "INVALID_TRANSITION",
      message: "Request state changed concurrently. Reload and try again.",
    };
  }

  return { ok: true, merchant: toAdminMerchantView(updated), previousStatus };
}

export async function suspendMerchantAccount(
  merchantId: string,
  options: { adminDiscordId: string; note: string },
): Promise<MerchantModerationResult> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(merchantId)) {
    return { ok: false, code: "NOT_FOUND", message: "Merchant not found." };
  }

  const current = await findMerchantById(merchantId);
  if (!current) {
    return { ok: false, code: "NOT_FOUND", message: "Merchant not found." };
  }

  const previousStatus = resolveMerchantStatus(current);
  if (previousStatus !== "approved") {
    return {
      ok: false,
      code: "INVALID_TRANSITION",
      message: `Only approved merchants can be suspended (currently ${previousStatus}).`,
    };
  }

  const now = new Date().toISOString();
  const collection = await merchantsCollection();
  const updated = await collection.findOneAndUpdate(
    { _id: new ObjectId(merchantId), status: "approved" },
    {
      $set: {
        status: "suspended",
        reviewedAt: now,
        reviewedBy: options.adminDiscordId,
        reviewNote: options.note.trim(),
        updatedAt: now,
      },
    },
    { returnDocument: "after", includeResultMetadata: false },
  );

  if (!updated) {
    return {
      ok: false,
      code: "INVALID_TRANSITION",
      message: "Account state changed concurrently. Reload and try again.",
    };
  }

  return { ok: true, merchant: toAdminMerchantView(updated), previousStatus };
}

export async function reactivateMerchantAccount(
  merchantId: string,
  options: { adminDiscordId: string; note?: string },
): Promise<MerchantModerationResult> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(merchantId)) {
    return { ok: false, code: "NOT_FOUND", message: "Merchant not found." };
  }

  const current = await findMerchantById(merchantId);
  if (!current) {
    return { ok: false, code: "NOT_FOUND", message: "Merchant not found." };
  }

  const previousStatus = resolveMerchantStatus(current);
  if (previousStatus !== "suspended" && previousStatus !== "rejected") {
    return {
      ok: false,
      code: "INVALID_TRANSITION",
      message: `Only suspended or rejected merchants can be reactivated (currently ${previousStatus}).`,
    };
  }

  const now = new Date().toISOString();
  const patch: Record<string, unknown> = {
    status: "approved",
    reviewedAt: now,
    reviewedBy: options.adminDiscordId,
    reviewNote: (options.note ?? "").trim(),
    updatedAt: now,
  };

  // Provision credentials if reactivating a previously rejected request that had none yet.
  if (!current.apiKeyHash || !current.inboxId || !current.webhookSecret) {
    const apiKey = generateApiKey(current.mode ?? "test");
    patch.apiKeyPrefix = apiKey.prefix;
    patch.apiKeyHash = apiKey.hash;
    patch.webhookSecret = current.webhookSecret || generateWebhookSecret();
    patch.inboxId = current.inboxId || (await allocateUniqueInboxId());
    patch.initialApiKeySealed = sealOneTimeApiKey(apiKey.key);
  }

  const collection = await merchantsCollection();
  const updated = await collection.findOneAndUpdate(
    { _id: new ObjectId(merchantId), status: previousStatus },
    { $set: patch },
    { returnDocument: "after", includeResultMetadata: false },
  );

  if (!updated) {
    return {
      ok: false,
      code: "INVALID_TRANSITION",
      message: "Account state changed concurrently. Reload and try again.",
    };
  }

  return { ok: true, merchant: toAdminMerchantView(updated), previousStatus };
}

/** Atomically consumes and reveals the one-time initial API key issued upon approval. */
export async function claimInitialApiKey(
  merchantId: string,
): Promise<{ apiKey: string; apiKeyPrefix: string } | null> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(merchantId)) return null;

  const collection = await merchantsCollection();
  const before = await collection.findOneAndUpdate(
    {
      _id: new ObjectId(merchantId),
      status: "approved",
      initialApiKeySealed: { $type: "string" },
    },
    { $set: { initialApiKeySealed: null, updatedAt: new Date().toISOString() } },
    { returnDocument: "before", includeResultMetadata: false },
  );

  if (!before?.initialApiKeySealed) return null;
  const apiKey = unsealOneTimeApiKey(before.initialApiKeySealed);
  if (!apiKey) return null;
  return { apiKey, apiKeyPrefix: before.apiKeyPrefix };
}

export async function countPendingMerchants(): Promise<number> {
  const collection = await merchantsCollection();
  return collection.countDocuments({ status: "pending" });
}

export interface MerchantStatusCounts {
  all: number;
  pending: number;
  approved: number;
  rejected: number;
  suspended: number;
}

export interface AdminMerchantsQueryResult {
  items: AdminMerchantView[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  counts: MerchantStatusCounts;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function queryAdminMerchants(options: {
  status?: "all" | MerchantStatus;
  search?: string;
  page?: number;
  pageSize?: number;
}): Promise<AdminMerchantsQueryResult> {
  const collection = await merchantsCollection();

  const pageSize = Math.min(Math.max(options.pageSize ?? 20, 1), 50);
  const requestedPage = Math.max(options.page ?? 1, 1);

  const filter: Filter<MerchantDocument> = {};
  if (options.status && options.status !== "all") {
    filter.status = options.status;
  }

  const trimmedSearch = (options.search ?? "").trim();
  if (trimmedSearch) {
    const regex = new RegExp(escapeRegex(trimmedSearch.slice(0, 80)), "i");
    filter.$or = [
      { email: regex },
      { discordUsername: regex },
      { discordId: regex },
      { upiId: regex },
      { businessName: regex },
    ];
  }

  const [total, rawCounts] = await Promise.all([
    collection.countDocuments(filter),
    collection
      .aggregate<{ _id: string | null; count: number }>([
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ])
      .toArray(),
  ]);

  const counts: MerchantStatusCounts = {
    all: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
    suspended: 0,
  };

  for (const bucket of rawCounts) {
    counts.all += bucket.count;
    if (bucket._id === "pending") counts.pending += bucket.count;
    else if (bucket._id === "approved") counts.approved += bucket.count;
    else if (bucket._id === "rejected") counts.rejected += bucket.count;
    else if (bucket._id === "suspended") counts.suspended += bucket.count;
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);

  const documents = await collection
    .find(filter)
    .sort({ requestedAt: -1, createdAt: -1 })
    .skip((page - 1) * pageSize)
    .limit(pageSize)
    .toArray();

  return {
    items: documents.map(toAdminMerchantView),
    total,
    page,
    pageSize,
    totalPages,
    counts,
  };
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
