import { NextResponse } from "next/server";
import { log, publicError } from "@/lib/logging";
import { writeAudit } from "@/lib/models/audit";
import { findAdminByIdOrUserId, softDisableAdmin } from "@/lib/models/admins";
import {
  NO_STORE_HEADERS,
  isSuperAdminId,
  requireSuperAdminStepUp,
} from "@/lib/auth/roles";
import { clientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * DELETE /api/admin/admins/[id] -> soft-disables a DB admin (super_admin + step-up).
 * Super admins defined via env cannot be disabled or removed.
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireSuperAdminStepUp(request);
  if (!guard.ok) return guard.response;

  const { id } = await params;
  const target = (id ?? "").trim();
  if (!target) {
    return NextResponse.json(
      { error: "Invalid admin id." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  if (isSuperAdminId(target)) {
    return NextResponse.json(
      { error: "Super admins cannot be removed." },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const existing = await findAdminByIdOrUserId(target);
    if (existing && isSuperAdminId(existing.userId)) {
      return NextResponse.json(
        { error: "Super admins cannot be removed." },
        { status: 403, headers: NO_STORE_HEADERS },
      );
    }

    const result = await softDisableAdmin({
      idOrUserId: target,
      disabledBy: guard.discordId,
    });

    if (!result.ok) {
      const status = result.reason === "NOT_FOUND" ? 404 : 409;
      return NextResponse.json(
        { error: result.reason === "NOT_FOUND" ? "Admin not found." : "Admin already disabled." },
        { status, headers: NO_STORE_HEADERS },
      );
    }

    await writeAudit({
      actor: guard.discordId,
      actorId: guard.discordId,
      role: "super_admin",
      action: "admin.disabled",
      targetId: result.admin.userId,
      merchantId: null,
      ip: clientIp(request),
      details: {
        adminId: result.admin.id,
        targetUserId: result.admin.userId,
      },
    });

    return NextResponse.json({ ok: true, admin: result.admin }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    log.error("admin/admins", "DELETE /api/admin/admins/[id] failed", error);
    return NextResponse.json(
      { error: publicError(error, "Could not disable admin.") },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
