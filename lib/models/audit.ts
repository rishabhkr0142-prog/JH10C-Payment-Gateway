import "server-only";

import { after } from "next/server";
import type { Collection, WithId } from "mongodb";
import { COLLECTIONS, getDb } from "@/lib/db";
import { logEvent } from "@/lib/audit/log";
import type { AuditLogDocument, SystemRole } from "@/lib/models/gateway-types";

/**
 * Append-only audit log compatibility bridge.
 *
 * `writeAudit` delegates to `logEvent` so existing callers automatically benefit
 * from strict metadata allowlist sanitization, IP masking, and 90-day TTL.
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
  targetType?: string | null;
  targetId?: string | null;
  merchantId?: string | null;
  outcome?: "success" | "failure";
  details?: Record<string, unknown>;
  ip?: string;
  userAgent?: string | null;
}

export async function writeAudit(input: AuditInput): Promise<void> {
  await logEvent({
    actorId: input.actorId ?? input.actor,
    actorRole: input.role ?? "system",
    merchantId: input.merchantId ?? null,
    action: input.action,
    targetType: input.targetType ?? (input.merchantId ? "merchant" : null),
    targetId: input.targetId !== undefined ? input.targetId : (input.merchantId ?? null),
    outcome: input.outcome,
    ip: input.ip,
    userAgent: input.userAgent,
    meta: input.details,
  });
}

/**
 * Schedules a best-effort audit write outside the HTTP response critical path.
 * Uses Next's `after()` inside request scopes (serverless-safe background flush)
 * and falls back to an unawaited fire-and-forget call outside Next.js runtime.
 */
export function enqueueNonBlockingAudit(fn: () => Promise<void>): void {
  const safeTask = async () => {
    try {
      await fn();
    } catch {
      /* best-effort invariant: never surface post-response audit failures */
    }
  };
  try {
    after(safeTask);
  } catch {
    void safeTask();
  }
}

export function writeAuditNonBlocking(input: AuditInput): void {
  enqueueNonBlockingAudit(() => writeAudit(input));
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
