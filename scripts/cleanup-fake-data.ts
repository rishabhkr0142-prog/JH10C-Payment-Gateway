/**
 * Database cleanup script — run with `npm run cleanup:fake`.
 *
 * Deletes all documents in `products`, removes `testimonials` and `stats`
 * baselines from `siteSettings`, and resets the sample announcement bar.
 * Asks for explicit `YES` confirmation before writing and is idempotent.
 */

import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { MongoClient } from "mongodb";

const uri = process.env.MONGODB_URI;
const dbName = process.env.MONGODB_DB || "jh10c";

if (!uri) {
  console.error("✖ MONGODB_URI is not set. Check your .env.local / .env file.");
  process.exit(1);
}

async function main() {
  const client = new MongoClient(uri!, { serverSelectionTimeoutMS: 10_000 });

  try {
    await client.connect();
    const db = client.db(dbName);
    console.log(`→ Connected to database "${dbName}"`);

    const productsCount = await db.collection("products").countDocuments({});
    const settingsDoc = await db.collection("siteSettings").findOne({ key: "global" });

    const hasTestimonials = Array.isArray(settingsDoc?.testimonials) || "testimonials" in (settingsDoc ?? {});
    const hasStats = "stats" in (settingsDoc ?? {});
    const announcementText = String(settingsDoc?.announcementBar?.text ?? "");
    const hasAnnouncement = Boolean(settingsDoc?.announcementBar?.enabled || announcementText.trim());

    console.log("\nPlanned cleanup:");
    console.log(`  - products collection: ${productsCount} document(s) will be deleted`);
    console.log(`  - siteSettings.testimonials: ${hasTestimonials ? "present (will be unset)" : "already absent"}`);
    console.log(`  - siteSettings.stats baselines: ${hasStats ? "present (will be unset)" : "already absent"}`);
    console.log(
      `  - siteSettings.announcementBar: ${
        hasAnnouncement ? `currently "${announcementText || "(enabled)"}" (will be disabled & cleared)` : "already off"
      }`,
    );

    const rl = createInterface({ input, output });
    const answer = await rl.question("\nType YES to confirm cleanup: ");
    rl.close();

    if (answer.trim() !== "YES") {
      console.log("Aborted. Nothing was modified.");
      return;
    }

    const deleteResult = await db.collection("products").deleteMany({});
    const settingsResult = await db.collection("siteSettings").updateOne(
      { key: "global" },
      {
        $unset: { testimonials: "", stats: "" },
        $set: {
          announcementBar: { enabled: false, text: "", href: "" },
          updatedAt: new Date().toISOString(),
        },
      },
    );

    console.log("\nCleanup complete:");
    console.log(`  ✓ Deleted ${deleteResult.deletedCount} product document(s)`);
    console.log(
      `  ✓ Updated siteSettings (matched=${settingsResult.matchedCount}, modified=${settingsResult.modifiedCount})`,
    );
  } catch (error) {
    console.error("✖ Cleanup failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  } finally {
    await client.close();
  }
}

void main();
