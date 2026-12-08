import type { Metadata } from "next";
import { loadDashboardContext } from "@/lib/dashboard/merchant-context";
import { merchantIdString } from "@/lib/models/merchants";
import {
  countPaidOrdersForMerchant,
  findReviewByMerchantId,
  resolveMerchantAuthorName,
} from "@/lib/models/reviews";
import { ReviewPanel } from "@/components/merchant/review-panel";
import {
  DashboardPageHeader,
  MerchantAccountRequired,
} from "@/components/merchant/merchant-required";

export const metadata: Metadata = {
  title: "Leave a review",
};

export default async function DashboardReviewPage() {
  const { merchant, discordSession } = await loadDashboardContext("/dashboard/review");

  if (!merchant) {
    return (
      <div className="space-y-6">
        <DashboardPageHeader
          eyebrow="Reviews"
          title="Leave a review"
          description="Merchants with at least one recorded paid order can submit one verified public review."
        />
        <MerchantAccountRequired feature="your merchant review" />
      </div>
    );
  }

  const merchantId = merchantIdString(merchant);
  const [paidCount, existingReview] = await Promise.all([
    countPaidOrdersForMerchant(merchantId),
    findReviewByMerchantId(merchantId),
  ]);
  const displayName = resolveMerchantAuthorName(merchant.branding?.name, discordSession?.username);

  return (
    <div className="space-y-6">
      <DashboardPageHeader
        eyebrow="Reviews"
        title="Leave a review"
        description="Share verified feedback once your store records at least one real paid order. Approved reviews appear on the homepage."
      />

      <ReviewPanel paidCount={paidCount} initialReview={existingReview} displayName={displayName} />
    </div>
  );
}
