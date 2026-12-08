import { NextResponse } from "next/server";
import { log } from "@/lib/logging";

/**
 * /api/orders — PHASE 2 SCAFFOLD.
 *
 * Phase 1 wires nothing here on purpose: creating an order requires a signed-in
 * customer, a verified UPI reference, and a delivery pipeline. The route exists
 * so the folder layout, error contract and response shape are already settled.
 *
 * Phase 2 implementation sketch:
 *
 *   POST   create a pending order from { productSlug, planLabel, email }
 *          → validate against `listProducts()`
 *          → insert with a short human reference (e.g. JH-7F3K2)
 *          → return { reference, amount }  (never return upiId here)
 *
 *   GET    ?reference=JH-...  → status of one order for the signed-in customer
 *          → 401 when the session does not own the order
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NOT_IMPLEMENTED = {
  error: "Order creation is not enabled yet.",
  phase: 2,
  detail:
    "Payment verification, UTR matching and automatic delivery ship in Phase 2. Until then, orders are handled manually over Discord or WhatsApp.",
} as const;

export async function POST() {
  log.warn("api/orders", "POST called before Phase 2 was implemented");
  return NextResponse.json(NOT_IMPLEMENTED, { status: 501, headers: { "Cache-Control": "no-store" } });
}

export async function GET() {
  log.warn("api/orders", "GET called before Phase 2 was implemented");
  return NextResponse.json(NOT_IMPLEMENTED, { status: 501, headers: { "Cache-Control": "no-store" } });
}
