import { NextResponse, after } from "next/server";
import { logEvent } from "@/lib/audit/log";
import { requireStepUp } from "@/lib/auth/gateway-guard";
import {
  MERCHANT_COOKIE_NAME,
  verifyMerchantToken,
} from "@/lib/auth/merchant-session";
import { NO_STORE_HEADERS } from "@/lib/auth/roles";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth/token";
import { bulkSoftDeleteExpiredOrders } from "@/lib/models/orders";
import { MAX_BULK_DELETE_ORDER_IDS } from "@/lib/orders/details-core";
import { clientIp } from "@/lib/rate-limit";
import { createStepTimer } from "@/lib/perf/timing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const OBJECT_ID_HEX_RE = /^[a-f0-9]{24}$/i;

function readCookieFromRequest(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

function withNoStore(res: NextResponse): NextResponse {
  res.headers.set("Cache-Control", "no-store");
  return res;
}

function enqueueNonBlockingAudit(fn: () => Promise<void>): void {
  try {
    after(fn);
  } catch {
    void fn();
  }
}

/**
 * POST /api/dashboard/orders/bulk-delete
 *
 * Soft-deletes up to 100 expired orders belonging strictly to the session merchant.
 * Uses stateless cookie token check (0 DB queries) -> single DB read inside
 * `requireStepUp`, atomic conditional `updateMany`, and non-blocking `after()` audit write.
 */
export async function POST(request: Request) {
  const timer = createStepTimer("POST /api/dashboard/orders/bulk-delete");
  // Fast stateless auth check before origin/step-up so unauthenticated callers always get 401
  // without paying a duplicate MongoDB lookup before `requireStepUp`.
  const [merchantToken, discordToken] = await Promise.all([
    verifyMerchantToken(readCookieFromRequest(request, MERCHANT_COOKIE_NAME)),
    verifySessionToken(readCookieFromRequest(request, SESSION_COOKIE_NAME)),
  ]);
  timer.mark("statelessToken");
  if (!merchantToken && !discordToken) {
    return NextResponse.json(
      { error: "Merchant account unavailable." },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  const guard = await requireStepUp(request);
  timer.mark("stepUpAndMerchantRead");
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
    timer.mark("bulkUpdate");

    const merchantId = guard.merchantId;
    const ip = clientIp(request);
    const userAgent = request.headers.get("user-agent");

    // Best-effort non-blocking audit log (runs post-response via next/server after).
    enqueueNonBlockingAudit(() =>
      logEvent({
        actorId: actor,
        actorRole: "merchant",
        merchantId,
        action: "order.bulk_deleted",
        targetType: "order",
        targetId: result.deleted[0] ?? null,
        outcome: "success",
        ip,
        userAgent,
        meta: {
          deletedCount: result.deleted.length,
          skippedCount: result.skipped.length,
          orderIds: result.deleted.slice(0, 3).join(","),
        },
      }),
    );
    timer.mark("enqueueAudit");
    timer.flush({ status: 200 });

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
