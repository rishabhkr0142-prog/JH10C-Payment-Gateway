import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireSuperAdminSession } from "@/lib/auth/guard";
import {
  findMerchantById,
  getMerchantPurgeSummaryCounts,
  merchantIdString,
  resolveMerchantStatus,
} from "@/lib/models/merchants";
import { Badge } from "@/components/ui/badge";
import { PurgeMerchantForm } from "@/components/admin/purge-merchant-form";

export const metadata: Metadata = {
  title: "Permanent delete merchant",
};

export const dynamic = "force-dynamic";

export default async function AdminPurgeMerchantPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireSuperAdminSession("/admin/merchants");
  const { id } = await params;

  const merchant = await findMerchantById(id);
  if (!merchant || resolveMerchantStatus(merchant) !== "deleted") {
    redirect("/admin/merchants");
  }

  const merchantId = merchantIdString(merchant);
  const summary = await getMerchantPurgeSummaryCounts(merchantId);

  return (
    <div className="space-y-6">
      <div>
        <Badge tone="line">Permanent removal</Badge>
        <h1 className="mt-3 text-2xl font-semibold tracking-[-0.035em] sm:text-3xl">
          Permanently delete merchant
        </h1>
        <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-fg-muted">
          Removing this soft-deleted record clears its unique email and Discord ID lock so the
          owner can apply again. Audit logs are always preserved.
        </p>
      </div>

      <PurgeMerchantForm
        merchant={{
          id: merchantId,
          email: merchant.email,
          discordUsername: merchant.discordUsername ?? "",
          discordId: merchant.discordId ?? null,
          upiId: merchant.upiId,
          businessName: merchant.businessName ?? merchant.branding?.name ?? "",
          deletedAt: merchant.deletedAt ?? null,
          paidOrders: summary.paidOrders,
          nonPaidOrders: summary.nonPaidOrders,
          claimedPayments: summary.claimedPayments,
          unmatchedPayments: summary.unmatchedPayments,
          reviewsCount: summary.reviewsCount,
        }}
      />
    </div>
  );
}
