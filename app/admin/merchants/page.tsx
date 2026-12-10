import type { Metadata } from "next";
import { requireAdminSession } from "@/lib/auth/guard";
import { MerchantsManager } from "@/components/admin/merchants-manager";
import { AdminPageHeader } from "@/components/merchant/merchant-required";
import { queryAdminMerchants } from "@/lib/models/merchants";

export const metadata: Metadata = {
  title: "Merchants",
};

export const dynamic = "force-dynamic";

export default async function AdminMerchantsPage() {
  const [session, initialData] = await Promise.all([
    requireAdminSession("/admin/merchants"),
    queryAdminMerchants({ status: "all", page: 1, pageSize: 15 }),
  ]);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Onboarding"
        title="Merchants"
        description="Review merchant access requests, approve accounts to issue API credentials, and moderate active stores."
      />

      <MerchantsManager initialData={initialData} viewerRole={session.systemRole} />
    </div>
  );
}
