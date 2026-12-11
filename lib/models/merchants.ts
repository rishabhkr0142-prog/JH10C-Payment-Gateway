import "server-only";

import type { Collection, Filter, WithId } from "mongodb";
import { buildGoogleSyntheticEmail, isSyntheticOAuthEmail } from "@/lib/auth/google";
import { COLLECTIONS, getDb } from "@/lib/db";
import {
  generateApiKey,
  generateInboxId,
  generateWebhookSecret,
  sealOneTimeApiKey,
  unsealOneTimeApiKey,
} from "@/lib/auth/gateway-crypto";
import { auditLogsCollection, writeAudit } from "@/lib/models/audit";
import {
  AUDIT_RETENTION_SECONDS,
  maskIp,
  sanitizeActorId,
  sanitizeAuditMeta,
} from "@/lib/audit/log-core";
import { toSafeAdminMerchantView, isSuperAdminId } from "@/lib/auth/role-core";
import {
  BannedIdentityError,
  buildBanHashList,
  findActiveBan,
  insertBanEntries,
  listActiveBans,
  removeBanEntryById,
  removeBansForMerchant,
} from "@/lib/models/bans";
import { normalizeStoredOrigins } from "@/lib/checkout/allowed-origins";
import {
  BRANDING_COOLDOWN_MS,
  computeBrandingCooldown,
  resolveMerchantCheckoutBranding,
} from "@/lib/checkout/branding";
import { sanitizeCheckoutStoreName } from "@/lib/checkout/display";
import { normalizeAutoDeleteConfig } from "@/lib/orders/cleanup-core";
import { recordUpiChange, upiChangesCollection } from "@/lib/models/upi-changes";
import { expirePendingOrdersForMerchant, ordersCollection } from "@/lib/models/orders";
import { paymentsCollection } from "@/lib/models/payments";
import {
  createOrderKeyMerchant,
  inboundIngestionKeyMerchant,
  passwordChangeKeyMerchant,
  reviewKeyMerchant,
  rotateForwardingKeyMerchant,
  signupKeyDiscord,
  signupKeyEmail,
  upiChangeKeyMerchant,
} from "@/lib/rate-limit-policy";
import type {
  AdminBanView,
  AdminMerchantView,
  ForwardingConfirmation,
  MerchantCheckoutBranding,
  MerchantDocument,
  MerchantInboundStats,
  MerchantStatus,
  MerchantView,
  RetiredInboxDocument,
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

const CONFIRMATION_TTL_MS = 24 * 60 * 60 * 1000;

export function activeForwardingConfirmation(
  confirmation: ForwardingConfirmation | null | undefined,
  nowMs = Date.now(),
): ForwardingConfirmation | null {
  if (!confirmation?.code || !confirmation?.receivedAt) return null;
  const receivedMs = new Date(confirmation.receivedAt).getTime();
  if (!Number.isFinite(receivedMs) || nowMs - receivedMs > CONFIRMATION_TTL_MS) {
    return null;
  }
  return confirmation;
}

export function normalizeInboundStats(
  stats: MerchantInboundStats | undefined,
): MerchantInboundStats {
  return {
    lastReceivedAt: stats?.lastReceivedAt ?? null,
    accepted: stats?.accepted ?? 0,
    ignored: stats?.ignored ?? 0,
    rejected: stats?.rejected ?? 0,
    duplicates: stats?.duplicates ?? 0,
    rateLimited: stats?.rateLimited ?? 0,
  };
}

export function resolveMerchantStatus(document: Pick<MerchantDocument, "status">): MerchantStatus {
  return document.status ?? "pending";
}

export function isSessionVersionValid(
  document: Pick<MerchantDocument, "status" | "sessionVersion">,
  sessionVersionFromCookie: number | undefined,
): boolean {
  const status = resolveMerchantStatus(document);
  if (status === "deleted" || status === "banned") return false;
  return (sessionVersionFromCookie ?? 1) === (document.sessionVersion ?? 1);
}

export function hasUsablePasswordLogin(
  document: Pick<MerchantDocument, "email" | "passwordHash">,
): boolean {
  return (
    !isSyntheticOAuthEmail(document.email) &&
    typeof document.passwordHash === "string" &&
    document.passwordHash.startsWith("$2")
  );
}

/** Strips secrets. The ONLY function allowed to produce a `MerchantView`. */
export function toMerchantView(document: WithId<MerchantDocument>): MerchantView {
  return {
    id: document._id.toString(),
    email: document.email,
    upiId: document.upiId,
    discordId: document.discordId ?? null,
    discordUsername: document.discordUsername ?? "",
    discordLinked: Boolean(document.discordId),
    googleLinked: Boolean(document.googleSub),
    googleEmail: document.googleEmail ?? null,
    googleLinkedAt: document.googleLinkedAt ?? null,
    hasPasswordLogin: hasUsablePasswordLogin(document),
    businessName: document.businessName ?? document.branding?.name ?? "",
    status: resolveMerchantStatus(document),
    requestedAt: document.requestedAt ?? document.createdAt,
    reviewedAt: document.reviewedAt ?? null,
    reviewNote: document.reviewNote ?? "",
    passwordChangedAt: document.passwordChangedAt ?? null,
    pendingUpiChange: document.pendingUpiChange ?? null,
    deletedAt: document.deletedAt ?? null,
    deleteNote: document.deleteNote ?? "",
    inboxId: document.inboxId ?? null,
    forwardingAddress: forwardingAddress(document.inboxId),
    apiKeyPrefix: document.apiKeyPrefix ?? "",
    webhookUrl: document.webhookUrl ?? "",
    forwardingVerified: Boolean(document.forwardingVerified),
    forwardingConfirmUrl: document.forwardingConfirmUrl ?? "",
    forwardingConfirmation: activeForwardingConfirmation(document.forwardingConfirmation),
    inboundStats: normalizeInboundStats(document.inboundStats),
    totpEnabled: isTotpEnabled(document),
    totpEnabledAt: document.totp?.enabledAt ? new Date(document.totp.enabledAt).toISOString() : null,
    backupCodesRemaining: Array.isArray(document.backupCodes) ? document.backupCodes.length : 0,
    allowedOrigins: normalizeStoredOrigins(document.allowedOrigins),
    autoDeleteExpired: normalizeAutoDeleteConfig(document.autoDeleteExpired),
    mode: document.mode,
    branding: {
      name: sanitizeCheckoutStoreName([document.branding?.name, document.businessName], "Store"),
      logoUrl: document.branding?.logoUrl || "",
      color: document.branding?.color || "#ffffff",
    },
    checkoutBranding: (() => {
      const resolved = resolveMerchantCheckoutBranding(document);
      return {
        storeName: resolved.storeName,
        logoUrl: resolved.logoUrl,
        brandColor: resolved.brandColor,
        mode: resolved.mode,
        supportLine: resolved.supportLine,
        updatedAt: resolved.updatedAt,
      };
    })(),
    lastBrandingChangeAt: document.lastBrandingChangeAt
      ? new Date(document.lastBrandingChangeAt).toISOString()
      : null,
    createdAt: document.createdAt,
  };
}

/** Admin UI view — omits passwordHash, apiKeyHash, apiKeyPrefix, webhookSecret, inboxId, and TOTP secrets. */
export function toAdminMerchantView(document: WithId<MerchantDocument>): AdminMerchantView {
  return toSafeAdminMerchantView(document);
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

export async function findMerchantByGoogleSub(
  googleSub: string,
): Promise<MerchantDocumentWithId | null> {
  if (!googleSub) return null;
  const collection = await merchantsCollection();
  const document = await collection.findOne({ googleSub: googleSub.trim() });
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
    sessionVersion: 1,
    passwordChangedAt: null,
    pendingUpiChange: null,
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
    allowedOrigins: [],
    autoDeleteExpired: normalizeAutoDeleteConfig(undefined),
    mode: "test",
    branding: { name: fallbackName, logoUrl: "", color: "#ffffff" },
    createdAt: now,
    updatedAt: now,
  };

  const result = await collection.insertOne(document);
  return { ...document, _id: result.insertedId };
}

/**
 * Inserts a brand-new isolated merchant request created via Google OIDC sign-in.
 * Looks up and identifies only by `googleSub`, uses a synthetic internal email so
 * existing Discord/password accounts sharing the same email never merge or collide,
 * and starts in `"pending"` status with no API key or forwarding credentials.
 */
export async function insertGooglePendingMerchant(input: {
  googleSub: string;
  googleEmail: string;
  displayName: string;
}): Promise<MerchantDocumentWithId> {
  const banned = await findActiveBan({
    googleSub: input.googleSub,
    email: input.googleEmail,
  });
  if (banned) {
    throw new BannedIdentityError(banned.reason);
  }

  const collection = await merchantsCollection();
  const now = new Date().toISOString();
  const safeName =
    input.displayName.trim().slice(0, 60) ||
    input.googleEmail.split("@")[0].slice(0, 40) ||
    "Store";

  const document: MerchantDocument = {
    email: buildGoogleSyntheticEmail(input.googleSub),
    passwordHash: "",
    upiId: "",
    sessionVersion: 1,
    passwordChangedAt: null,
    pendingUpiChange: null,
    discordId: null,
    discordUsername: "",
    googleSub: input.googleSub,
    googleEmail: input.googleEmail,
    googleLinkedAt: now,
    businessName: safeName,
    requestReason: "Created via Continue with Google.",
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
    allowedOrigins: [],
    autoDeleteExpired: normalizeAutoDeleteConfig(undefined),
    mode: "test",
    branding: { name: safeName, logoUrl: "", color: "#ffffff" },
    createdAt: now,
    updatedAt: now,
  };

  try {
    const result = await collection.insertOne(document);
    return { ...document, _id: result.insertedId };
  } catch (error) {
    // Recover gracefully if two parallel Google callbacks raced for the same sub.
    if ((error as { code?: number })?.code === 11000) {
      const existing = await findMerchantByGoogleSub(input.googleSub);
      if (existing) return existing;
    }
    throw error;
  }
}

export async function linkGoogleIdentityToMerchant(
  merchantId: string,
  input: { googleSub: string; googleEmail: string },
): Promise<
  | { ok: true; merchant: MerchantDocumentWithId }
  | { ok: false; code: "NOT_FOUND" | "CONFLICT" | "INVALID_STATUS"; message: string }
> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(merchantId)) {
    return { ok: false, code: "NOT_FOUND", message: "Merchant not found." };
  }

  const existingOwner = await findMerchantByGoogleSub(input.googleSub);
  if (existingOwner && merchantIdString(existingOwner) !== merchantId) {
    return {
      ok: false,
      code: "CONFLICT",
      message: "This Google account could not be linked to your profile.",
    };
  }

  const now = new Date().toISOString();
  const collection = await merchantsCollection();
  try {
    const updated = await collection.findOneAndUpdate(
      { _id: new ObjectId(merchantId), status: "approved" },
      {
        $set: {
          googleSub: input.googleSub,
          googleEmail: input.googleEmail,
          googleLinkedAt: now,
          updatedAt: now,
        },
      },
      { returnDocument: "after", includeResultMetadata: false },
    );

    if (!updated) {
      return {
        ok: false,
        code: "INVALID_STATUS",
        message: "Only active approved accounts can connect Google.",
      };
    }

    return { ok: true, merchant: updated as MerchantDocumentWithId };
  } catch (error) {
    if ((error as { code?: number })?.code === 11000) {
      return {
        ok: false,
        code: "CONFLICT",
        message: "This Google account could not be linked to your profile.",
      };
    }
    throw error;
  }
}

export async function unlinkGoogleIdentityFromMerchant(
  merchantId: string,
): Promise<
  | { ok: true }
  | { ok: false; code: "NOT_FOUND" | "NO_OTHER_LOGIN" | "NOT_LINKED"; message: string }
> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(merchantId)) {
    return { ok: false, code: "NOT_FOUND", message: "Merchant not found." };
  }

  const current = await findMerchantById(merchantId);
  if (!current || resolveMerchantStatus(current) === "deleted") {
    return { ok: false, code: "NOT_FOUND", message: "Merchant not found." };
  }
  if (!current.googleSub) {
    return { ok: false, code: "NOT_LINKED", message: "No Google account is linked." };
  }

  const hasAlternative = Boolean(current.discordId) || hasUsablePasswordLogin(current);
  if (!hasAlternative) {
    return {
      ok: false,
      code: "NO_OTHER_LOGIN",
      message:
        "You cannot disconnect Google because it is the only login method on this account.",
    };
  }

  const collection = await merchantsCollection();
  await collection.updateOne(
    { _id: new ObjectId(merchantId) },
    {
      $unset: { googleSub: "", googleEmail: "", googleLinkedAt: "" },
      $set: { updatedAt: new Date().toISOString() },
    },
  );

  return { ok: true };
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

  if (updated) {
    return { ok: true, merchant: toAdminMerchantView(updated), previousStatus: "pending" };
  }

  const current = await findMerchantById(merchantId);
  if (!current) {
    return { ok: false, code: "NOT_FOUND", message: "Merchant not found." };
  }
  const previousStatus = resolveMerchantStatus(current);
  return {
    ok: false,
    code: "INVALID_TRANSITION",
    message: `Only pending requests can be rejected (currently ${previousStatus}).`,
  };
}

export async function suspendMerchantAccount(
  merchantId: string,
  options: { adminDiscordId: string; note: string },
): Promise<MerchantModerationResult> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(merchantId)) {
    return { ok: false, code: "NOT_FOUND", message: "Merchant not found." };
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

  if (updated) {
    return { ok: true, merchant: toAdminMerchantView(updated), previousStatus: "approved" };
  }

  const current = await findMerchantById(merchantId);
  if (!current) {
    return { ok: false, code: "NOT_FOUND", message: "Merchant not found." };
  }
  const previousStatus = resolveMerchantStatus(current);
  return {
    ok: false,
    code: "INVALID_TRANSITION",
    message: `Only approved merchants can be suspended (currently ${previousStatus}).`,
  };
}

export async function reactivateMerchantAccount(
  merchantId: string,
  options: { adminDiscordId: string; note?: string },
): Promise<MerchantModerationResult> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(merchantId)) {
    return { ok: false, code: "NOT_FOUND", message: "Merchant not found." };
  }

  const now = new Date().toISOString();
  const reviewNote = (options.note ?? "").trim();
  const collection = await merchantsCollection();

  // Fast single-query atomic transition when credentials already exist (all suspended accounts).
  const before = await collection.findOneAndUpdate(
    {
      _id: new ObjectId(merchantId),
      status: { $in: ["suspended", "rejected"] },
      apiKeyHash: { $type: "string" },
      inboxId: { $type: "string" },
      webhookSecret: { $type: "string" },
    },
    {
      $set: {
        status: "approved",
        reviewedAt: now,
        reviewedBy: options.adminDiscordId,
        reviewNote,
        updatedAt: now,
      },
    },
    { returnDocument: "before", includeResultMetadata: false },
  );

  if (before) {
    const previousStatus = resolveMerchantStatus(before);
    const updatedDoc = {
      ...before,
      status: "approved" as const,
      reviewedAt: now,
      reviewedBy: options.adminDiscordId,
      reviewNote,
      updatedAt: now,
    };
    return { ok: true, merchant: toAdminMerchantView(updatedDoc), previousStatus };
  }

  // Fallback path: rejected merchant needing first-time credential provisioning, or invalid state.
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

  const patch: Record<string, unknown> = {
    status: "approved",
    reviewedAt: now,
    reviewedBy: options.adminDiscordId,
    reviewNote,
    updatedAt: now,
  };

  if (!current.apiKeyHash || !current.inboxId || !current.webhookSecret) {
    const apiKey = generateApiKey(current.mode ?? "test");
    patch.apiKeyPrefix = apiKey.prefix;
    patch.apiKeyHash = apiKey.hash;
    patch.webhookSecret = current.webhookSecret || generateWebhookSecret();
    patch.inboxId = current.inboxId || (await allocateUniqueInboxId());
    patch.initialApiKeySealed = sealOneTimeApiKey(apiKey.key);
  }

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
  banned: number;
  deleted: number;
}

export interface AdminMerchantsQueryResult {
  items: AdminMerchantView[];
  orphanBans: AdminBanView[];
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
  } else {
    // Active view excludes deleted and banned records; dedicated Banned tab shows banned ones.
    filter.status = { $nin: ["deleted", "banned"] };
  }

  const trimmedSearch = (options.search ?? "").trim();
  if (trimmedSearch) {
    const regex = new RegExp(escapeRegex(trimmedSearch.slice(0, 80)), "i");
    filter.$or = [
      { email: regex },
      { googleEmail: regex },
      { discordUsername: regex },
      { discordId: regex },
      { upiId: regex },
      { businessName: regex },
    ];
  }

  const [total, rawCounts, pageOneDocs, activeBansList] = await Promise.all([
    collection.countDocuments(filter),
    collection
      .aggregate<{ _id: string | null; count: number }>([
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ])
      .toArray(),
    requestedPage === 1
      ? collection
          .find(filter)
          .sort({ requestedAt: -1, createdAt: -1 })
          .limit(pageSize)
          .toArray()
      : Promise.resolve(null),
    options.status === "banned" || !options.status || options.status === "all"
      ? listActiveBans(100)
      : Promise.resolve([] as AdminBanView[]),
  ]);

  const counts: MerchantStatusCounts = {
    all: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
    suspended: 0,
    banned: 0,
    deleted: 0,
  };

  for (const bucket of rawCounts) {
    if (bucket._id === "deleted") {
      counts.deleted += bucket.count;
      continue;
    }
    if (bucket._id === "banned") {
      counts.banned += bucket.count;
      continue;
    }
    counts.all += bucket.count;
    if (bucket._id === "pending") counts.pending += bucket.count;
    else if (bucket._id === "approved") counts.approved += bucket.count;
    else if (bucket._id === "rejected") counts.rejected += bucket.count;
    else if (bucket._id === "suspended") counts.suspended += bucket.count;
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);

  const documents =
    pageOneDocs !== null
      ? pageOneDocs
      : await collection
          .find(filter)
          .sort({ requestedAt: -1, createdAt: -1 })
          .skip((page - 1) * pageSize)
          .limit(pageSize)
          .toArray();

  // Orphan bans belong to deleted merchants whose identities stay blocked.
  const existingMerchantIds = new Set(documents.map((d) => d._id.toString()));
  let orphanBans: AdminBanView[] = [];
  if (activeBansList.length > 0) {
    const candidateIds = activeBansList
      .map((b) => b.merchantId)
      .filter((id): id is string => Boolean(id && !existingMerchantIds.has(id)));
    let presentIdSet = new Set<string>();
    if (candidateIds.length > 0) {
      const { ObjectId } = await import("mongodb");
      const validIds = candidateIds.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
      if (validIds.length > 0) {
        const present = await collection.find({ _id: { $in: validIds } }, { projection: { _id: 1 } }).toArray();
        presentIdSet = new Set(present.map((p) => p._id.toString()));
      }
    }
    const rawOrphans = activeBansList.filter(
      (b) => !b.merchantId || !presentIdSet.has(b.merchantId),
    );
    // Deduplicate orphan bans targeting the same deleted merchantId or stand-alone entry.
    const seenOrphanKey = new Set<string>();
    const filteredOrphans: AdminBanView[] = [];
    for (const ban of rawOrphans) {
      const key = ban.merchantId ? `m:${ban.merchantId}` : `b:${ban.id}`;
      if (seenOrphanKey.has(key)) continue;
      seenOrphanKey.add(key);
      filteredOrphans.push(ban);
    }
    counts.banned += filteredOrphans.length;
    orphanBans = options.status === "banned" ? filteredOrphans : [];
  }

  return {
    items: documents.map(toAdminMerchantView),
    orphanBans,
    total,
    page,
    pageSize,
    totalPages,
    counts,
  };
}

/**
 * Lazily activates a scheduled UPI change once its cooling period expires.
 * Uses an atomic guard so concurrent reads never double-write `upiChanges`.
 */
export async function syncMerchantPendingUpi(
  merchant: MerchantDocumentWithId,
): Promise<MerchantDocumentWithId> {
  if (resolveMerchantStatus(merchant) !== "approved" || !merchant.pendingUpiChange) {
    return merchant;
  }

  const effectiveMs = new Date(merchant.pendingUpiChange.effectiveAt).getTime();
  if (!Number.isFinite(effectiveMs) || effectiveMs > Date.now()) {
    return merchant;
  }

  const now = new Date().toISOString();
  const pending = merchant.pendingUpiChange;
  const collection = await merchantsCollection();
  const before = await collection.findOneAndUpdate(
    {
      _id: merchant._id,
      status: "approved",
      "pendingUpiChange.effectiveAt": pending.effectiveAt,
      "pendingUpiChange.newUpi": pending.newUpi,
    },
    {
      $set: {
        upiId: pending.newUpi,
        pendingUpiChange: null,
        updatedAt: now,
      },
    },
    { returnDocument: "before", includeResultMetadata: false },
  );

  if (!before) {
    return (await findMerchantById(merchant._id.toString())) ?? merchant;
  }

  const merchantId = merchant._id.toString();
  await recordUpiChange({
    merchantId,
    oldUpi: before.upiId,
    newUpi: pending.newUpi,
    changedAt: now,
    ip: pending.requestedIp || "scheduled",
    reason: "scheduled_activated",
  });

  await writeAudit({
    actor: before.discordId ?? before.email,
    action: "merchant.upi.activated",
    merchantId,
    details: { oldUpi: before.upiId, newUpi: pending.newUpi, scheduledAt: pending.effectiveAt },
    ip: pending.requestedIp || "scheduled",
  });

  return { ...before, upiId: pending.newUpi, pendingUpiChange: null, updatedAt: now };
}

/** Updates merchant password hash and bumps `sessionVersion` to revoke older cookies. */
export async function updateMerchantPasswordHash(
  merchantId: string,
  newPasswordHash: string,
): Promise<{ sessionVersion: number }> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(merchantId)) throw new Error("Invalid merchant id.");

  const now = new Date().toISOString();
  const collection = await merchantsCollection();
  const updated = await collection.findOneAndUpdate(
    { _id: new ObjectId(merchantId), status: "approved" },
    {
      $set: {
        passwordHash: newPasswordHash,
        passwordChangedAt: now,
        updatedAt: now,
      },
      $inc: { sessionVersion: 1 },
    },
    { returnDocument: "after", includeResultMetadata: false },
  );

  if (!updated) throw new Error("Approved merchant not found.");
  return { sessionVersion: updated.sessionVersion ?? 1 };
}

export async function requestMerchantUpiChange(options: {
  merchant: MerchantDocumentWithId;
  newUpi: string;
  ip: string;
  cooldownHours: number;
}): Promise<{
  appliedImmediately: boolean;
  upiId: string;
  pendingUpiChange: MerchantDocument["pendingUpiChange"];
}> {
  const nowDate = new Date();
  const now = nowDate.toISOString();
  const collection = await merchantsCollection();
  const merchantId = options.merchant._id.toString();

  if (options.cooldownHours <= 0) {
    await collection.updateOne(
      { _id: options.merchant._id, status: "approved" },
      { $set: { upiId: options.newUpi, pendingUpiChange: null, updatedAt: now } },
    );

    await recordUpiChange({
      merchantId,
      oldUpi: options.merchant.upiId,
      newUpi: options.newUpi,
      changedAt: now,
      ip: options.ip,
      reason: "instant",
    });

    return { appliedImmediately: true, upiId: options.newUpi, pendingUpiChange: null };
  }

  const effectiveAt = new Date(
    nowDate.getTime() + options.cooldownHours * 60 * 60 * 1000,
  ).toISOString();

  const pending = {
    newUpi: options.newUpi,
    requestedAt: now,
    effectiveAt,
    requestedIp: options.ip,
  };

  await collection.updateOne(
    { _id: options.merchant._id, status: "approved" },
    { $set: { pendingUpiChange: pending, updatedAt: now } },
  );

  return {
    appliedImmediately: false,
    upiId: options.merchant.upiId,
    pendingUpiChange: pending,
  };
}

export async function approvePendingUpiChange(
  merchantId: string,
  options: { adminDiscordId: string; note?: string; ip?: string },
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
  if (previousStatus !== "approved" || !current.pendingUpiChange) {
    return {
      ok: false,
      code: "INVALID_TRANSITION",
      message: "No pending UPI change exists for this merchant.",
    };
  }

  const now = new Date().toISOString();
  const pending = current.pendingUpiChange;
  const collection = await merchantsCollection();
  const updated = await collection.findOneAndUpdate(
    { _id: current._id, status: "approved", "pendingUpiChange.newUpi": pending.newUpi },
    {
      $set: {
        upiId: pending.newUpi,
        pendingUpiChange: null,
        reviewedAt: now,
        reviewedBy: options.adminDiscordId,
        reviewNote: (options.note ?? "").trim() || current.reviewNote,
        updatedAt: now,
      },
    },
    { returnDocument: "after", includeResultMetadata: false },
  );

  if (!updated) {
    return {
      ok: false,
      code: "INVALID_TRANSITION",
      message: "Pending UPI change was already updated.",
    };
  }

  await recordUpiChange({
    merchantId,
    oldUpi: current.upiId,
    newUpi: pending.newUpi,
    changedAt: now,
    ip: options.ip || pending.requestedIp || "admin",
    reason: "admin_approved",
  });

  return { ok: true, merchant: toAdminMerchantView(updated), previousStatus };
}

export async function cancelPendingUpiChange(
  merchantId: string,
  options: { note?: string } = {},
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
  if (!current.pendingUpiChange) {
    return {
      ok: false,
      code: "INVALID_TRANSITION",
      message: "No pending UPI change to cancel.",
    };
  }

  const now = new Date().toISOString();
  const collection = await merchantsCollection();
  const updated = await collection.findOneAndUpdate(
    { _id: current._id },
    {
      $set: {
        pendingUpiChange: null,
        reviewNote: (options.note ?? "").trim() || current.reviewNote,
        updatedAt: now,
      },
    },
    { returnDocument: "after", includeResultMetadata: false },
  );

  if (!updated) {
    return { ok: false, code: "NOT_FOUND", message: "Merchant not found." };
  }

  return { ok: true, merchant: toAdminMerchantView(updated), previousStatus };
}

/**
 * Soft-deletes a merchant account while keeping orders, payments, and audit logs
 * intact. Revokes API keys, webhook secrets, active sessions, and pending order locks.
 */
export type DeleteStepId = "permission" | "revoke" | "audit" | "records" | "cleanup" | "merchant" | "done";

export interface DeleteRemovedCounts {
  orders: number;
  payments: number;
  reviews: number;
  rateLimits: number;
  upiChanges: number;
  forwardingVerifications: number;
}

export type DeleteMerchantCompleteResult =
  | {
      ok: true;
      removedCounts: DeleteRemovedCounts;
    }
  | {
      ok: false;
      code: "NOT_FOUND" | "FORBIDDEN_SUPER_ADMIN" | "AUDIT_FAILED" | "DELETE_FAILED";
      failedStep: DeleteStepId;
      message: string;
    };

/**
 * Full-clear merchant deletion:
 * 1. Guards against deleting a `super_admin` Discord identity.
 * 2. Immediately revokes API key hash, webhook secret, sealed key, and bumps `sessionVersion`.
 * 3. Retires any assigned `inboxId` in `retiredInboxes` so the address stops receiving mail and cannot be reassigned.
 * 4. Writes ONE `merchant.deleted` audit event BEFORE removing records (`auditLogs` is never deleted).
 * 5. Permanently deletes ALL orders (including paid), payments (matched & unmatched), reviews,
 *    UPI change requests, forwarding verification tokens, and rate-limit keys, plus the merchant doc.
 * 6. Preserves any existing `bans` entries so banned identities remain blocked from re-signup.
 */
export async function deleteMerchantCompletely(
  merchantId: string,
  options: {
    adminDiscordId: string;
    adminUsername?: string;
    note: string;
    ip: string;
  },
): Promise<DeleteMerchantCompleteResult> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(merchantId)) {
    return {
      ok: false,
      code: "NOT_FOUND",
      failedStep: "permission",
      message: "Merchant not found.",
    };
  }

  const current = await findMerchantById(merchantId);
  if (!current) {
    return {
      ok: false,
      code: "NOT_FOUND",
      failedStep: "permission",
      message: "Merchant not found.",
    };
  }

  if (isSuperAdminId(current.discordId)) {
    return {
      ok: false,
      code: "FORBIDDEN_SUPER_ADMIN",
      failedStep: "permission",
      message: "Super admin identities cannot be deleted.",
    };
  }

  const db = await getDb();
  const now = new Date().toISOString();
  const [merchants, orders, payments, auditLogs, upiChanges] = await Promise.all([
    merchantsCollection(),
    ordersCollection(),
    paymentsCollection(),
    auditLogsCollection(),
    upiChangesCollection(),
  ]);
  const reviews = db.collection(COLLECTIONS.reviews);
  const rateLimits = db.collection(COLLECTIONS.rateLimits);
  const forwardingVerifications = db.collection(COLLECTIONS.forwardingVerifications);
  const retiredInboxes = db.collection<RetiredInboxDocument>(COLLECTIONS.retiredInboxes);

  // Step 1: Revoke credentials + sessions immediately so partial failures never leave the merchant usable.
  try {
    await merchants.updateOne(
      { _id: current._id },
      {
        $set: {
          status: "deleted",
          deletedAt: now,
          deletedBy: options.adminDiscordId,
          apiKeyHash: null,
          apiKeyPrefix: "",
          webhookSecret: "",
          initialApiKeySealed: null,
          pendingUpiChange: null,
          updatedAt: now,
        },
        $inc: { sessionVersion: 1 },
      },
    );
    await expirePendingOrdersForMerchant(merchantId);
    if (current.inboxId) {
      await retiredInboxes.updateOne(
        { inboxId: current.inboxId },
        { $setOnInsert: { inboxId: current.inboxId, retiredAt: now } },
        { upsert: true },
      );
    }
  } catch (error) {
    console.error("[deleteMerchantCompletely] Failed revoking credentials:", error);
    return {
      ok: false,
      code: "DELETE_FAILED",
      failedStep: "revoke",
      message: "Could not revoke merchant credentials.",
    };
  }

  const summary = await getMerchantPurgeSummaryCounts(merchantId);
  const totalOrdersCount = summary.paidOrders + summary.nonPaidOrders;
  const totalPaymentsCount = summary.claimedPayments + summary.unmatchedPayments;

  // Step 2: Write ONE `merchant.deleted` audit event BEFORE deleting data; auditLogs itself is never removed.
  try {
    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    const safeMeta = sanitizeAuditMeta({
      orders: totalOrdersCount,
      payments: totalPaymentsCount,
      reviews: summary.reviewsCount,
    });
    await auditLogs.insertOne({
      actor: options.adminDiscordId,
      actorId: options.adminDiscordId,
      actorRole: "super_admin",
      role: "super_admin",
      action: "merchant.deleted",
      targetType: "merchant",
      targetId: merchantId,
      merchantId,
      outcome: "success",
      meta: safeMeta,
      details: {
        ...safeMeta,
        note: sanitizeActorId(options.note),
      },
      ip: maskIp(options.ip),
      ipMasked: maskIp(options.ip),
      time: nowIso,
      createdAt: nowIso,
      expiresAt: new Date(nowDate.getTime() + AUDIT_RETENTION_SECONDS * 1000),
    });
  } catch (error) {
    console.error("[deleteMerchantCompletely] Failed writing audit log:", error);
    return {
      ok: false,
      code: "AUDIT_FAILED",
      failedStep: "audit",
      message: "Could not write audit log before clearing merchant data.",
    };
  }

  // Step 3: Remove ALL orders (including paid), ALL payments, UPI changes, and forwarding verifications.
  let deletedOrdersCount = 0;
  let deletedPaymentsCount = 0;
  let deletedUpiChangesCount = 0;
  let deletedForwardingCount = 0;
  try {
    const [ordersRes, paymentsRes, upiRes, fvRes] = await Promise.all([
      orders.deleteMany({ merchantId }),
      payments.deleteMany({ merchantId }),
      upiChanges.deleteMany({ merchantId }),
      forwardingVerifications.deleteMany({ merchantId }),
    ]);
    deletedOrdersCount = ordersRes.deletedCount;
    deletedPaymentsCount = paymentsRes.deletedCount;
    deletedUpiChangesCount = upiRes.deletedCount;
    deletedForwardingCount = fvRes.deletedCount;
  } catch (error) {
    console.error("[deleteMerchantCompletely] Failed removing records:", error);
    return {
      ok: false,
      code: "DELETE_FAILED",
      failedStep: "records",
      message: "Failed while removing orders, payments, and verification records.",
    };
  }

  // Step 4: Remove reviews & rate-limit keys cleanly (while preserving `bans`!).
  const rateLimitKeys = [
    signupKeyEmail(current.email),
    passwordChangeKeyMerchant(merchantId),
    upiChangeKeyMerchant(merchantId),
    reviewKeyMerchant(merchantId),
    rotateForwardingKeyMerchant(merchantId),
    createOrderKeyMerchant(merchantId),
    inboundIngestionKeyMerchant(merchantId),
    `${inboundIngestionKeyMerchant(merchantId)}:hard`,
  ];
  if (current.discordId) {
    rateLimitKeys.push(signupKeyDiscord(current.discordId));
    rateLimitKeys.push(`signup:${current.discordId}`);
  }

  let deletedReviewsCount = 0;
  let deletedRateLimitsCount = 0;
  try {
    const [reviewsRes, rateLimitsRes] = await Promise.all([
      reviews.deleteMany({ merchantId }),
      rateLimits.deleteMany({ key: { $in: rateLimitKeys } }),
    ]);
    deletedReviewsCount = reviewsRes.deletedCount;
    deletedRateLimitsCount = rateLimitsRes.deletedCount;
  } catch (error) {
    console.error("[deleteMerchantCompletely] Failed cleanup:", error);
    return {
      ok: false,
      code: "DELETE_FAILED",
      failedStep: "cleanup",
      message: "Failed while clearing reviews and rate-limit keys.",
    };
  }

  // Step 5: Remove the merchant document so unique email/discordId/googleSub become free.
  try {
    await merchants.deleteOne({ _id: current._id });
  } catch (error) {
    console.error("[deleteMerchantCompletely] Failed deleting merchant doc:", error);
    return {
      ok: false,
      code: "DELETE_FAILED",
      failedStep: "merchant",
      message: "Failed while removing the merchant record.",
    };
  }

  return {
    ok: true,
    removedCounts: {
      orders: deletedOrdersCount,
      payments: deletedPaymentsCount,
      reviews: deletedReviewsCount,
      rateLimits: deletedRateLimitsCount,
      upiChanges: deletedUpiChangesCount,
      forwardingVerifications: deletedForwardingCount,
    },
  };
}

export type BanMerchantResult =
  | {
      ok: true;
      merchant: AdminMerchantView;
      previousStatus: MerchantStatus;
      identityTypesCount: number;
      expiredOrders: number;
    }
  | {
      ok: false;
      code: "NOT_FOUND" | "FORBIDDEN_SUPER_ADMIN" | "INVALID_TRANSITION";
      message: string;
    };

export async function banMerchantAccount(
  merchantId: string,
  options: { adminDiscordId: string; reason: string },
): Promise<BanMerchantResult> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(merchantId)) {
    return { ok: false, code: "NOT_FOUND", message: "Merchant not found." };
  }

  const current = await findMerchantById(merchantId);
  if (!current) {
    return { ok: false, code: "NOT_FOUND", message: "Merchant not found." };
  }

  if (isSuperAdminId(current.discordId)) {
    return {
      ok: false,
      code: "FORBIDDEN_SUPER_ADMIN",
      message: "Super admin identities cannot be banned.",
    };
  }

  const previousStatus = resolveMerchantStatus(current);
  if (previousStatus === "banned" || previousStatus === "deleted") {
    return {
      ok: false,
      code: "INVALID_TRANSITION",
      message: `Merchant cannot be banned from ${previousStatus} status.`,
    };
  }

  const cleanReason = options.reason.trim().slice(0, 200);
  const now = new Date().toISOString();
  const collection = await merchantsCollection();
  const updated = await collection.findOneAndUpdate(
    { _id: current._id, status: previousStatus },
    {
      $set: {
        status: "banned",
        banPreviousStatus: previousStatus,
        bannedAt: now,
        bannedBy: options.adminDiscordId,
        banReason: cleanReason,
        updatedAt: now,
      },
      $inc: { sessionVersion: 1 },
    },
    { returnDocument: "after", includeResultMetadata: false },
  );

  if (!updated) {
    return {
      ok: false,
      code: "INVALID_TRANSITION",
      message: "Merchant status changed concurrently. Reload and try again.",
    };
  }

  const identities: Array<{
    identityType: "discord" | "google" | "email";
    rawValue: string;
    readableLabel?: string | null;
  }> = [];

  if (current.discordId) {
    identities.push({
      identityType: "discord",
      rawValue: current.discordId,
      readableLabel: current.discordUsername || null,
    });
  }
  if (current.googleSub) {
    identities.push({
      identityType: "google",
      rawValue: current.googleSub,
      readableLabel: current.googleEmail ?? null,
    });
  }
  if (current.email && !isSyntheticOAuthEmail(current.email)) {
    identities.push({
      identityType: "email",
      rawValue: current.email,
      readableLabel: current.email,
    });
  }

  const [identityTypesCount, expiredOrders] = await Promise.all([
    insertBanEntries({
      merchantId,
      previousStatus,
      reason: cleanReason,
      bannedBy: options.adminDiscordId,
      bannedAt: now,
      identities,
    }),
    expirePendingOrdersForMerchant(merchantId),
  ]);

  return {
    ok: true,
    merchant: toAdminMerchantView(updated),
    previousStatus,
    identityTypesCount,
    expiredOrders,
  };
}

export type UnbanMerchantResult =
  | {
      ok: true;
      merchant: AdminMerchantView | null;
      previousStatus: MerchantStatus | null;
      restoredStatus: MerchantStatus | null;
      removedBans: number;
    }
  | {
      ok: false;
      code: "NOT_FOUND" | "NOT_BANNED";
      message: string;
    };

export async function unbanMerchantAccount(
  merchantIdOrBanId: string,
  options?: { isBanRecordId?: boolean },
): Promise<UnbanMerchantResult> {
  if (options?.isBanRecordId) {
    const removed = await removeBanEntryById(merchantIdOrBanId);
    if (!removed.ok) {
      return { ok: false, code: "NOT_FOUND", message: "Ban record not found." };
    }
    if (removed.merchantId) {
      const maybeMerchant = await findMerchantById(removed.merchantId);
      if (maybeMerchant && resolveMerchantStatus(maybeMerchant) === "banned") {
        const restored = await restoreBannedMerchantDoc(maybeMerchant);
        return {
          ok: true,
          merchant: restored.merchant,
          previousStatus: "banned",
          restoredStatus: restored.restoredStatus,
          removedBans: removed.removedCount,
        };
      }
    }
    return {
      ok: true,
      merchant: null,
      previousStatus: "banned",
      restoredStatus: null,
      removedBans: removed.removedCount,
    };
  }

  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(merchantIdOrBanId)) {
    return { ok: false, code: "NOT_FOUND", message: "Merchant not found." };
  }

  const current = await findMerchantById(merchantIdOrBanId);
  if (!current) {
    // Check if an orphan ban record matches this deleted merchantId.
    const removedCount = await removeBansForMerchant(merchantIdOrBanId);
    if (removedCount > 0) {
      return {
        ok: true,
        merchant: null,
        previousStatus: "banned",
        restoredStatus: null,
        removedBans: removedCount,
      };
    }
    return { ok: false, code: "NOT_FOUND", message: "Merchant not found." };
  }

  const hashes = buildBanHashList({
    discordId: current.discordId,
    googleSub: current.googleSub,
    email: current.email,
  });
  const removedBans = await removeBansForMerchant(merchantIdOrBanId, hashes);

  if (resolveMerchantStatus(current) !== "banned") {
    if (removedBans === 0) {
      return { ok: false, code: "NOT_BANNED", message: "Merchant is not currently banned." };
    }
    return {
      ok: true,
      merchant: toAdminMerchantView(current),
      previousStatus: resolveMerchantStatus(current),
      restoredStatus: resolveMerchantStatus(current),
      removedBans,
    };
  }

  const restored = await restoreBannedMerchantDoc(current);
  return {
    ok: true,
    merchant: restored.merchant,
    previousStatus: "banned",
    restoredStatus: restored.restoredStatus,
    removedBans,
  };
}

async function restoreBannedMerchantDoc(current: MerchantDocumentWithId): Promise<{
  merchant: AdminMerchantView;
  restoredStatus: MerchantStatus;
}> {
  const prev = current.banPreviousStatus;
  const restoredStatus: MerchantStatus =
    prev === "pending" || prev === "approved" || prev === "rejected" || prev === "suspended"
      ? prev
      : "suspended";

  const now = new Date().toISOString();
  const collection = await merchantsCollection();
  const updated = await collection.findOneAndUpdate(
    { _id: current._id, status: "banned" },
    {
      $set: {
        status: restoredStatus,
        bannedAt: null,
        bannedBy: null,
        banReason: "",
        banPreviousStatus: null,
        updatedAt: now,
      },
    },
    { returnDocument: "after", includeResultMetadata: false },
  );

  const doc = (updated ?? {
    ...current,
    status: restoredStatus,
    bannedAt: null,
    bannedBy: null,
    banReason: "",
    banPreviousStatus: null,
    updatedAt: now,
  }) as MerchantDocumentWithId;

  return {
    merchant: toAdminMerchantView(doc),
    restoredStatus,
  };
}

export async function softDeleteMerchantAccount(
  merchantId: string,
  options: { adminDiscordId: string; note?: string },
): Promise<
  | { ok: true; merchant: AdminMerchantView; expiredOrders: number }
  | { ok: false; code: "NOT_FOUND" | "ALREADY_DELETED"; message: string }
> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(merchantId)) {
    return { ok: false, code: "NOT_FOUND", message: "Merchant not found." };
  }

  const current = await findMerchantById(merchantId);
  if (!current) {
    return { ok: false, code: "NOT_FOUND", message: "Merchant not found." };
  }

  if (resolveMerchantStatus(current) === "deleted") {
    return { ok: false, code: "ALREADY_DELETED", message: "Merchant is already deleted." };
  }

  const now = new Date().toISOString();
  const collection = await merchantsCollection();
  const updated = await collection.findOneAndUpdate(
    { _id: current._id, status: { $ne: "deleted" } },
    {
      $set: {
        status: "deleted",
        deletedAt: now,
        deletedBy: options.adminDiscordId,
        deleteNote: (options.note ?? "").trim(),
        apiKeyHash: null,
        apiKeyPrefix: "",
        webhookSecret: "",
        initialApiKeySealed: null,
        pendingUpiChange: null,
        updatedAt: now,
      },
      $inc: { sessionVersion: 1 },
    },
    { returnDocument: "after", includeResultMetadata: false },
  );

  if (!updated) {
    return { ok: false, code: "ALREADY_DELETED", message: "Merchant is already deleted." };
  }

  const expiredOrders = await expirePendingOrdersForMerchant(merchantId);
  return { ok: true, merchant: toAdminMerchantView(updated), expiredOrders };
}

export interface PurgeMerchantSummaryCounts {
  paidOrders: number;
  nonPaidOrders: number;
  claimedPayments: number;
  unmatchedPayments: number;
  reviewsCount: number;
}

export async function getMerchantPurgeSummaryCounts(
  merchantId: string,
): Promise<PurgeMerchantSummaryCounts> {
  const [orders, payments, db] = await Promise.all([
    ordersCollection(),
    paymentsCollection(),
    getDb(),
  ]);

  const [paidOrders, nonPaidOrders, claimedPayments, unmatchedPayments, reviewsCount] =
    await Promise.all([
      orders.countDocuments({ merchantId, status: "paid" }),
      orders.countDocuments({ merchantId, status: { $in: ["pending", "expired"] } }),
      payments.countDocuments({ merchantId, status: "claimed" }),
      payments.countDocuments({ merchantId, status: { $in: ["unverified", "unclaimed"] } }),
      db.collection(COLLECTIONS.reviews).countDocuments({ merchantId }),
    ]);

  return {
    paidOrders,
    nonPaidOrders,
    claimedPayments,
    unmatchedPayments,
    reviewsCount,
  };
}

export type PurgeStepId = "permission" | "audit" | "records" | "cleanup" | "merchant" | "done";

export interface PurgeRemovedCounts {
  orders: number;
  payments: number;
  reviews: number;
  rateLimits: number;
  upiChanges: number;
}

export type PurgeMerchantResult =
  | {
      ok: true;
      email: string;
      discordId: string | null;
      removedCounts: PurgeRemovedCounts;
    }
  | {
      ok: false;
      code: "NOT_FOUND" | "NOT_SOFT_DELETED" | "HAS_PAID_RECORDS" | "AUDIT_FAILED" | "PURGE_FAILED";
      failedStep: PurgeStepId;
      message: string;
      paidOrders?: number;
      claimedPayments?: number;
    };

/**
 * Permanently deletes an already soft-deleted merchant, cleaning up
 * pending/expired orders, unmatched payments, reviews, and rate-limit keys.
 * Refuses if paid/claimed records exist unless `forcePurgeRecords` is true.
 * Writes ONE `merchant.purged` audit log BEFORE deleting data and preserves audit logs forever.
 */
export async function purgeMerchant(
  merchantId: string,
  options: {
    adminDiscordId: string;
    adminUsername?: string;
    note: string;
    ip: string;
    forcePurgeRecords?: boolean;
  },
): Promise<PurgeMerchantResult> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(merchantId)) {
    return {
      ok: false,
      code: "NOT_FOUND",
      failedStep: "permission",
      message: "Merchant not found.",
    };
  }

  const current = await findMerchantById(merchantId);
  if (!current) {
    return {
      ok: false,
      code: "NOT_FOUND",
      failedStep: "permission",
      message: "Merchant not found.",
    };
  }

  if (resolveMerchantStatus(current) !== "deleted") {
    return {
      ok: false,
      code: "NOT_SOFT_DELETED",
      failedStep: "permission",
      message: "Merchant must be soft-deleted before permanent deletion.",
    };
  }

  const summary = await getMerchantPurgeSummaryCounts(merchantId);
  if ((summary.paidOrders > 0 || summary.claimedPayments > 0) && !options.forcePurgeRecords) {
    const message =
      summary.paidOrders > 0
        ? `This merchant has ${summary.paidOrders} paid order${summary.paidOrders === 1 ? "" : "s"}. Records must be kept.`
        : `This merchant has ${summary.claimedPayments} matched payment record${summary.claimedPayments === 1 ? "" : "s"}. Records must be kept.`;

    return {
      ok: false,
      code: "HAS_PAID_RECORDS",
      failedStep: "permission",
      message,
      paidOrders: summary.paidOrders,
      claimedPayments: summary.claimedPayments,
    };
  }

  const db = await getDb();
  const [orders, payments, auditLogs, upiChanges] = await Promise.all([
    ordersCollection(),
    paymentsCollection(),
    auditLogsCollection(),
    upiChangesCollection(),
  ]);
  const reviews = db.collection(COLLECTIONS.reviews);
  const rateLimits = db.collection(COLLECTIONS.rateLimits);

  const rateLimitKeys = [
    signupKeyEmail(current.email),
    passwordChangeKeyMerchant(merchantId),
    upiChangeKeyMerchant(merchantId),
    reviewKeyMerchant(merchantId),
  ];
  if (current.discordId) {
    rateLimitKeys.push(signupKeyDiscord(current.discordId));
    rateLimitKeys.push(`signup:${current.discordId}`);
  }

  const ordersFilter = options.forcePurgeRecords
    ? { merchantId }
    : { merchantId, status: { $in: ["pending" as const, "expired" as const] } };
  const paymentsFilter = options.forcePurgeRecords
    ? { merchantId }
    : { merchantId, status: { $in: ["unverified" as const, "unclaimed" as const] } };

  const plannedCounts: PurgeRemovedCounts = {
    orders: options.forcePurgeRecords
      ? summary.paidOrders + summary.nonPaidOrders
      : summary.nonPaidOrders,
    payments: options.forcePurgeRecords
      ? summary.claimedPayments + summary.unmatchedPayments
      : summary.unmatchedPayments,
    reviews: summary.reviewsCount,
    rateLimits: await rateLimits.countDocuments({ key: { $in: rateLimitKeys } }),
    upiChanges: await upiChanges.countDocuments({ merchantId }),
  };

  // Write ONE audit entry BEFORE removing any data; auditLogs itself is never deleted.
  try {
    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    const safeMeta = sanitizeAuditMeta({
      expiredOrders: plannedCounts.orders,
    });
    await auditLogs.insertOne({
      actor: options.adminDiscordId,
      actorId: options.adminDiscordId,
      actorRole: "super_admin",
      role: "super_admin",
      action: "merchant.purged",
      targetType: "merchant",
      targetId: merchantId,
      merchantId,
      outcome: "success",
      meta: safeMeta,
      details: {
        ...safeMeta,
        forcePurgeRecords: Boolean(options.forcePurgeRecords),
        note: options.note,
      },
      ip: maskIp(options.ip),
      ipMasked: maskIp(options.ip),
      time: nowIso,
      createdAt: nowIso,
      expiresAt: new Date(nowDate.getTime() + AUDIT_RETENTION_SECONDS * 1000),
    });
  } catch (error) {
    console.error("[purgeMerchant] Failed to write audit log:", error);
    return {
      ok: false,
      code: "AUDIT_FAILED",
      failedStep: "audit",
      message: "Could not save audit log before purging.",
    };
  }

  let deletedOrdersCount = 0;
  let deletedPaymentsCount = 0;
  let deletedUpiChangesCount = 0;
  try {
    const [ordersRes, paymentsRes, upiRes] = await Promise.all([
      orders.deleteMany(ordersFilter),
      payments.deleteMany(paymentsFilter),
      upiChanges.deleteMany({ merchantId }),
    ]);
    deletedOrdersCount = ordersRes.deletedCount;
    deletedPaymentsCount = paymentsRes.deletedCount;
    deletedUpiChangesCount = upiRes.deletedCount;
  } catch (error) {
    console.error("[purgeMerchant] Failed removing orders/payments:", error);
    return {
      ok: false,
      code: "PURGE_FAILED",
      failedStep: "records",
      message: "Failed while removing orders and payments.",
    };
  }

  let deletedReviewsCount = 0;
  let deletedRateLimitsCount = 0;
  try {
    const [reviewsRes, rateLimitsRes] = await Promise.all([
      reviews.deleteMany({ merchantId }),
      rateLimits.deleteMany({ key: { $in: rateLimitKeys } }),
    ]);
    deletedReviewsCount = reviewsRes.deletedCount;
    deletedRateLimitsCount = rateLimitsRes.deletedCount;
  } catch (error) {
    console.error("[purgeMerchant] Failed removing reviews/rateLimits:", error);
    return {
      ok: false,
      code: "PURGE_FAILED",
      failedStep: "cleanup",
      message: "Failed while removing reviews and rate-limit keys.",
    };
  }

  try {
    const merchants = await merchantsCollection();
    const deleteRes = await merchants.deleteOne({ _id: current._id, status: "deleted" });
    if (deleteRes.deletedCount === 0) {
      return {
        ok: false,
        code: "PURGE_FAILED",
        failedStep: "merchant",
        message: "Merchant document could not be removed cleanly.",
      };
    }
  } catch (error) {
    console.error("[purgeMerchant] Failed removing merchant record:", error);
    return {
      ok: false,
      code: "PURGE_FAILED",
      failedStep: "merchant",
      message: "Failed while removing merchant document.",
    };
  }

  return {
    ok: true,
    email: current.email,
    discordId: current.discordId ?? null,
    removedCounts: {
      orders: deletedOrdersCount,
      payments: deletedPaymentsCount,
      reviews: deletedReviewsCount,
      rateLimits: deletedRateLimitsCount,
      upiChanges: deletedUpiChangesCount,
    },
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

export type UpdateCheckoutBrandingAtomicResult =
  | {
      ok: true;
      merchant: MerchantDocumentWithId;
      lastBrandingChangeAt: Date;
    }
  | {
      ok: false;
      code: "NOT_FOUND" | "NOT_APPROVED" | "COOLDOWN";
      nextChangeAt?: string;
    };

/**
 * Atomically persists `checkoutBranding` + `lastBrandingChangeAt` (Date) while enforcing
 * the 72-hour cooldown inside the MongoDB filter so concurrent requests cannot both pass.
 * Only `super_admin` (`cooldownBypassed: true`) skips the cooldown filter.
 */
export async function updateMerchantCheckoutBrandingAtomic(options: {
  merchantId: string;
  checkoutBranding: MerchantCheckoutBranding;
  cooldownBypassed: boolean;
  nowDate?: Date;
}): Promise<UpdateCheckoutBrandingAtomicResult> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(options.merchantId)) {
    return { ok: false, code: "NOT_FOUND" };
  }

  const nowDate = options.nowDate ?? new Date();
  const nowIso = nowDate.toISOString();
  const cutoffDate = new Date(nowDate.getTime() - BRANDING_COOLDOWN_MS);
  const collection = await merchantsCollection();

  const objectId = new ObjectId(options.merchantId);
  const filter: Filter<MerchantDocument> = options.cooldownBypassed
    ? { _id: objectId, status: "approved" }
    : {
        $and: [
          { _id: objectId, status: "approved" },
          {
            $or: [
              { lastBrandingChangeAt: null },
              { lastBrandingChangeAt: { $exists: false } },
              { lastBrandingChangeAt: { $lte: cutoffDate } },
            ],
          },
        ],
      };

  const brandingWithTimestamp: MerchantCheckoutBranding = {
    ...options.checkoutBranding,
    updatedAt: nowIso,
  };

  const updated = await collection.findOneAndUpdate(
    filter,
    {
      $set: {
        checkoutBranding: brandingWithTimestamp,
        lastBrandingChangeAt: nowDate,
        businessName: brandingWithTimestamp.storeName,
        branding: {
          name: brandingWithTimestamp.storeName,
          logoUrl: brandingWithTimestamp.logoUrl,
          color: brandingWithTimestamp.brandColor,
        },
        updatedAt: nowIso,
      },
    },
    { returnDocument: "after", includeResultMetadata: false },
  );

  if (updated) {
    return {
      ok: true,
      merchant: updated as MerchantDocumentWithId,
      lastBrandingChangeAt: nowDate,
    };
  }

  const latest = await findMerchantById(options.merchantId);
  if (!latest) return { ok: false, code: "NOT_FOUND" };
  if (resolveMerchantStatus(latest) !== "approved") {
    return { ok: false, code: "NOT_APPROVED" };
  }

  const cooldown = computeBrandingCooldown(latest.lastBrandingChangeAt, false, nowDate.getTime());
  return {
    ok: false,
    code: "COOLDOWN",
    nextChangeAt: cooldown.nextChangeAt ?? new Date(nowDate.getTime() + BRANDING_COOLDOWN_MS).toISOString(),
  };
}

/** Checks BOTH active `merchants` and `retiredInboxes` so deleted inboxes are never reassigned. */
export async function inboxIdExists(inboxId: string): Promise<boolean> {
  const [collection, db] = await Promise.all([merchantsCollection(), getDb()]);
  const [merchantCount, retiredCount] = await Promise.all([
    collection.countDocuments({ inboxId }, { limit: 1 }),
    db.collection<RetiredInboxDocument>(COLLECTIONS.retiredInboxes).countDocuments({ inboxId }, { limit: 1 }),
  ]);
  return merchantCount > 0 || retiredCount > 0;
}

function isDuplicateInboxError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: number }).code === 11000
  );
}

/**
 * Lazily provisions a random `m-<20>` inboxId for an approved merchant that does
 * not have one yet (e.g. legacy approved accounts). Atomic so concurrent requests
 * never overwrite each other.
 */
export async function ensureMerchantInboxId(
  merchant: MerchantDocumentWithId,
): Promise<MerchantDocumentWithId> {
  if (resolveMerchantStatus(merchant) !== "approved" || merchant.inboxId) {
    return merchant;
  }

  const collection = await merchantsCollection();
  const now = new Date().toISOString();

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const inboxId = await allocateUniqueInboxId();
    try {
      const updated = await collection.findOneAndUpdate(
        {
          _id: merchant._id,
          status: "approved",
          $or: [{ inboxId: null }, { inboxId: "" }, { inboxId: { $exists: false } }],
        },
        { $set: { inboxId, updatedAt: now } },
        { returnDocument: "after", includeResultMetadata: false },
      );
      if (updated) return updated as MerchantDocumentWithId;
      return (await findMerchantById(merchant._id.toString())) ?? merchant;
    } catch (error) {
      if (!isDuplicateInboxError(error)) throw error;
    }
  }

  throw new Error("Could not allocate a unique inbound address.");
}

/**
 * Rotates an approved merchant's inbound forwarding address immediately,
 * clearing any prior Gmail forwarding verification/confirmation code.
 */
export async function rotateMerchantInboxId(
  merchantId: string,
): Promise<{ inboxId: string; forwardingAddress: string }> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(merchantId)) throw new Error("Invalid merchant id.");

  const collection = await merchantsCollection();
  const now = new Date().toISOString();

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const inboxId = await allocateUniqueInboxId();
    try {
      const updated = await collection.findOneAndUpdate(
        { _id: new ObjectId(merchantId), status: "approved" },
        {
          $set: {
            inboxId,
            forwardingVerified: false,
            forwardingConfirmUrl: "",
            forwardingConfirmation: null,
            updatedAt: now,
          },
        },
        { returnDocument: "after", includeResultMetadata: false },
      );
      if (!updated) throw new Error("Approved merchant not found.");
      return { inboxId, forwardingAddress: forwardingAddress(inboxId) };
    } catch (error) {
      if (!isDuplicateInboxError(error)) throw error;
    }
  }

  throw new Error("Could not rotate inbound address cleanly.");
}

export async function recordMerchantInboundOutcome(
  merchantId: string,
  outcome: "accepted" | "ignored" | "rejected" | "duplicates" | "rateLimited",
): Promise<void> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(merchantId)) return;

  const collection = await merchantsCollection();
  const now = new Date().toISOString();
  const setFields: Record<string, unknown> = {
    "inboundStats.lastReceivedAt": now,
    updatedAt: now,
  };
  if (outcome === "accepted") {
    setFields.forwardingVerified = true;
  }

  await collection.updateOne(
    { _id: new ObjectId(merchantId) },
    {
      $set: setFields,
      $inc: { [`inboundStats.${outcome}`]: 1 },
    },
  );
}

export async function saveMerchantForwardingConfirmation(
  merchantId: string,
  code: string,
): Promise<void> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(merchantId)) return;

  const collection = await merchantsCollection();
  const now = new Date().toISOString();

  await collection.updateOne(
    { _id: new ObjectId(merchantId), status: "approved" },
    {
      $set: {
        forwardingConfirmation: { code, receivedAt: now },
        forwardingConfirmUrl: "",
        "inboundStats.lastReceivedAt": now,
        updatedAt: now,
      },
    },
  );
}

export const TOTP_MAX_FAILED_ATTEMPTS = 5;
export const TOTP_LOCK_DURATION_MS = 15 * 60 * 1000;

export function isTotpEnabled(
  merchant: Pick<MerchantDocument, "totp">,
): boolean {
  return Boolean(merchant.totp?.enabledAt && merchant.totp?.secretEnc);
}

export function getTotpLockRemainingSeconds(
  merchant: Pick<MerchantDocument, "totp">,
  now = new Date(),
): number {
  const lockedUntil = merchant.totp?.lockedUntil;
  if (!lockedUntil) return 0;
  const lockedMs = new Date(lockedUntil).getTime();
  if (!Number.isFinite(lockedMs) || lockedMs <= now.getTime()) return 0;
  return Math.max(1, Math.ceil((lockedMs - now.getTime()) / 1000));
}

export async function saveMerchantPendingTotpSecret(
  merchantId: string,
  pendingSecretEnc: string,
): Promise<void> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(merchantId)) throw new Error("Invalid merchant id.");

  const collection = await merchantsCollection();
  const now = new Date();

  await collection.updateOne(
    { _id: new ObjectId(merchantId), status: "approved" },
    {
      $set: {
        "totp.pendingSecretEnc": pendingSecretEnc,
        "totp.pendingCreatedAt": now,
        updatedAt: now.toISOString(),
      },
    },
  );
}

export async function enableMerchantTotp(
  merchantId: string,
  secretEnc: string,
  backupCodeHashes: string[],
): Promise<boolean> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(merchantId)) return false;

  const collection = await merchantsCollection();
  const now = new Date();

  const updated = await collection.findOneAndUpdate(
    {
      _id: new ObjectId(merchantId),
      status: "approved",
      "totp.pendingSecretEnc": secretEnc,
      "totp.enabledAt": null,
    },
    {
      $set: {
        "totp.secretEnc": secretEnc,
        "totp.enabledAt": now,
        "totp.pendingSecretEnc": null,
        "totp.pendingCreatedAt": null,
        "totp.failedAttempts": 0,
        "totp.lockedUntil": null,
        backupCodes: backupCodeHashes,
        updatedAt: now.toISOString(),
      },
    },
    { returnDocument: "after", includeResultMetadata: false },
  );

  // Also handle accounts where `totp` or `totp.enabledAt` did not exist yet (not explicitly null).
  if (!updated) {
    const fallback = await collection.findOneAndUpdate(
      {
        _id: new ObjectId(merchantId),
        status: "approved",
        "totp.pendingSecretEnc": secretEnc,
        "totp.enabledAt": { $exists: false },
      },
      {
        $set: {
          "totp.secretEnc": secretEnc,
          "totp.enabledAt": now,
          "totp.pendingSecretEnc": null,
          "totp.pendingCreatedAt": null,
          "totp.failedAttempts": 0,
          "totp.lockedUntil": null,
          backupCodes: backupCodeHashes,
          updatedAt: now.toISOString(),
        },
      },
      { returnDocument: "after", includeResultMetadata: false },
    );
    return Boolean(fallback);
  }

  return true;
}

export async function recordMerchantTotpFailure(
  merchantId: string,
  now = new Date(),
): Promise<{ locked: boolean; lockedUntil: Date | null; attempts: number }> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(merchantId)) {
    return { locked: false, lockedUntil: null, attempts: 0 };
  }

  const collection = await merchantsCollection();
  const existing = await findMerchantById(merchantId);
  if (!existing) {
    return { locked: false, lockedUntil: null, attempts: 0 };
  }

  const prevLockMs = existing.totp?.lockedUntil ? new Date(existing.totp.lockedUntil).getTime() : 0;
  const expiredLock = prevLockMs > 0 && prevLockMs <= now.getTime();
  const baseAttempts = expiredLock ? 0 : (existing.totp?.failedAttempts ?? 0);
  const nextAttempts = baseAttempts + 1;
  const shouldLock = nextAttempts >= TOTP_MAX_FAILED_ATTEMPTS;
  const lockedUntil = shouldLock ? new Date(now.getTime() + TOTP_LOCK_DURATION_MS) : null;

  await collection.updateOne(
    { _id: new ObjectId(merchantId) },
    {
      $set: {
        "totp.failedAttempts": nextAttempts,
        "totp.lockedUntil": lockedUntil,
        updatedAt: now.toISOString(),
      },
    },
  );

  return { locked: shouldLock, lockedUntil, attempts: nextAttempts };
}

export async function clearMerchantTotpFailures(merchantId: string): Promise<void> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(merchantId)) return;

  const collection = await merchantsCollection();
  await collection.updateOne(
    { _id: new ObjectId(merchantId) },
    {
      $set: {
        "totp.failedAttempts": 0,
        "totp.lockedUntil": null,
        updatedAt: new Date().toISOString(),
      },
    },
  );
}

/** Atomically consumes a single-use backup code hash so replays cannot succeed. */
export async function consumeMerchantBackupCode(
  merchantId: string,
  matchedHash: string,
): Promise<boolean> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(merchantId)) return false;

  const collection = await merchantsCollection();
  const updated = await collection.findOneAndUpdate(
    {
      _id: new ObjectId(merchantId),
      status: "approved",
      backupCodes: matchedHash,
    },
    {
      $pull: { backupCodes: matchedHash },
      $set: {
        "totp.failedAttempts": 0,
        "totp.lockedUntil": null,
        updatedAt: new Date().toISOString(),
      },
    },
    { returnDocument: "before", includeResultMetadata: false },
  );

  return Boolean(updated);
}

export async function disableMerchantTotp(merchantId: string): Promise<void> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(merchantId)) throw new Error("Invalid merchant id.");

  const collection = await merchantsCollection();
  await collection.updateOne(
    { _id: new ObjectId(merchantId), status: "approved" },
    {
      $set: {
        "totp.secretEnc": null,
        "totp.pendingSecretEnc": null,
        "totp.pendingCreatedAt": null,
        "totp.enabledAt": null,
        "totp.failedAttempts": 0,
        "totp.lockedUntil": null,
        backupCodes: [],
        updatedAt: new Date().toISOString(),
      },
    },
  );
}

export async function listMerchants(limit = 100): Promise<MerchantDocumentWithId[]> {
  const collection = await merchantsCollection();
  const documents = await collection.find({}).sort({ createdAt: -1 }).limit(limit).toArray();
  return documents as MerchantDocumentWithId[];
}
