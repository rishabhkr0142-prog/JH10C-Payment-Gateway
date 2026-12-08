import { NextResponse } from "next/server";
import { requireApiKey } from "@/lib/auth/gateway-guard";
import { log } from "@/lib/logging";

/**
 * /api/orders — STAGE 2 ORDER ENDPOINT.
 *
 * Server-side Bearer API key + merchant approval status (`approved` only;
 * rejects `suspended` and unapproved accounts with 403) runs on every POST.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NOT_IMPLEMENTED = {
  error: "Order creation is not enabled yet.",
  phase: 2,
  detail:
    "Payment verification, UTR matching and automatic delivery ship in Stage 2.",
} as const;

export async function POST(request: Request) {
  const auth = await requireApiKey(request);
  if (!auth.ok) return auth.response!;

  log.warn("api/orders", "POST called before Stage 2 was implemented");
  return NextResponse.json(NOT_IMPLEMENTED, { status: 501, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: Request) {
  const auth = await requireApiKey(request);
  if (!auth.ok) return auth.response!;

  log.warn("api/orders", "GET called before Stage 2 was implemented");
  return NextResponse.json(NOT_IMPLEMENTED, { status: 501, headers: { "Cache-Control": "no-store" } });
}
