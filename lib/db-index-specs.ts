import type { Db, Document, IndexDirection } from "mongodb";

/**
 * Single source of truth for every MongoDB index in the project.
 *
 * This module imports NOTHING at runtime (only types), so it can be used from:
 *   - `scripts/ensure-indexes.ts`  (plain Node, handles the `@/`-free import)
 *   - application code             (if a route ever needs to self-heal indexes)
 *
 * IMPORTANT NOTES ON THREE INDEXES (deviations from a naive reading):
 *
 * 1. `orders` UTR uniqueness uses a PARTIAL index, not `sparse`. A compound
 *    sparse index still indexes documents where *any* field exists — and
 *    `merchantId` always exists — so every unpaid order would be indexed with
 *    `utr: null` and the second one would throw a duplicate-key error. The
 *    partial filter only indexes documents that actually have a string `utr`.
 *
 * 2. `orders` amount-lock uniqueness is also PARTIAL, limited to pending orders
 *    that carry a numeric `amountLock`. Paid/expired orders drop out of the
 *    index automatically, so the same paise value can be reused later.
 *
 * 3. `orders.externalOrderId` is PARTIAL for a migration reason: the `orders`
 *    collection still holds documents written by the old single-store schema,
 *    which have no `merchantId`. A plain compound unique index would treat all
 *    of those as `{null, null}` and fail to build on the second document.
 */

export interface IndexSpec {
  collection: string;
  name: string;
  keys: Record<string, IndexDirection>;
  unique?: boolean;
  partialFilterExpression?: Document;
  /** TTL indexes: Mongo removes the document this many seconds after `expireAt`. */
  expireAfterSeconds?: number;
}

export const INDEX_SPECS: IndexSpec[] = [
  // ---------------------------------------------------------------------- users
  {
    collection: "users",
    name: "user_discord_id_unique",
    keys: { discordId: 1 },
    unique: true,
  },

  // -------------------------------------------------------------------- reviews
  {
    collection: "reviews",
    name: "review_merchant_unique",
    keys: { merchantId: 1 },
    unique: true,
  },
  {
    collection: "reviews",
    name: "review_status_created",
    keys: { status: 1, createdAt: -1 },
  },

  // ------------------------------------------------------------------ merchants
  {
    collection: "merchants",
    name: "merchant_email_unique",
    keys: { email: 1 },
    unique: true,
  },
  {
    collection: "merchants",
    name: "merchant_discord_id_unique",
    keys: { discordId: 1 },
    unique: true,
    // Partial so legacy pre-approval merchants without discordId do not collide.
    partialFilterExpression: { discordId: { $type: "string" } },
  },
  {
    collection: "merchants",
    name: "merchant_google_sub_unique",
    keys: { googleSub: 1 },
    unique: true,
    // Partial so merchants without a linked Google account do not collide.
    partialFilterExpression: { googleSub: { $type: "string" } },
  },
  {
    collection: "merchants",
    name: "merchant_inbox_unique",
    keys: { inboxId: 1 },
    unique: true,
    // Partial so pending/rejected requests (`inboxId: null`) do not collide.
    partialFilterExpression: { inboxId: { $type: "string" } },
  },
  {
    collection: "merchants",
    name: "merchant_status_requested",
    keys: { status: 1, requestedAt: -1 },
  },
  {
    collection: "merchants",
    name: "merchant_status_requested_created",
    keys: { status: 1, requestedAt: -1, createdAt: -1 },
  },
  {
    collection: "merchants",
    name: "merchant_requested_created",
    keys: { requestedAt: -1, createdAt: -1 },
  },

  // ----------------------------------------------------------------- upiChanges
  {
    collection: "upiChanges",
    name: "upi_change_merchant_changed",
    keys: { merchantId: 1, changedAt: -1 },
  },

  // ------------------------------------------------------------------- payments
  {
    collection: "payments",
    name: "payment_merchant_utr_unique",
    keys: { merchantId: 1, utr: 1 },
    unique: true,
  },
  {
    collection: "payments",
    name: "payment_merchant_message_id_unique",
    keys: { merchantId: 1, messageIdHash: 1 },
    unique: true,
    // Partial so legacy pre-Stage-3 rows without messageIdHash do not collide.
    partialFilterExpression: { messageIdHash: { $type: "string" } },
  },
  {
    collection: "payments",
    name: "payment_merchant_status_received",
    keys: { merchantId: 1, status: 1, receivedAt: -1 },
  },
  {
    collection: "payments",
    name: "payment_merchant_status_time",
    keys: { merchantId: 1, status: 1, paymentTimeUtc: -1 },
  },
  {
    collection: "payments",
    name: "payment_merchant_txn",
    keys: { merchantId: 1, txnId: 1 },
  },

  // --------------------------------------------------------------------- orders
  {
    collection: "orders",
    name: "order_merchant_external_unique",
    keys: { merchantId: 1, externalOrderId: 1 },
    unique: true,
    // Partial: skips legacy single-store order documents that have no merchantId.
    partialFilterExpression: {
      merchantId: { $type: "string" },
      externalOrderId: { $type: "string" },
    },
  },
  {
    collection: "orders",
    name: "order_merchant_utr_unique",
    keys: { merchantId: 1, utr: 1 },
    unique: true,
    // Partial (NOT sparse) — see the note at the top of this file.
    partialFilterExpression: { utr: { $type: "string" } },
  },
  {
    collection: "orders",
    name: "order_merchant_amountlock_unique",
    keys: { merchantId: 1, amountLock: 1 },
    unique: true,
    partialFilterExpression: {
      status: "pending",
      amountLock: { $type: "number" },
    },
  },
  {
    collection: "orders",
    name: "order_merchant_status_created",
    keys: { merchantId: 1, status: 1, createdAt: -1 },
  },
  {
    collection: "orders",
    name: "order_status_expires",
    keys: { status: 1, expiresAt: 1 },
  },
  {
    collection: "orders",
    name: "order_merchant_cleanup",
    keys: { merchantId: 1, status: 1, deletedAt: 1, expiresAt: 1 },
  },

  // ----------------------------------------------------------------- auditLogs
  {
    collection: "auditLogs",
    name: "audit_created",
    keys: { createdAt: -1 },
  },
  {
    collection: "auditLogs",
    name: "audit_merchant_created",
    keys: { merchantId: 1, createdAt: -1 },
  },
  {
    collection: "auditLogs",
    name: "audit_actor_created",
    keys: { actorId: 1, createdAt: -1 },
  },
  {
    collection: "auditLogs",
    name: "audit_expires_ttl",
    keys: { expiresAt: 1 },
    expireAfterSeconds: 0,
  },

  // ---------------------------------------------------------- webhookDeliveries
  {
    collection: "webhookDeliveries",
    name: "webhook_status_retry",
    keys: { status: 1, nextRetryAt: 1 },
  },
  {
    collection: "webhookDeliveries",
    name: "webhook_merchant_created",
    keys: { merchantId: 1, createdAt: -1 },
  },
  {
    collection: "webhookDeliveries",
    name: "webhook_order",
    keys: { orderId: 1, createdAt: -1 },
  },

  // ----------------------------------------------------------------- rateLimits
  {
    collection: "rateLimits",
    name: "ratelimit_key_unique",
    keys: { key: 1 },
    unique: true,
  },
  {
    collection: "rateLimits",
    name: "ratelimit_ttl",
    keys: { expireAt: 1 },
    expireAfterSeconds: 0,
  },

  // -------------------------------------------------------------- inboundTokens
  {
    collection: "inboundTokens",
    name: "inbound_token_unique",
    keys: { tokenHash: 1 },
    unique: true,
  },
  {
    collection: "inboundTokens",
    name: "inbound_token_ttl",
    keys: { createdAt: 1 },
    expireAfterSeconds: 600,
  },

  // ---------------------------------------------------- forwardingVerifications
  {
    collection: "forwardingVerifications",
    name: "forwarding_verification_merchant_received",
    keys: { merchantId: 1, receivedAt: -1 },
  },
  {
    collection: "forwardingVerifications",
    name: "forwarding_verification_expires_ttl",
    keys: { expiresAt: 1 },
    expireAfterSeconds: 0,
  },

  // ------------------------------------------------------------------- admins
  {
    collection: "admins",
    name: "admin_user_id_unique",
    keys: { userId: 1 },
    unique: true,
  },
  {
    collection: "admins",
    name: "admin_disabled_created",
    keys: { disabledAt: 1, createdAt: -1 },
  },

  // --------------------------------------------------------------------- bans
  {
    collection: "bans",
    name: "ban_identity_hash_unique",
    keys: { identityHash: 1 },
    unique: true,
  },
  {
    collection: "bans",
    name: "ban_merchant_created",
    keys: { merchantId: 1, bannedAt: -1 },
  },
  {
    collection: "bans",
    name: "ban_created",
    keys: { bannedAt: -1 },
  },

  // ----------------------------------------------------------- retiredInboxes
  {
    collection: "retiredInboxes",
    name: "retired_inbox_unique",
    keys: { inboxId: 1 },
    unique: true,
  },
];

/** Idempotent: `createIndex` is a no-op when an identical index already exists,
 *  and upgrades conflicting options (e.g. converting to a partial filter) safely. */
export async function applyIndexSpecs(db: Db): Promise<string[]> {
  const created: string[] = [];

  for (const spec of INDEX_SPECS) {
    const options: Record<string, unknown> = { name: spec.name };
    if (spec.unique) options.unique = true;
    if (spec.partialFilterExpression) options.partialFilterExpression = spec.partialFilterExpression;
    if (typeof spec.expireAfterSeconds === "number") options.expireAfterSeconds = spec.expireAfterSeconds;

    const coll = db.collection(spec.collection);
    try {
      await coll.createIndex(spec.keys, options);
    } catch (error) {
      const code =
        typeof error === "object" && error !== null && "code" in error
          ? (error as { code?: number }).code
          : undefined;
      if (code === 85 || code === 86) {
        await coll.dropIndex(spec.name);
        await coll.createIndex(spec.keys, options);
      } else {
        throw error;
      }
    }
    created.push(`${spec.collection}.${spec.name}`);
  }

  return created;
}
