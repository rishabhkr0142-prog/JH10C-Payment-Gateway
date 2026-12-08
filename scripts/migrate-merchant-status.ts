/**
 * Idempotent migration script: sets `status: "approved"` on legacy merchants
 * created before the admin-approval flow, backfills missing request metadata,
 * and applies the updated `merchants` indexes (including partial unique
 * `discordId` and `inboxId` indexes).
 *
 *   npm run migrate:merchant-status          # reads .env.local
 *   npm run migrate:merchant-status:prod     # reads .env.production.local
 *
 * Safe to run multiple times — already-classified accounts are never touched.
 */

import { MongoClient } from "mongodb";
import { applyIndexSpecs } from "../lib/db-index-specs.ts";

const uri = process.env.MONGODB_URI;
const dbName = process.env.MONGODB_DB || "jh10c";

if (!uri) {
  console.error("✖ MONGODB_URI is not set. Set it in .env.local or .env.production.local.");
  process.exit(1);
}

async function main() {
  const client = new MongoClient(uri!, { serverSelectionTimeoutMS: 10_000 });
  await client.connect();
  const db = client.db(dbName);
  const collection = db.collection("merchants");

  console.log(`→ Connected to database "${dbName}". Scanning legacy merchants…`);

  const legacyDocs = await collection
    .find({
      $or: [
        { status: { $exists: false } },
        { status: null },
        { status: "" },
      ],
    })
    .project({
      _id: 1,
      createdAt: 1,
      requestedAt: 1,
      reviewedAt: 1,
      reviewedBy: 1,
      reviewNote: 1,
      businessName: 1,
      requestReason: 1,
      discordId: 1,
      discordUsername: 1,
      branding: 1,
    })
    .toArray();

  const now = new Date().toISOString();
  let migrated = 0;

  for (const doc of legacyDocs) {
    const fallbackName =
      typeof doc.businessName === "string" && doc.businessName.trim()
        ? doc.businessName.trim()
        : typeof doc.branding?.name === "string"
          ? doc.branding.name
          : "";

    await collection.updateOne(
      { _id: doc._id },
      {
        $set: {
          status: "approved",
          requestedAt: doc.requestedAt || doc.createdAt || now,
          reviewedAt: doc.reviewedAt ?? doc.createdAt ?? now,
          reviewedBy: doc.reviewedBy ?? "migration",
          reviewNote: doc.reviewNote ?? "",
          businessName: fallbackName,
          requestReason: doc.requestReason ?? "",
          discordId: doc.discordId ?? null,
          discordUsername: doc.discordUsername ?? "",
          updatedAt: now,
        },
      },
    );
    migrated += 1;
  }

  console.log(`  ✓ Migrated ${migrated} legacy merchant account(s) to status="approved".`);

  const indexes = await applyIndexSpecs(db);
  console.log(`  ✓ Verified ${indexes.length} index definitions (including partial unique discordId & inboxId).`);

  await client.close();
  console.log("✔ Migration finished cleanly.");
}

main().catch((error) => {
  console.error("✖ Migration failed:", error);
  process.exit(1);
});
