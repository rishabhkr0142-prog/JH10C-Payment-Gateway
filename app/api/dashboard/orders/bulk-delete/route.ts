import { NextResponse } from "next/server";
import { logEvent } from "@/lib/audit/log";
import { requireMerchantCookie, requireStepUp } from "@/lib/auth/gateway-guard";
import { NO_STORE_HEADERS } from "@/lib/auth/roles";
import { bulkSoftDeleteExpiredOrders } from "@/lib/models/orders";
import { MAX_BULK_DELETE_ORDER_IDS } from "@/lib/orders/details-core";
import { clientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const OBJECT_ID_HEX_RE = /^[a-f0-9]{24}$/i;

function withNoStore(res: NextResponse): NextResponse {
  res.headers.set("Cache-Control", "no-store");
  return res;
}

/**
 * POST /api/dashboard/orders/bulk-delete
 *
 * Soft-deletes up to 100 expired orders belonging strictly to the session merchant.
 * Requires TOTP step-up verification, re-validates every ID atomically on the server
 * (`{ _id in ids, merchantId, status: "expired", deletedAt: null }`), and emits one
 * `order.bulk_deleted` audit log entry. Paid and pending orders are never deleted.
 */
export async function POST(request: Request) {
  // Verify authentication first so unauthenticated callers receive 401 consistently.
  const authCheck = await requireMerchantCookie(request);
  if (!authCheck.ok) {
    return withNoStore(authCheck.response!);
  }

  const guard = await requireStepUp(request);
  if (!guard.ok || !guard.merchant || !guard.merchantId) {
    return withNoStore(guard.response!);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const record = body as Record<string, unknown>;
  const rawIds = record.orderIds;
  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    return NextResponse.json(
      { error: "Provide at least one expired order ID." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  if (rawIds.length > MAX_BULK_DELETE_ORDER_IDS) {
    return NextResponse.json(
      { error: `You can delete at most ${MAX_BULK_DELETE_ORDER_IDS} orders per request.` },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const orderIds: string[] = [];
  for (const rawId of rawIds) {
    if (typeof rawId !== "string" || !OBJECT_ID_HEX_RE.test(rawId.trim())) {
      return NextResponse.json(
        { error: "One or more order IDs are invalid." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    orderIds.push(rawId.trim());
  }

  try {
    const actor = guard.merchant.discordId ?? guard.merchant.email;
    const result = await bulkSoftDeleteExpiredOrders({
      orderIds,
      merchantId: guard.merchantId,
      deletedBy: actor,
    });

    await logEvent({
      actorId: actor,
      actorRole: "merchant",
      merchantId: guard.merchantId,
      action: "order.bulk_deleted",
      targetType: "order",
      targetId: result.deleted[0] ?? null,
      outcome: "success",
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent"),
      meta: {
        deletedCount: result.deleted.length,
        skippedCount: result.skipped.length,
        orderIds: result.deleted.slice(0, 3).join(","),
      },
    });

    return NextResponse.json(
      {
        ok: true,
        deleted: result.deleted,
        skipped: result.skipped,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    console.error(
      "[dashboard/orders/bulk-delete] Failed:",
      error instanceof Error ? error.message : "unknown",
    );
    return NextResponse.json(
      { error: "Could not delete selected expired orders." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
