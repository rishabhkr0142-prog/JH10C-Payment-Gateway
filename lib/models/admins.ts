import "server-only";

import { ObjectId, type Collection, type Filter, type WithId } from "mongodb";
import { COLLECTIONS, getDb } from "@/lib/db";
import type { AdminDocument, AdminView } from "@/lib/models/gateway-types";

export async function adminsCollection(): Promise<Collection<AdminDocument>> {
  const db = await getDb();
  return db.collection<AdminDocument>(COLLECTIONS.admins);
}

export function toAdminView(doc: WithId<AdminDocument>): AdminView {
  return {
    id: doc._id.toHexString(),
    userId: doc.userId,
    createdBy: doc.createdBy,
    createdAt: doc.createdAt,
    disabledAt: doc.disabledAt ?? null,
    disabledBy: doc.disabledBy ?? null,
  };
}

export async function findActiveAdminByUserId(
  userId: string,
): Promise<WithId<AdminDocument> | null> {
  const trimmed = userId.trim();
  if (!trimmed) return null;
  const col = await adminsCollection();
  return col.findOne({ userId: trimmed, disabledAt: null });
}

export async function isActiveDbAdmin(userId: string): Promise<boolean> {
  const doc = await findActiveAdminByUserId(userId);
  return doc !== null;
}

export async function listAdmins(options: { includeDisabled?: boolean } = {}): Promise<AdminView[]> {
  const col = await adminsCollection();
  const filter: Filter<AdminDocument> = options.includeDisabled ? {} : { disabledAt: null };
  const docs = await col.find(filter).sort({ createdAt: -1 }).limit(200).toArray();
  return docs.map(toAdminView);
}

export type CreateAdminResult =
  | { ok: true; admin: AdminView }
  | { ok: false; reason: "ALREADY_ADMIN" };

/**
 * Grants DB admin access to a Discord userId. If a soft-disabled record
 * already exists for that userId, it is cleanly re-enabled rather than
 * colliding on the unique index.
 */
export async function createAdminRecord(input: {
  userId: string;
  createdBy: string;
}): Promise<CreateAdminResult> {
  const userId = input.userId.trim();
  const col = await adminsCollection();
  const existing = await col.findOne({ userId });
  const now = new Date().toISOString();

  if (existing) {
    if (existing.disabledAt === null || existing.disabledAt === undefined) {
      return { ok: false, reason: "ALREADY_ADMIN" };
    }
    const updated = await col.findOneAndUpdate(
      { _id: existing._id },
      {
        $set: {
          createdBy: input.createdBy.trim(),
          createdAt: now,
          disabledAt: null,
          disabledBy: null,
        },
      },
      { returnDocument: "after", includeResultMetadata: false },
    );
    if (!updated) {
      return { ok: false, reason: "ALREADY_ADMIN" };
    }
    return { ok: true, admin: toAdminView(updated) };
  }

  try {
    const doc: AdminDocument = {
      userId,
      createdBy: input.createdBy.trim(),
      createdAt: now,
      disabledAt: null,
      disabledBy: null,
    };
    const res = await col.insertOne(doc);
    return {
      ok: true,
      admin: {
        id: res.insertedId.toHexString(),
        userId: doc.userId,
        createdBy: doc.createdBy,
        createdAt: doc.createdAt,
        disabledAt: null,
        disabledBy: null,
      },
    };
  } catch (error) {
    if ((error as { code?: number })?.code === 11000) {
      return { ok: false, reason: "ALREADY_ADMIN" };
    }
    throw error;
  }
}

export type DisableAdminResult =
  | { ok: true; admin: AdminView }
  | { ok: false; reason: "NOT_FOUND" | "ALREADY_DISABLED" };

export async function findAdminByIdOrUserId(
  idOrUserId: string,
): Promise<WithId<AdminDocument> | null> {
  const trimmed = idOrUserId.trim();
  if (!trimmed) return null;
  const col = await adminsCollection();
  const filter: Filter<AdminDocument> = ObjectId.isValid(trimmed)
    ? { $or: [{ _id: new ObjectId(trimmed) }, { userId: trimmed }] }
    : { userId: trimmed };
  return col.findOne(filter);
}

export async function softDisableAdmin(input: {
  idOrUserId: string;
  disabledBy: string;
}): Promise<DisableAdminResult> {
  const existing = await findAdminByIdOrUserId(input.idOrUserId);
  if (!existing) {
    return { ok: false, reason: "NOT_FOUND" };
  }
  if (existing.disabledAt) {
    return { ok: false, reason: "ALREADY_DISABLED" };
  }

  const col = await adminsCollection();
  const now = new Date().toISOString();
  const updated = await col.findOneAndUpdate(
    { _id: existing._id, disabledAt: null },
    {
      $set: {
        disabledAt: now,
        disabledBy: input.disabledBy.trim(),
      },
    },
    { returnDocument: "after", includeResultMetadata: false },
  );

  if (!updated) {
    return { ok: false, reason: "ALREADY_DISABLED" };
  }
  return { ok: true, admin: toAdminView(updated) };
}
