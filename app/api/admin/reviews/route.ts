import { NextResponse } from "next/server";
import { guardAdminMutation, requireAdmin } from "@/lib/auth/api-guard";
import { NO_STORE_HEADERS, requireSuperAdminStepUp } from "@/lib/auth/roles";
import { log, publicError } from "@/lib/logging";
import { writeAudit } from "@/lib/models/audit";
import {
  deleteReviewById,
  listAllReviewsForAdmin,
  updateReviewStatus,
} from "@/lib/models/reviews";
import { clientIp } from "@/lib/rate-limit";
import { revalidatePublicSite } from "@/lib/revalidate";
import { validateReviewModeration } from "@/lib/validation";

/**
 * Admin review moderation endpoints.
 *   GET    -> list all merchant reviews (admin & super_admin)
 *   PATCH  -> approve or reject a review (`{ id, status }`, admin & super_admin)
 *   DELETE -> delete a review by `?id=` (super_admin + step-up only)
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return guard.response!;

  try {
    const reviews = await listAllReviewsForAdmin();
    return NextResponse.json({ reviews }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    log.error("admin/reviews", "Failed to list reviews", error);
    return NextResponse.json({ error: publicError(error) }, { status: 500, headers: NO_STORE_HEADERS });
  }
}

export async function PATCH(request: Request) {
  const guard = await guardAdminMutation(request);
  if (!guard.ok || !guard.discordId || !guard.role) return guard.response!;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const parsed = validateReviewModeration(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400, headers: NO_STORE_HEADERS });
  }

  try {
    const updated = await updateReviewStatus(parsed.value.id, parsed.value.status);
    if (!updated) {
      return NextResponse.json({ error: "Review not found." }, { status: 404, headers: NO_STORE_HEADERS });
    }

    await writeAudit({
      actor: guard.discordId,
      actorId: guard.discordId,
      role: guard.role,
      action: `review.${parsed.value.status}`,
      targetId: updated.id,
      merchantId: null,
      ip: clientIp(request),
    });

    revalidatePublicSite();
    log.info(
      "admin/reviews",
      `Review ${updated.id} set to ${updated.status} by ${guard.username} (${guard.discordId})`,
    );
    return NextResponse.json({ ok: true, review: updated }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    log.error("admin/reviews", "Failed to moderate review", error);
    return NextResponse.json({ error: publicError(error) }, { status: 500, headers: NO_STORE_HEADERS });
  }
}

export async function DELETE(request: Request) {
  const guard = await requireSuperAdminStepUp(request);
  if (!guard.ok) return guard.response;

  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!id) {
    return NextResponse.json({ error: "Missing review id." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  try {
    const removed = await deleteReviewById(id);
    if (!removed) {
      return NextResponse.json({ error: "Review not found." }, { status: 404, headers: NO_STORE_HEADERS });
    }

    await writeAudit({
      actor: guard.discordId,
      actorId: guard.discordId,
      role: "super_admin",
      action: "review.delete",
      targetId: id,
      merchantId: null,
      ip: clientIp(request),
    });

    revalidatePublicSite();
    log.info("admin/reviews", `Deleted review ${id} by ${guard.session.username} (${guard.discordId})`);
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    log.error("admin/reviews", "Failed to delete review", error);
    return NextResponse.json({ error: publicError(error) }, { status: 500, headers: NO_STORE_HEADERS });
  }
}
