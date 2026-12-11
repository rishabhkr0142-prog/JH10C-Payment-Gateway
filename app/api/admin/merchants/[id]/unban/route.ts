import { NextResponse } from "next/server";
import { logEvent } from "@/lib/audit/log";
import { NO_STORE_HEADERS, requireSuperAdminStepUp } from "@/lib/auth/roles";
import { log, publicError } from "@/lib/logging";
import { unbanMerchantAccount } from "@/lib/models/merchants";
import { clientIp } from "@/lib/rate-limit";
import { revalidatePublicSite } from "@/lib/revalidate";

/**
 * POST /api/admin/merchants/[id]/unban
 *
 * Super-admin + TOTP step-up only. Removes ban entries for a merchant ID (or
 * for a deleted-merchant orphan ban record ID when `isBanRecordId: true`),
 * and restores the merchant status to `banPreviousStatus` if still present.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireSuperAdminStepUp(request);
  if (!guard.ok) return guard.response;

  const { id } = await params;

  let isBanRecordId = false;
  let note = "";
  try {
    const rawText = await request.text();
    if (rawText.trim()) {
      const parsed = JSON.parse(rawText) as { isBanRecordId?: unknown; note?: unknown };
      if (typeof parsed.isBanRecordId === "boolean") {
        isBanRecordId = parsed.isBanRecordId;
      }
      if (typeof parsed.note === "string") {
        note = parsed.note.trim().slice(0, 300);
      }
    }
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const result = await unbanMerchantAccount(id, { isBanRecordId });
    if (!result.ok) {
      const status = result.code === "NOT_FOUND" ? 404 : 409;
      return NextResponse.json(
        { error: result.message },
        { status, headers: NO_STORE_HEADERS },
      );
    }

    const ip = clientIp(request);
    const userAgent = request.headers.get("user-agent");
    void logEvent({
      actorId: guard.discordId,
      actorRole: "super_admin",
      merchantId: result.merchant?.id ?? null,
      action: "merchant.unbanned",
      targetType: isBanRecordId ? "ban" : "merchant",
      targetId: id,
      outcome: "success",
      ip,
      userAgent,
      meta: {
        previousStatus: result.previousStatus,
        nextStatus: result.merchant?.status ?? "none",
        count: result.removedBans,
        note,
      },
    });

    revalidatePublicSite();
    log.info("admin/merchants/unban", `Unbanned target ${id} by ${guard.discordId}`);

    return NextResponse.json(
      {
        ok: true,
        merchant: result.merchant,
        removedBans: result.removedBans,
        previousStatus: result.previousStatus,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    log.error("admin/merchants/unban", "Failed to unban target", error);
    return NextResponse.json(
      { error: publicError(error) },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
