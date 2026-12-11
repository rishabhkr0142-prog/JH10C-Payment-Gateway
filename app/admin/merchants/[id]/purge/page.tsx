import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireSuperAdminSession } from "@/lib/auth/guard";
import { formatSafeAdminMerchantEmail } from "@/lib/auth/role-core";
import {
  findMerchantById,
  getMerchantPurgeSummaryCounts,
  merchantIdString,
  resolveMerchantStatus,
} from "@/lib/models/merchants";
import { PurgeMerchantForm } from "@/components/admin/purge-merchant-form";
import { AdminPageHeader } from "@/components/merchant/merchant-required";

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
  const safeEmail = formatSafeAdminMerchantEmail({
    id: merchantId,
    email: merchant.email,
    googleEmail: merchant.googleEmail,
  });
  const summary = await getMerchantPurgeSummaryCounts(merchantId);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Permanent removal"
        title="Permanently delete merchant"
        description="Removing this soft-deleted record clears its unique email and Discord ID lock so the owner can apply again. Audit logs are always preserved."
      />

      <PurgeMerchantForm
        merchant={{
          id: merchantId,
          email: safeEmail,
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
