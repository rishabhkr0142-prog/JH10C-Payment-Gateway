import { NextResponse } from "next/server";
import { NO_STORE_HEADERS, requireSuperAdminStepUp } from "@/lib/auth/roles";
import { log, publicError } from "@/lib/logging";
import { writeAuditNonBlocking } from "@/lib/models/audit";
import { softDeleteMerchantAccount } from "@/lib/models/merchants";
import { clientIp } from "@/lib/rate-limit";
import { revalidatePublicSite } from "@/lib/revalidate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * DELETE /api/admin/merchants/[id]
 *
 * Soft-deletes a merchant account. Strictly `super_admin` + TOTP step-up.
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireSuperAdminStepUp(request);
  if (!guard.ok) return guard.response;

  const { id } = await params;
  let note = "";
  try {
    const body = (await request.json().catch(() => ({}))) as { note?: unknown };
    if (typeof body.note === "string") {
      note = body.note.trim().slice(0, 400);
    }
  } catch {
    note = "";
  }

  try {
    const result = await softDeleteMerchantAccount(id, {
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
      role: "super_admin",
      action: "merchant.delete",
      targetId: id,
      merchantId: id,
      ip: clientIp(request),
      details: {
        expiredOrders: result.expiredOrders,
        note,
      },
    });

    revalidatePublicSite();
    return NextResponse.json(
      {
        ok: true,
        merchant: result.merchant,
        expiredOrders: result.expiredOrders,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    log.error("admin/merchants/delete", "Failed to soft delete merchant", error);
    return NextResponse.json(
      { error: publicError(error, "Could not soft delete merchant.") },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
