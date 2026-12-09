import "server-only";

import { ObjectId, type Filter, type WithId } from "mongodb";
import { COLLECTIONS, getDb } from "@/lib/db";
import type { AuditLogDocument } from "@/lib/models/gateway-types";
import {
  AUDIT_DEFAULT_PAGE_SIZE,
  AUDIT_MAX_PAGE_SIZE,
  AUDIT_RETENTION_SECONDS,
  getActionsForGroup,
  getAdminInternalRawActions,
  inferAuditOutcome,
  maskIp,
  sanitizeActorId,
  sanitizeAuditMeta,
  shortenUserAgent,
  toSafeAuditLogView,
  type AuditActionGroup,
  type AuditActorRole,
  type AuditOutcome,
  type SafeAuditLogView,
} from "@/lib/audit/log-core";

export {
  AUDIT_DEFAULT_PAGE_SIZE,
  AUDIT_MAX_PAGE_SIZE,
  AUDIT_RETENTION_DAYS,
  AUDIT_RETENTION_SECONDS,
  type AuditActionGroup,
  type AuditActorRole,
  type AuditOutcome,
  type SafeAuditLogView,
} from "@/lib/audit/log-core";

export interface LogEventInput {
  actorId: string;
  actorRole?: AuditActorRole;
  merchantId?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  outcome?: AuditOutcome;
  ip?: string | null;
  userAgent?: string | null;
  meta?: Record<string, unknown>;
}

/**
 * Appends one sanitized, secret-free audit trail document to `auditLogs`.
 * Append-only: no update or delete path exists anywhere in this module.
 * Best-effort: failures are caught so audit logging never blocks or breaks callers.
 */
export async function logEvent(input: LogEventInput): Promise<void> {
  try {
    const db = await getDb();
    const collection = db.collection<AuditLogDocument>(COLLECTIONS.auditLogs);
    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    const expiresAt = new Date(nowDate.getTime() + AUDIT_RETENTION_SECONDS * 1000);
    const safeActor = sanitizeActorId(input.actorId);
    const safeMeta = sanitizeAuditMeta(input.meta);
    const ipMasked = maskIp(input.ip);
    const outcome = inferAuditOutcome(input.action, input.outcome);
    const safeRole: AuditActorRole = input.actorRole ?? "system";

    await collection.insertOne({
      actor: safeActor,
      actorId: safeActor,
      actorRole: safeRole,
      role: safeRole === "user" ? "merchant" : safeRole,
      action: input.action.trim().slice(0, 80),
      targetType: input.targetType ? input.targetType.trim().slice(0, 60) : null,
      targetId: input.targetId ? input.targetId.trim().slice(0, 120) : null,
      merchantId: input.merchantId ?? null,
      outcome,
      ip: ipMasked,
      ipMasked,
      userAgentShort: shortenUserAgent(input.userAgent),
      meta: safeMeta,
      details: safeMeta,
      time: nowIso,
      createdAt: nowIso,
      expiresAt,
    });
  } catch (error) {
    // Log strictly non-sensitive metadata on failure; never log meta or payloads.
    console.warn(
      `[audit/log] Failed to append action=${input.action}: ${error instanceof Error ? error.message : "unknown"}`,
    );
  }
}

export interface QueryAuditEventsOptions {
  merchantId?: string | null;
  excludeAdminInternal?: boolean;
  group?: AuditActionGroup;
  outcome?: AuditOutcome;
  fromIso?: string | null;
  toIso?: string | null;
  cursor?: string | null;
  limit?: number;
}

export interface QueryAuditEventsResult {
  items: SafeAuditLogView[];
  nextCursor: string | null;
}

export async function queryAuditEvents(
  options: QueryAuditEventsOptions,
): Promise<QueryAuditEventsResult> {
  const db = await getDb();
  const collection = db.collection<AuditLogDocument>(COLLECTIONS.auditLogs);

  const pageSize = Math.min(
    Math.max(options.limit ?? AUDIT_DEFAULT_PAGE_SIZE, 1),
    AUDIT_MAX_PAGE_SIZE,
  );

  const andClauses: Filter<AuditLogDocument>[] = [];

  if (options.merchantId) {
    andClauses.push({ merchantId: options.merchantId });
  }

  if (options.excludeAdminInternal) {
    const internalActions = getAdminInternalRawActions();
    if (internalActions.length > 0) {
      andClauses.push({ action: { $nin: internalActions } });
    }
  }

  if (options.group) {
    const actions = getActionsForGroup(options.group);
    andClauses.push({ action: { $in: actions } });
  }

  if (options.outcome) {
    if (options.outcome === "failure") {
      andClauses.push({
        $or: [
          { outcome: "failure" },
          {
            outcome: { $exists: false },
            action: { $regex: /fail|reject|blocked|locked|revoke|suspend/i },
          },
        ],
      });
    } else {
      andClauses.push({
        $or: [
          { outcome: "success" },
          {
            outcome: { $exists: false },
            action: { $not: { $regex: /fail|reject|blocked|locked|revoke|suspend/i } },
          },
        ],
      });
    }
  }

  if (options.fromIso || options.toIso) {
    const range: Record<string, string> = {};
    if (options.fromIso) range.$gte = options.fromIso;
    if (options.toIso) range.$lte = options.toIso;
    andClauses.push({ createdAt: range });
  }

  if (options.cursor && ObjectId.isValid(options.cursor)) {
    const cursorId = new ObjectId(options.cursor);
    andClauses.push({ _id: { $lt: cursorId } });
  }

  const filter: Filter<AuditLogDocument> =
    andClauses.length === 0 ? {} : andClauses.length === 1 ? andClauses[0] : { $and: andClauses };

  const docs = await collection
    .find(filter)
    .sort({ _id: -1 })
    .limit(pageSize + 1)
    .toArray();

  const hasMore = docs.length > pageSize;
  const slice = hasMore ? docs.slice(0, pageSize) : docs;
  const lastDoc = slice.at(-1) as WithId<AuditLogDocument> | undefined;

  return {
    items: slice.map(toSafeAuditLogView),
    nextCursor: hasMore && lastDoc ? lastDoc._id.toHexString() : null,
  };
}

/**
 * Fetches sanitized, read-only audit events linked to a specific order ID.
 * Append-only; excludes admin-internal actions for merchant callers.
 */
export async function listAuditEventsForOrder(options: {
  orderId: string;
  merchantId: string;
  excludeAdminInternal: boolean;
  limit?: number;
}): Promise<SafeAuditLogView[]> {
  const db = await getDb();
  const collection = db.collection<AuditLogDocument>(COLLECTIONS.auditLogs);
  const limit = Math.min(Math.max(options.limit ?? 25, 1), 50);

  const andClauses: Filter<AuditLogDocument>[] = [
    { merchantId: options.merchantId },
    {
      $or: [
        { targetId: options.orderId },
        { "meta.orderId": options.orderId },
        { "details.orderId": options.orderId },
      ],
    },
  ];

  if (options.excludeAdminInternal) {
    const internalActions = getAdminInternalRawActions();
    if (internalActions.length > 0) {
      andClauses.push({ action: { $nin: internalActions } });
    }
  }

  const docs = await collection
    .find({ $and: andClauses })
    .sort({ _id: -1 })
    .limit(limit)
    .toArray();

  return docs.map(toSafeAuditLogView);
}
