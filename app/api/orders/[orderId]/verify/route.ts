/**
 * PHASE 2 SCAFFOLD — payment verification.
 *
 * Deliberately empty of logic. The file exists so that Phase 2 has a named
 * home for the UPI webhook/verification handler:
 *
 *   POST /api/orders/[orderId]/verify
 *     body: { utr: string }
 *     1. lock the order (verificationLockedAt) to avoid double-processing
 *     2. match `utr` + `amount` against the bank statement / payment provider
 *     3. on match  → status "paid" → generate key → status "delivered"
 *                  → push to Discord → revalidateOrder(reference)
 *     4. on miss   → status stays "awaiting_payment", return a retry hint
 *
 * The route already returns the correct shape and status codes so the client
 * polling code in `/pay/[orderId]` can be written against it today.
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
  log.warn("api/orders/verify", `Verification attempted for ${orderId} before Phase 2`);

  return NextResponse.json(
    {
      error: "Verification is not enabled yet.",
      phase: 2,
      orderId,
    },
    { status: 501, headers: { "Cache-Control": "no-store" } },
  );
}
