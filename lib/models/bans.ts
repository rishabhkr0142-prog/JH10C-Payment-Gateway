import "server-only";

import type { Collection, WithId } from "mongodb";
import { buildBanDisplayHint, hashBanIdentity } from "@/lib/auth/ban-crypto";
import { isSyntheticOAuthEmail } from "@/lib/auth/google";
import { isSuperAdminId } from "@/lib/auth/role-core";
import { COLLECTIONS, getDb } from "@/lib/db";
import type {
  AdminBanView,
  BanDocument,
  BanIdentityType,
  MerchantStatus,
} from "@/lib/models/gateway-types";

export class BannedIdentityError extends Error {
  public readonly reason: string;
  constructor(reason = "") {
    super("This account is banned. Contact support.");
    this.name = "BannedIdentityError";
    this.reason = reason;
  }
}

export async function bansCollection(): Promise<Collection<BanDocument>> {
  const db = await getDb();
  return db.collection<BanDocument>(COLLECTIONS.bans);
}

export function toAdminBanView(doc: WithId<BanDocument>): AdminBanView {
  return {
    id: doc._id.toString(),
    identityType: doc.identityType,
    displayHint: doc.displayHint,
    reason: doc.reason,
    bannedBy: doc.bannedBy,
    bannedAt: doc.bannedAt,
    merchantId: doc.merchantId ?? null,
    previousStatus: doc.previousStatus ?? null,
  };
}

/**
 * Computes hashed identifiers for any subset of login credentials.
 * Never returns raw identifiers; skips synthetic `@oauth.internal` placeholders
 * and skips `super_admin` Discord IDs (which can never be banned).
 */
export function buildBanHashList(input: {
  discordId?: string | null;
  googleSub?: string | null;
  email?: string | null;
}): string[] {
  const hashes: string[] = [];
  const cleanDiscord = (input.discordId ?? "").trim();
  if (cleanDiscord && !isSuperAdminId(cleanDiscord)) {
    hashes.push(hashBanIdentity("discord", cleanDiscord));
  }
  const cleanGoogleSub = (input.googleSub ?? "").trim();
  if (cleanGoogleSub) {
    hashes.push(hashBanIdentity("google", cleanGoogleSub));
  }
  const cleanEmail = (input.email ?? "").trim().toLowerCase();
  if (cleanEmail && !isSyntheticOAuthEmail(cleanEmail)) {
    hashes.push(hashBanIdentity("email", cleanEmail));
  }
  return Array.from(new Set(hashes));
}

export async function findActiveBan(input: {
  discordId?: string | null;
  googleSub?: string | null;
  email?: string | null;
}): Promise<AdminBanView | null> {
  const cleanDiscord = (input.discordId ?? "").trim();
  // Fail-safe guard: super admins cannot be locked out via ban records.
  if (cleanDiscord && isSuperAdminId(cleanDiscord)) {
    return null;
  }

  const hashes = buildBanHashList(input);
  if (hashes.length === 0) return null;

  const collection = await bansCollection();
  const doc = await collection.findOne({ identityHash: { $in: hashes } });
  return doc ? toAdminBanView(doc as WithId<BanDocument>) : null;
}

export interface BanIdentityCandidate {
  identityType: BanIdentityType;
  rawValue: string;
  readableLabel?: string | null;
}

export async function insertBanEntries(options: {
  merchantId: string | null;
  previousStatus: MerchantStatus | null;
  reason: string;
  bannedBy: string;
  bannedAt: string;
  identities: BanIdentityCandidate[];
}): Promise<number> {
  const collection = await bansCollection();
  let written = 0;

  for (const candidate of options.identities) {
    const raw = candidate.rawValue.trim();
    if (!raw) continue;
    if (candidate.identityType === "discord" && isSuperAdminId(raw)) continue;
    if (candidate.identityType === "email" && isSyntheticOAuthEmail(raw)) continue;

    const identityHash = hashBanIdentity(candidate.identityType, raw);
    const displayHint = buildBanDisplayHint(
      candidate.identityType,
      raw,
      candidate.readableLabel,
    );

    await collection.updateOne(
      { identityHash },
      {
        $set: {
          identityType: candidate.identityType,
          displayHint,
          reason: options.reason,
          bannedBy: options.bannedBy,
          bannedAt: options.bannedAt,
          merchantId: options.merchantId,
          previousStatus: options.previousStatus,
        },
        $setOnInsert: {
          identityHash,
        },
      },
      { upsert: true },
    );
    written += 1;
  }

  return written;
}

export async function removeBansForMerchant(
  merchantId: string,
  extraHashes: string[] = [],
): Promise<number> {
  const collection = await bansCollection();
  const conditions: Record<string, unknown>[] = [{ merchantId }];
  if (extraHashes.length > 0) {
    conditions.push({ identityHash: { $in: extraHashes } });
  }
  const res = await collection.deleteMany({ $or: conditions });
  return res.deletedCount;
}

export async function removeBanEntryById(banId: string): Promise<{
  ok: boolean;
  merchantId: string | null;
  previousStatus: MerchantStatus | null;
  removedCount: number;
}> {
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(banId)) {
    return { ok: false, merchantId: null, previousStatus: null, removedCount: 0 };
  }

  const collection = await bansCollection();
  const existing = await collection.findOne({ _id: new ObjectId(banId) });
  if (!existing) {
    return { ok: false, merchantId: null, previousStatus: null, removedCount: 0 };
  }

  if (existing.merchantId) {
    const res = await collection.deleteMany({ merchantId: existing.merchantId });
    return {
      ok: true,
      merchantId: existing.merchantId,
      previousStatus: existing.previousStatus ?? null,
      removedCount: res.deletedCount,
    };
  }

  const res = await collection.deleteOne({ _id: new ObjectId(banId) });
  return {
    ok: res.deletedCount > 0,
    merchantId: null,
    previousStatus: existing.previousStatus ?? null,
    removedCount: res.deletedCount,
  };
}

export async function listActiveBans(limit = 50): Promise<AdminBanView[]> {
  const collection = await bansCollection();
  const docs = await collection
    .find({})
    .sort({ bannedAt: -1 })
    .limit(limit)
    .toArray();
  return docs.map((d) => toAdminBanView(d as WithId<BanDocument>));
}
