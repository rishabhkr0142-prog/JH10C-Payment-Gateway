/**
 * Minimal bootstrap script — run with `npm run seed`.
 *
 * Ensures the `siteSettings` global document exists with honest defaults
 * (never overwrites an existing document and never seeds fake products,
 * fake testimonials, or baseline stats) and creates every DB index.
 */

import { MongoClient } from "mongodb";
import { defaultSettings } from "../lib/defaults.ts";
import { applyIndexSpecs } from "../lib/db-index-specs.ts";
import type { SiteSettingsDocument } from "../lib/models/siteSettings.ts";

const uri = process.env.MONGODB_URI;
const dbName = process.env.MONGODB_DB || "jh10c";

if (!uri) {
  console.error("✖ MONGODB_URI is not set. Copy .env.example → .env.local and fill it in.");
  process.exit(1);
}

async function main() {
  const client = new MongoClient(uri!, { serverSelectionTimeoutMS: 10_000 });

  try {
    await client.connect();
    const db = client.db(dbName);
    console.log(`→ Connected to database "${dbName}"`);

    const settings = defaultSettings();
    const now = new Date().toISOString();

    const settingsDoc: SiteSettingsDocument = {
      ...settings,
      key: "global",
      updatedAt: now,
    };

    const settingsResult = await db
      .collection<SiteSettingsDocument>("siteSettings")
      .updateOne({ key: "global" }, { $setOnInsert: settingsDoc }, { upsert: true });

    console.log(
      settingsResult.upsertedCount
        ? "✓ siteSettings initialized with honest defaults"
        : "✓ siteSettings already exists (left untouched)",
    );

    const createdIndexes = await applyIndexSpecs(db);
    console.log(`✓ ${createdIndexes.length} index specs ensured`);

    console.log("\nDone. Start the app with `npm run dev` and open http://localhost:3000");
  } catch (error) {
    console.error("✖ Seed failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  } finally {
    await client.close();
  }
}

void main();
