import "server-only";

import type { Collection, WithId } from "mongodb";
import { COLLECTIONS, getDb } from "@/lib/db";
import type { AuditLogDocument, SystemRole } from "@/lib/models/gateway-types";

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
  actorId?: string;
  role?: SystemRole | "user" | "system";
  action: string;
  targetId?: string | null;
  merchantId?: string | null;
  details?: Record<string, unknown>;
  ip?: string;
}

export async function writeAudit(input: AuditInput): Promise<void> {
  try {
    const collection = await auditLogsCollection();
    const now = new Date().toISOString();
    await collection.insertOne({
      actor: input.actor.slice(0, 120),
      actorId: (input.actorId ?? input.actor).slice(0, 120),
      ...(input.role ? { role: input.role } : {}),
      action: input.action.slice(0, 80),
      targetId: input.targetId !== undefined ? input.targetId : (input.merchantId ?? null),
      merchantId: input.merchantId ?? null,
      details: input.details ?? {},
      ip: (input.ip ?? "unknown").slice(0, 64),
      time: now,
      createdAt: now,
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
