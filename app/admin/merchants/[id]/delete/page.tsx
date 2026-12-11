import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSuperAdminSession } from "@/lib/auth/guard";
import { formatSafeAdminMerchantEmail } from "@/lib/auth/role-core";
import { findMerchantById, merchantIdString, resolveMerchantStatus } from "@/lib/models/merchants";
import { merchantTotals } from "@/lib/models/orders";
import { countUnmatchedPayments } from "@/lib/models/payments";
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
  const [totals, unmatched] = await Promise.all([
    merchantTotals(merchantId),
    countUnmatchedPayments(merchantId),
  ]);

  const safeEmail = formatSafeAdminMerchantEmail({
    id: merchantId,
    email: merchant.email,
    googleEmail: merchant.googleEmail,
  });

  if (status === "deleted") {
    return (
      <div className="space-y-6">
        <AdminPageHeader
          eyebrow="Deleted"
          title="Merchant already deleted"
          description={`${safeEmail} was soft-deleted on ${merchant.deletedAt ? new Date(merchant.deletedAt).toLocaleString("en-IN") : "—"}. The email stays reserved until you permanently delete this merchant from the Deleted tab.`}
        />
        <div className="flex flex-wrap gap-2">
          <Link
            href="/admin/merchants"
            className="ds-btn inline-flex min-h-10 items-center border border-line-strong px-4 text-[13px] font-medium text-fg hover:bg-surface-hover"
          >
            Back to merchants
          </Link>
          <Link
            href={`/admin/merchants/${encodeURIComponent(merchantId)}/purge`}
            className="ds-btn inline-flex min-h-10 items-center bg-danger-bg px-4 text-[13px] font-medium text-white hover:bg-danger-hover"
          >
            Delete permanently
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Danger zone"
        title="Delete merchant account"
        description="Review this store's activity carefully before soft-deleting credentials and expiring open orders."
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
          paidOrders: totals.paidCount,
          pendingOrders: totals.pendingCount,
          unmatchedPayments: unmatched,
        }}
      />
    </div>
  );
}
