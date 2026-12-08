import "server-only";

import type { Collection, WithId } from "mongodb";
import { COLLECTIONS, getDb } from "@/lib/db";
import type { UpiChangeDocument } from "@/lib/models/gateway-types";
import { readSiteSettings } from "@/lib/models/siteSettings";

export async function upiChangesCollection(): Promise<Collection<UpiChangeDocument>> {
  const db = await getDb();
  return db.collection<UpiChangeDocument>(COLLECTIONS.upiChanges);
}

/** Masks a UPI ID as first 2 chars + `***` (preserving the `@handle` if present). */
export function maskUpiId(upiId: string): string {
  const value = String(upiId ?? "").trim();
  if (!value) return "—";
  const atIndex = value.indexOf("@");
  if (atIndex === -1) {
    return `${value.slice(0, 2)}***`;
  }
  const local = value.slice(0, atIndex);
  const handle = value.slice(atIndex);
  return `${local.slice(0, 2)}***${handle}`;
}

/**
 * Cooling period before a merchant UPI change activates.
 * Precedence: env `UPI_CHANGE_COOLDOWN_HOURS` -> `siteSettings.upiChangeCooldownHours` -> 24h.
 * Set to `0` for instant activation.
 */
export async function getUpiCooldownHours(): Promise<number> {
  const rawEnv = process.env.UPI_CHANGE_COOLDOWN_HOURS;
  if (rawEnv !== undefined && rawEnv.trim() !== "") {
    const parsed = Number(rawEnv);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return Math.min(parsed, 168);
    }
  }

  try {
    const settings = (await readSiteSettings()) as { upiChangeCooldownHours?: unknown } | null;
    const rawSetting = Number(settings?.upiChangeCooldownHours);
    if (Number.isFinite(rawSetting) && rawSetting >= 0) {
      return Math.min(rawSetting, 168);
    }
  } catch {
    /* fallback to default */
  }

  return 24;
}

export async function recordUpiChange(input: UpiChangeDocument): Promise<void> {
  const collection = await upiChangesCollection();
  await collection.insertOne(input);
}

export async function listUpiChangesForMerchant(
  merchantId: string,
  limit = 20,
): Promise<Array<UpiChangeDocument & { id: string }>> {
  const collection = await upiChangesCollection();
  const docs = await collection
    .find({ merchantId })
    .sort({ changedAt: -1 })
    .limit(Math.min(limit, 100))
    .toArray();

  return docs.map((doc: WithId<UpiChangeDocument>) => ({
    id: doc._id.toString(),
    merchantId: doc.merchantId,
    oldUpi: doc.oldUpi,
    newUpi: doc.newUpi,
    changedAt: doc.changedAt,
    ip: doc.ip,
    reason: doc.reason,
  }));
}
