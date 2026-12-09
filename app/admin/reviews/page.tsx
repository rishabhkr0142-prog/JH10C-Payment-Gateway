import type { Metadata } from "next";
import { requireAdminSession } from "@/lib/auth/guard";
import { ReviewsModerator } from "@/components/admin/reviews-moderator";
import { getAdminReviews } from "@/lib/data";

export const metadata: Metadata = { title: "Reviews" };
export const dynamic = "force-dynamic";

export default async function AdminReviewsPage() {
  const [session, reviews] = await Promise.all([
    requireAdminSession("/admin/reviews"),
    getAdminReviews(),
  ]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-[-0.03em] sm:text-2xl">Reviews moderation</h1>
        <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-fg-muted">
          Only verified merchants with at least one paid order can submit a review. Approved reviews
          appear immediately on the landing page; pending or rejected reviews stay hidden.
        </p>
      </div>

      <ReviewsModerator initialReviews={reviews} viewerRole={session.systemRole} />
    </div>
  );
}
