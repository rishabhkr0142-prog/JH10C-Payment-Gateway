import { NextResponse } from "next/server";
import { requireSameOrigin } from "@/lib/auth/api-guard";
import { NO_STORE_HEADERS, requireAdminOrSuper } from "@/lib/auth/roles";
import { log, publicError } from "@/lib/logging";
import { writeAuditNonBlocking } from "@/lib/models/audit";
import { approveMerchantAccount } from "@/lib/models/merchants";
import { clientIp } from "@/lib/rate-limit";
import { revalidatePublicSite } from "@/lib/revalidate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/admin/merchants/[id]/grant-access
 *
 * Approves a pending/rejected merchant request. Allowed for both `admin` and `super_admin`.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const origin = requireSameOrigin(request);
  if (!origin.ok) return origin.response!;

  const guard = await requireAdminOrSuper(request);
  if (!guard.ok) return guard.response;

  const { id } = await params;
  let note = "";
  try {
    const body = (await request.json().catch(() => ({}))) as { note?: unknown };
    if (typeof body.note === "string") {
      note = body.note.trim().slice(0, 300);
    }
  } catch {
    note = "";
  }

  try {
    const result = await approveMerchantAccount(id, {
      adminDiscordId: guard.discordId,
      note,
    });

    if (!result.ok) {
      const status = result.code === "NOT_FOUND" ? 404 : 409;
      return NextResponse.json(
        { error: result.message },
        { status, headers: NO_STORE_HEADERS },
      );
    }

    writeAuditNonBlocking({
      actor: guard.discordId,
      actorId: guard.discordId,
      role: guard.role,
      action: "merchant.grant_access",
      targetId: id,
      merchantId: id,
      ip: clientIp(request),
      details: {
        previousStatus: result.previousStatus,
        nextStatus: result.merchant.status,
        note,
      },
    });

    revalidatePublicSite();
    return NextResponse.json(
      { ok: true, merchant: result.merchant, previousStatus: result.previousStatus },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    log.error("admin/merchants/grant-access", "Failed to grant merchant access", error);
    return NextResponse.json(
      { error: publicError(error, "Could not grant merchant access.") },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
