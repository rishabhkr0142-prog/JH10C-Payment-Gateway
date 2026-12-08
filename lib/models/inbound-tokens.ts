import "server-only";

import { createHash } from "node:crypto";
import { COLLECTIONS, getDb } from "@/lib/db";
import { applyIndexSpecs } from "@/lib/db-index-specs";

interface InboundTokenDocument {
  tokenHash: string;
  createdAt: Date;
}

let ensureIndexesPromise: Promise<void> | null = null;

/**
 * Ensures unique and TTL indexes exist before inbound writes depend on them.
 * Resets cached promise on failure so transient outages recover cleanly.
 */
export async function ensureInboundIndexes(): Promise<void> {
  if (!ensureIndexesPromise) {
    ensureIndexesPromise = getDb()
      .then((db) => applyIndexSpecs(db))
      .then(() => undefined)
      .catch((error) => {
        ensureIndexesPromise = null;
        throw error;
      });
  }
  return ensureIndexesPromise;
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: number }).code === 11000
  );
}

/**
 * Records a Mailgun replay-protection token for 10 minutes (via Mongo TTL index).
 * Returns `false` if the token was already seen; throws on transient DB failures.
 */
export async function consumeInboundReplayToken(token: string): Promise<boolean> {
  await ensureInboundIndexes();

  const db = await getDb();
  const collection = db.collection<InboundTokenDocument>(COLLECTIONS.inboundTokens);
  const tokenHash = createHash("sha256").update(token, "utf8").digest("hex");

  try {
    await collection.insertOne({
      tokenHash,
      createdAt: new Date(),
    });
    return true;
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      return false;
    }
    throw error;
  }
}
