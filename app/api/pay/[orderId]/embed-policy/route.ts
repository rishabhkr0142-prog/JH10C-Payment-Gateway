import { NextResponse } from "next/server";
import { buildCheckoutFramingPolicy } from "@/lib/checkout/embed-policy";
import { findMerchantById } from "@/lib/models/merchants";
import { findOrderById } from "@/lib/models/orders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * GET /api/pay/[orderId]/embed-policy
 *
 * Node-runtime helper queried by Edge middleware to resolve the exact per-order
 * merchant CSP `frame-ancestors` policy for `/pay/[orderId]?embed=1`.
 * Fails closed (`frame-ancestors 'none'`) when the order, merchant, or origin is missing/invalid.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ orderId: string }> },
) {
  const { orderId } = await params;
  const reqUrl = new URL(request.url);
  const requestedOrigin = reqUrl.searchParams.get("origin");
  const refererHeader = request.headers.get("x-embed-referer") ?? request.headers.get("referer");
  const selfOrigin = process.env.NEXT_PUBLIC_SITE_URL || reqUrl.origin;

  try {
    const order = await findOrderById(orderId);
    if (!order) {
      const deny = buildCheckoutFramingPolicy({
        isEmbed: false,
        allowedOrigins: [],
      });
      return NextResponse.json(deny, { headers: NO_STORE });
    }

    const merchant = await findMerchantById(order.merchantId);
    const policy = buildCheckoutFramingPolicy({
      isEmbed: true,
      allowedOrigins: merchant?.allowedOrigins ?? [],
      requestedParentOrigin: requestedOrigin,
      refererHeader,
      selfOrigin,
    });

    return NextResponse.json(
      {
        embedAllowed: policy.embedAllowed,
        cspHeader: policy.cspHeader,
        xFrameOptionsHeader: policy.xFrameOptionsHeader,
      },
      { headers: NO_STORE },
    );
  } catch {
    const deny = buildCheckoutFramingPolicy({
      isEmbed: false,
      allowedOrigins: [],
    });
    return NextResponse.json(deny, { headers: NO_STORE });
  }
}
