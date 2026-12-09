import { NextResponse } from "next/server";
import { log, publicError } from "@/lib/logging";
import { writeAudit } from "@/lib/models/audit";
import { createAdminRecord, listAdmins } from "@/lib/models/admins";
import {
  NO_STORE_HEADERS,
  isSuperAdminId,
  isValidDiscordUserId,
  requireSuperAdmin,
  requireSuperAdminStepUp,
} from "@/lib/auth/roles";
import { clientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET  /api/admin/admins -> list DB admins (super_admin only; never exposes OWNER_DISCORD_IDS)
 * POST /api/admin/admins -> grant DB admin role to a Discord userId (super_admin + step-up)
 */

export async function GET(request: Request) {
  const guard = await requireSuperAdmin(request);
  if (!guard.ok) return guard.response;

  try {
    const admins = await listAdmins({ includeDisabled: false });
    return NextResponse.json({ admins }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    log.error("admin/admins", "GET /api/admin/admins failed", error);
    return NextResponse.json(
      { error: publicError(error, "Could not load admins.") },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}

export async function POST(request: Request) {
  const guard = await requireSuperAdminStepUp(request);
  if (!guard.ok) return guard.response;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const rawUserId = typeof body.userId === "string" ? body.userId.trim() : "";
  if (!isValidDiscordUserId(rawUserId)) {
    return NextResponse.json(
      { error: "Enter a valid Discord user ID (15–22 digits)." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  if (isSuperAdminId(rawUserId)) {
    return NextResponse.json(
      { error: "This user is already a super admin." },
      { status: 409, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const result = await createAdminRecord({
      userId: rawUserId,
      createdBy: guard.discordId,
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: "This user is already an active admin." },
        { status: 409, headers: NO_STORE_HEADERS },
      );
    }

    await writeAudit({
      actor: guard.discordId,
      actorId: guard.discordId,
      role: "super_admin",
      action: "admin.created",
      targetId: rawUserId,
      merchantId: null,
      ip: clientIp(request),
      details: {
        adminId: result.admin.id,
        targetUserId: rawUserId,
      },
    });

    return NextResponse.json(
      { admin: result.admin },
      { status: 201, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    log.error("admin/admins", "POST /api/admin/admins failed", error);
    return NextResponse.json(
      { error: publicError(error, "Could not create admin.") },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
