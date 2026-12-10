import type { Metadata } from "next";
import { requireAdminSession } from "@/lib/auth/guard";
import { ReviewsModerator } from "@/components/admin/reviews-moderator";
import { AdminPageHeader } from "@/components/merchant/merchant-required";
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
      <AdminPageHeader
        eyebrow="Moderation"
        title="Reviews moderation"
        description="Only verified merchants with at least one paid order can submit a review. Approved reviews appear immediately on the landing page; pending or rejected reviews stay hidden."
      />

      <ReviewsModerator initialReviews={reviews} viewerRole={session.systemRole} />
    </div>
  );
}
