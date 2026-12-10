import { NextResponse } from "next/server";
import { NO_STORE_HEADERS } from "@/lib/auth/roles";
import { runAutoDeleteCronBatch } from "@/lib/models/orders";
import { verifyCronSecretHeader } from "@/lib/orders/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/cron/cleanup-expired-orders
 *
 * Daily Vercel Cron endpoint protected by `Authorization: Bearer <CRON_SECRET>`.
 * Soft-deletes eligible expired orders (older than afterMinutes, zero submitted UTRs)
 * only for approved merchants with `autoDeleteExpired.enabled === true`.
 */
export async function GET(request: Request) {
  const authorized = verifyCronSecretHeader(
    request.headers.get("authorization"),
    process.env.CRON_SECRET,
  );
  if (!authorized) {
    return NextResponse.json(
      { error: "Unauthorized." },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const summary = await runAutoDeleteCronBatch();
    return NextResponse.json(
      {
        ok: true,
        merchantsChecked: summary.merchantsChecked,
        totalDeleted: summary.totalDeleted,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    console.error(
      "[cron/cleanup-expired-orders] Failed:",
      error instanceof Error ? error.message : "unknown",
    );
    return NextResponse.json(
      { error: "Cron cleanup failed." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
