/**
 * STAGE 4 SCAFFOLD — automated UTR payment verification (501 stub).
 *
 * TODO (Stage 3/4):
 *   1. Acquire atomic lock on `order` while verifying.
 *   2. Match `submittedUtr` + exact `amountPaise` + `upiIdSnapshot` against DKIM-verified `payments`.
 *   3. Atomically mark payment `claimed` and order `paid` (setting `paidAt` and `utr`).
 *   4. Enqueue signed HMAC-SHA256 webhook delivery (`webhookDeliveries`).
 */

import { NextResponse } from "next/server";
import { log } from "@/lib/logging";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ orderId: string }> },
) {
  const { orderId } = await params;
  log.warn("api/orders/verify", `Verification attempted for ${orderId} before Stage 4`);

  return NextResponse.json(
    {
      error: "Verification is not enabled yet.",
      stage: 4,
      orderId,
    },
    { status: 501, headers: { "Cache-Control": "no-store" } },
  );
}
