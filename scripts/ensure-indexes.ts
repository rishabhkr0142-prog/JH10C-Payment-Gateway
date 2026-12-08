/**
 * Creates every MongoDB index this project needs.
 *
 *   npm run db:indexes          # reads .env.local
 *   npm run db:indexes:prod     # reads .env.production.local
 *
 * Idempotent: `createIndex` is a no-op when an identical index already exists,
 * so this is safe to run on every deploy.
 *
 * Run directly with Node 20+ (native TypeScript type stripping), same as
 * `scripts/seed.ts`. That is why this file imports with a relative `.ts` path
 * instead of the `@/` alias — `@/` only exists inside the Next.js compiler.
 *
 * What it creates (see `lib/db-index-specs.ts` for the full list):
 *   merchants            email (unique), inboxId (unique)
 *   payments             (merchantId, utr) unique, (merchantId, status, receivedAt)
 *   orders               (merchantId, externalOrderId) unique,
 *                        (merchantId, utr) unique  ← partial, only docs with a UTR
 *                        (merchantId, amountLock) unique ← partial, pending only
 *   auditLogs            createdAt, (merchantId, createdAt)
 *   webhookDeliveries    (status, nextRetryAt), (merchantId, createdAt)
 *   rateLimits           key (unique), expireAt TTL
 */

import { MongoClient } from "mongodb";
import { applyIndexSpecs } from "../lib/db-index-specs.ts";

const uri = process.env.MONGODB_URI;
const dbName = process.env.MONGODB_DB || "jh10c";

if (!uri) {
  console.error("✖ MONGODB_URI is not set. Copy .env.example → .env.local and fill it in.");
  process.exit(1);
}

async function main() {
  const client = new MongoClient(uri!, { serverSelectionTimeoutMS: 10_000 });
  await client.connect();
  console.log(`→ Connected. Creating indexes in database "${dbName}"…`);

  const db = client.db(dbName);
  const created = await applyIndexSpecs(db);

  for (const name of created) {
    console.log(`  ✓ ${name}`);
  }

  // Print what the server actually holds, so a stale index is visible.
  const collections = ["users", "reviews", "merchants", "payments", "orders", "auditLogs", "webhookDeliveries", "rateLimits"];
  for (const name of collections) {
    const indexes = await db.collection(name).indexes();
    console.log(`\n${name} (${indexes.length})`);
    for (const index of indexes) {
      const flags = [
        index.unique ? "unique" : null,
        index.partialFilterExpression ? "partial" : null,
        typeof index.expireAfterSeconds === "number" ? `ttl=${index.expireAfterSeconds}s` : null,
      ]
        .filter(Boolean)
        .join(", ");
      console.log(`  - ${index.name}${flags ? `  [${flags}]` : ""}`);
    }
  }

  await client.close();
  console.log("\n✔ Indexes ready.");
}

main().catch((error) => {
  console.error("✖ Failed to create indexes:", error);
  process.exit(1);
});
