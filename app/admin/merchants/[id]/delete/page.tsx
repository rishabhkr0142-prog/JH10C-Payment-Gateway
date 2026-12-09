import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSuperAdminSession } from "@/lib/auth/guard";
import { findMerchantById, merchantIdString, resolveMerchantStatus } from "@/lib/models/merchants";
import { merchantTotals } from "@/lib/models/orders";
import { countUnmatchedPayments } from "@/lib/models/payments";
import { Badge } from "@/components/ui/badge";
import { DeleteMerchantForm } from "@/components/admin/delete-merchant-form";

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

  if (status === "deleted") {
    return (
      <div className="space-y-6">
        <div>
          <Badge tone="line">Deleted</Badge>
          <h1 className="mt-3 text-2xl font-semibold tracking-[-0.035em] sm:text-3xl">
            Merchant already deleted
          </h1>
          <p className="mt-1.5 text-[13.5px] text-fg-muted">
            {merchant.email} was soft-deleted on{" "}
            {merchant.deletedAt ? new Date(merchant.deletedAt).toLocaleString("en-IN") : "—"}.
            The email stays reserved until you permanently delete this merchant from the Deleted tab.
          </p>
        </div>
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
      <div>
        <Badge tone="line">Danger zone</Badge>
        <h1 className="mt-3 text-2xl font-semibold tracking-[-0.035em] sm:text-3xl">
          Delete merchant account
        </h1>
        <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-fg-muted">
          Review this store&apos;s activity carefully before soft-deleting credentials and expiring open
          orders.
        </p>
      </div>

      <DeleteMerchantForm
        merchant={{
          id: merchantId,
          email: merchant.email,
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
