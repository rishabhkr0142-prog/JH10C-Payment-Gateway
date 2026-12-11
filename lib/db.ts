import { MongoClient, type Db, type MongoClientOptions } from "mongodb";

/**
 * Single cached MongoDB connection.
 *
 * Next.js dev mode re-evaluates modules on every hot reload, so we stash the
 * client (and its in-flight connect promise) on `globalThis` to avoid opening a
 * new pool per reload. In production this module is evaluated once per lambda
 * instance, so the global acts as a per-instance pool — which is what we want.
 */

const DEFAULT_DB = "jh10c";

interface MongoCache {
  client: MongoClient | null;
  promise: Promise<MongoClient> | null;
}

const globalForMongo = globalThis as unknown as { __jh10cMongo?: MongoCache };

const cache: MongoCache = (globalForMongo.__jh10cMongo ??= {
  client: null,
  promise: null,
});

function connectionString(): string {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error(
      "MONGODB_URI is not set. Add it to .env.local (see .env.example) or to your Vercel project settings.",
    );
  }
  return uri;
}

const clientOptions: MongoClientOptions = {
  // Fail fast instead of hanging a server render for 30s when the cluster is down.
  serverSelectionTimeoutMS: 5_000,
  connectTimeoutMS: 5_000,
  maxPoolSize: 10,
  retryWrites: true,
};

/**
 * Resolves to a connected client. Safe to call concurrently: every caller
 * awaits the same connection promise.
 */
export async function getClient(): Promise<MongoClient> {
  if (cache.client) return cache.client;

  if (!cache.promise) {
    const client = new MongoClient(connectionString(), clientOptions);
    cache.promise = client
      .connect()
      .then((connected) => {
        cache.client = connected;
        return connected;
      })
      .catch((error) => {
        // Reset so the next request can retry instead of caching a rejection.
        cache.promise = null;
        throw error;
      });
  }

  return cache.promise;
}

/** The application database handle. */
export async function getDb(): Promise<Db> {
  const client = await getClient();
  return client.db(process.env.MONGODB_DB || DEFAULT_DB);
}

/** Collection names in one place so models, routes and scripts cannot drift. */
export const COLLECTIONS = {
  // --- existing (store front) -------------------------------------------------
  siteSettings: "siteSettings",
  users: "users",
  reviews: "reviews",
  // --- payment gateway (multi-merchant) --------------------------------------
  merchants: "merchants",
  upiChanges: "upiChanges",
  payments: "payments",
  /** `orders` is shared: the landing page stats strip counts real paid orders. */
  orders: "orders",
  auditLogs: "auditLogs",
  webhookDeliveries: "webhookDeliveries",
  rateLimits: "rateLimits",
  inboundTokens: "inboundTokens",
  forwardingVerifications: "forwardingVerifications",
  admins: "admins",
  bans: "bans",
  retiredInboxes: "retiredInboxes",
} as const;
