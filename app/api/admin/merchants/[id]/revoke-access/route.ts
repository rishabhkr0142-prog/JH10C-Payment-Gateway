import { NextResponse } from "next/server";
import { NO_STORE_HEADERS, requireSuperAdminStepUp } from "@/lib/auth/roles";
import { log, publicError } from "@/lib/logging";
import { writeAudit } from "@/lib/models/audit";
import { suspendMerchantAccount } from "@/lib/models/merchants";
import { clientIp } from "@/lib/rate-limit";
import { revalidatePublicSite } from "@/lib/revalidate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/admin/merchants/[id]/revoke-access
 *
 * Suspends/revokes an approved merchant's access. Strictly `super_admin` + TOTP step-up.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireSuperAdminStepUp(request);
  if (!guard.ok) return guard.response;

  const { id } = await params;
  let note = "Access revoked by super admin.";
  try {
    const body = (await request.json().catch(() => ({}))) as { note?: unknown };
    if (typeof body.note === "string" && body.note.trim()) {
      note = body.note.trim().slice(0, 300);
    }
  } catch {
    // Keep default note when request body is empty.
  }

  try {
    const result = await suspendMerchantAccount(id, {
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

    await writeAudit({
      actor: guard.discordId,
      actorId: guard.discordId,
      role: "super_admin",
      action: "merchant.revoke_access",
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
      { ok: true, merchant: result.merchant },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    log.error("admin/merchants/revoke-access", "Failed to revoke merchant access", error);
    return NextResponse.json(
      { error: publicError(error, "Could not revoke merchant access.") },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
