import { NextResponse } from "next/server";
import { guardAdminMutation } from "@/lib/auth/api-guard";
import { log, publicError } from "@/lib/logging";
import {
  deleteReviewById,
  listAllReviewsForAdmin,
  updateReviewStatus,
} from "@/lib/models/reviews";
import { revalidatePublicSite } from "@/lib/revalidate";
import { validateReviewModeration } from "@/lib/validation";

/**
 * Admin review moderation endpoints.
 *   GET    -> list all merchant reviews (pending, approved, rejected)
 *   PATCH  -> approve or reject a review (`{ id, status }`)
 *   DELETE -> delete a review by `?id=`
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const guard = await guardAdminMutation(request);
  if (!guard.ok) return guard.response!;

  try {
    const reviews = await listAllReviewsForAdmin();
    return NextResponse.json({ reviews }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    log.error("admin/reviews", "Failed to list reviews", error);
    return NextResponse.json({ error: publicError(error) }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const guard = await guardAdminMutation(request);
  if (!guard.ok) return guard.response!;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = validateReviewModeration(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  try {
    const updated = await updateReviewStatus(parsed.value.id, parsed.value.status);
    if (!updated) {
      return NextResponse.json({ error: "Review not found." }, { status: 404 });
    }

    revalidatePublicSite();
    log.info(
      "admin/reviews",
      `Review ${updated.id} set to ${updated.status} by ${guard.username} (${guard.discordId})`,
    );
    return NextResponse.json({ ok: true, review: updated });
  } catch (error) {
    log.error("admin/reviews", "Failed to moderate review", error);
    return NextResponse.json({ error: publicError(error) }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const guard = await guardAdminMutation(request);
  if (!guard.ok) return guard.response!;

  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!id) {
    return NextResponse.json({ error: "Missing review id." }, { status: 400 });
  }

  try {
    const removed = await deleteReviewById(id);
    if (!removed) {
      return NextResponse.json({ error: "Review not found." }, { status: 404 });
    }

    revalidatePublicSite();
    log.info("admin/reviews", `Deleted review ${id} by ${guard.username} (${guard.discordId})`);
    return NextResponse.json({ ok: true });
  } catch (error) {
    log.error("admin/reviews", "Failed to delete review", error);
    return NextResponse.json({ error: publicError(error) }, { status: 500 });
  }
}
