import { NextResponse, after } from "next/server";
import { sanitizeCheckoutStoreName } from "@/lib/checkout/display";
import { requireApiKey } from "@/lib/auth/gateway-guard";
import { log, publicError } from "@/lib/logging";
import { writeAudit } from "@/lib/models/audit";
import { merchantIdString } from "@/lib/models/merchants";
import {
  expireOrderIfDue,
  findOrderByExternalId,
  insertOrderWithSnapshot,
  maybeRunThrottledAutoDeleteForMerchant,
} from "@/lib/models/orders";
import { ORDER_EXPIRY_MS } from "@/lib/orders/constants";
import { clientIp, rateLimitAll } from "@/lib/rate-limit";
import {
  RATE_LIMITS,
  createOrderKeyIp,
  createOrderKeyMerchant,
} from "@/lib/rate-limit-policy";
import { absoluteUrl } from "@/lib/utils";
import { validateCreateOrder } from "@/lib/validation-gateway";

/**
 * POST /api/orders
 *
 * Creates a UPI checkout order (5-minute expiry) or returns the existing
 * idempotent order (`200`) when `externalOrderId` matches with identical amount.
 * Requires Bearer API key belonging to an `"approved"` merchant.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function formatOrderCreatedPayload(order: {
  _id: { toString(): string };
  externalOrderId: string;
  amountPaise: number;
  status: string;
  expiresAt: string;
}) {
  const orderId = order._id.toString();
  return {
    orderId,
    externalOrderId: order.externalOrderId,
    amountPaise: order.amountPaise,
    status: order.status,
    expiresAt: order.expiresAt,
    checkoutUrl: absoluteUrl(`/pay/${orderId}`),
  };
}

export async function POST(request: Request) {
  const auth = await requireApiKey(request);
  if (!auth.ok || !auth.merchant) return auth.response!;

  const merchant = auth.merchant;
  const merchantId = merchantIdString(merchant);
  const ip = clientIp(request);

  const limit = await rateLimitAll([
    { key: createOrderKeyMerchant(merchantId), ...RATE_LIMITS.createOrder.perMerchant },
    { key: createOrderKeyIp(ip), ...RATE_LIMITS.createOrder.perIp },
  ]);

  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many order requests. Please slow down." },
      {
        status: 429,
        headers: {
          ...NO_STORE,
          "Retry-After": String(limit.retryAfterSeconds),
        },
      },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400, headers: NO_STORE });
  }

  const parsed = validateCreateOrder(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400, headers: NO_STORE });
  }

  const {
    amountPaise,
    externalOrderId,
    returnUrl,
    customerNote,
    description,
    items,
  } = parsed.value;

  try {
    // Idempotency check before insertion
    const existing = await findOrderByExternalId(merchantId, externalOrderId);
    if (existing) {
      const fresh = await expireOrderIfDue(existing);
      if (fresh.amountPaise !== amountPaise) {
        return NextResponse.json(
          { error: "externalOrderId already exists with a different amount." },
          { status: 409, headers: NO_STORE },
        );
      }
      return NextResponse.json(formatOrderCreatedPayload(fresh), {
        status: 200,
        headers: NO_STORE,
      });
    }

    const nowDate = new Date();
    const createdAt = nowDate.toISOString();
    const expiresAt = new Date(nowDate.getTime() + ORDER_EXPIRY_MS).toISOString();
    const merchantNameSnapshot = sanitizeCheckoutStoreName(
      [merchant.branding?.name, merchant.businessName, merchant.discordUsername],
      "Verified Store",
    );

    const created = await insertOrderWithSnapshot({
      merchantId,
      externalOrderId,
      upiIdSnapshot: merchant.upiId,
      merchantNameSnapshot,
      amountPaise,
      baseAmountPaise: amountPaise,
      amountLock: null,
      status: "pending",
      expiresAt,
      createdAt,
      paidAt: null,
      utr: null,
      submittedUtr: null,
      utrSubmittedAt: null,
      utrSubmissionsCount: 0,
      returnUrl,
      customerNote,
      description,
      items,
      paymentId: null,
      metadata: {},
      testMode: merchant.mode === "test",
    });

    const orderId = created._id.toString();

    await writeAudit({
      actor: merchantId,
      action: "order.created",
      merchantId,
      details: { orderId },
      ip,
    });

    try {
      after(async () => {
        try {
          await maybeRunThrottledAutoDeleteForMerchant({
            merchant,
            source: "create_order",
          });
        } catch {
          /* best-effort throttled cleanup */
        }
      });
    } catch {
      /* ignore outside Next request context */
    }

    return NextResponse.json(formatOrderCreatedPayload(created), {
      status: 201,
      headers: NO_STORE,
    });
  } catch (error) {
    // Handle concurrent duplicate creation hitting unique index (11000)
    if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) {
      const existing = await findOrderByExternalId(merchantId, externalOrderId);
      if (existing) {
        const fresh = await expireOrderIfDue(existing);
        if (fresh.amountPaise !== amountPaise) {
          return NextResponse.json(
            { error: "externalOrderId already exists with a different amount." },
            { status: 409, headers: NO_STORE },
          );
        }
        return NextResponse.json(formatOrderCreatedPayload(fresh), {
          status: 200,
          headers: NO_STORE,
        });
      }
      return NextResponse.json(
        { error: "Duplicate order conflict." },
        { status: 409, headers: NO_STORE },
      );
    }

    log.error("api/orders", "Order creation failed", error);
    return NextResponse.json({ error: publicError(error) }, { status: 500, headers: NO_STORE });
  }
}
