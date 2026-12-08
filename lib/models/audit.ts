import "server-only";

import type { Collection, WithId } from "mongodb";
import { COLLECTIONS, getDb } from "@/lib/db";
import type { AuditLogDocument } from "@/lib/models/gateway-types";

/**
 * Audit log.
 *
 * Writes are fire-and-forget: an audit failure must never break the request it
 * describes. Reads are limited and never expose secrets (details are chosen by
 * the caller and must be safe — this module does not sanitise them).
 */

export async function auditLogsCollection(): Promise<Collection<AuditLogDocument>> {
  const db = await getDb();
  return db.collection<AuditLogDocument>(COLLECTIONS.auditLogs);
}

export interface AuditInput {
  actor: string;
  action: string;
  merchantId?: string | null;
  details?: Record<string, unknown>;
  ip?: string;
}

export async function writeAudit(input: AuditInput): Promise<void> {
  try {
    const collection = await auditLogsCollection();
    await collection.insertOne({
      actor: input.actor.slice(0, 120),
      action: input.action.slice(0, 80),
      merchantId: input.merchantId ?? null,
      details: input.details ?? {},
      ip: (input.ip ?? "unknown").slice(0, 64),
      createdAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error("[audit] Failed to write audit log:", error);
  }
}

export async function listAuditLogs(options: {
  merchantId?: string;
  limit?: number;
} = {}): Promise<WithId<AuditLogDocument>[]> {
  const collection = await auditLogsCollection();
  const filter = options.merchantId ? { merchantId: options.merchantId } : {};
  return collection
    .find(filter)
    .sort({ createdAt: -1 })
    .limit(Math.min(options.limit ?? 50, 200))
    .toArray();
}
