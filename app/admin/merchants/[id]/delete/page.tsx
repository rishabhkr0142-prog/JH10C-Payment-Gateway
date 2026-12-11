import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSuperAdminSession } from "@/lib/auth/guard";
import { formatSafeAdminMerchantEmail, isSuperAdminId } from "@/lib/auth/role-core";
import {
  findMerchantById,
  getMerchantPurgeSummaryCounts,
  merchantIdString,
  resolveMerchantStatus,
} from "@/lib/models/merchants";
import { DeleteMerchantForm } from "@/components/admin/delete-merchant-form";
import { AdminPageHeader } from "@/components/merchant/merchant-required";

export const metadata: Metadata = {
  title: "Delete merchant",
};

export const dynamic = "force-dynamic";

export default async function AdminDeleteMerchantPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireSuperAdminSession("/admin/merchants");
  const { id } = await params;

  const merchant = await findMerchantById(id);
  if (!merchant) {
    notFound();
  }

  const merchantId = merchantIdString(merchant);
  const status = resolveMerchantStatus(merchant);
  const summary = await getMerchantPurgeSummaryCounts(merchantId);

  const safeEmail = formatSafeAdminMerchantEmail({
    id: merchantId,
    email: merchant.email,
    googleEmail: merchant.googleEmail,
  });

  if (merchant.discordId && isSuperAdminId(merchant.discordId)) {
    return (
      <div className="space-y-6">
        <AdminPageHeader
          eyebrow="Protected account"
          title="Super admin accounts cannot be deleted"
          description="Owner accounts defined in OWNER_DISCORD_IDS are protected from deletion and banning."
        />
        <Link
          href="/admin/merchants"
          className="ds-btn inline-flex min-h-10 items-center border border-line-strong px-4 text-[13px] font-medium text-fg hover:bg-surface-hover"
        >
          Back to merchants
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Danger zone"
        title="Delete merchant (clear all data)"
        description="This permanently removes all data of this merchant. The person can sign up again as a new merchant."
      />

      <DeleteMerchantForm
        merchant={{
          id: merchantId,
          email: safeEmail,
          discordUsername: merchant.discordUsername ?? "",
          discordId: merchant.discordId ?? null,
          upiId: merchant.upiId,
          businessName: merchant.businessName ?? merchant.branding?.name ?? "",
          status,
          totalOrders: summary.paidOrders + summary.nonPaidOrders,
          paidOrders: summary.paidOrders,
          paymentsCount: summary.claimedPayments + summary.unmatchedPayments,
          reviewsCount: summary.reviewsCount,
        }}
      />
    </div>
  );
}
