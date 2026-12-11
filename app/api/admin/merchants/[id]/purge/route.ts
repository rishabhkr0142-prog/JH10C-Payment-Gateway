import { NextResponse } from "next/server";
import { NO_STORE_HEADERS, requireSuperAdminStepUp } from "@/lib/auth/roles";

/**
 * POST /api/admin/merchants/[id]/purge
 *
 * Legacy two-step purge has been replaced by single-step Delete (`POST
 * /api/admin/merchants/[id]/delete`), which clears all merchant data in one
 * action while keeping `auditLogs` and `bans`.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const guard = await requireSuperAdminStepUp(request);
  if (!guard.ok) return guard.response;

  return NextResponse.json(
    {
      ok: false,
      error: "Separate purge has been removed. Use Delete (clear all data) instead.",
    },
    { status: 410, headers: NO_STORE_HEADERS },
  );
}
