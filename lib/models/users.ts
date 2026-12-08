import "server-only";

import type { ObjectId } from "mongodb";
import { COLLECTIONS, getDb } from "@/lib/db";

/**
 * Discord-authenticated users collection.
 *
 * `discordId` has a unique index (see `lib/db-index-specs.ts`).
 * Admin/owner status is NOT persisted as an authoritative privilege flag here;
 * it is resolved on the server from `OWNER_DISCORD_IDS` on every request.
 */

export interface UserDocument {
  _id?: ObjectId;
  discordId: string;
  username: string;
  avatar: string | null;
  createdAt: Date;
  lastLoginAt: Date;
}

export async function upsertDiscordUser(input: {
  discordId: string;
  username: string;
  avatar: string | null;
}): Promise<UserDocument | null> {
  const db = await getDb();
  const now = new Date();

  return db.collection<UserDocument>(COLLECTIONS.users).findOneAndUpdate(
    { discordId: input.discordId },
    {
      $set: {
        username: input.username,
        avatar: input.avatar,
        lastLoginAt: now,
      },
      $setOnInsert: {
        discordId: input.discordId,
        createdAt: now,
      },
    },
    { upsert: true, returnDocument: "after", includeResultMetadata: false },
  );
}
