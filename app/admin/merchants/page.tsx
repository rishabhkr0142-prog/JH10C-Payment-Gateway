import type { Metadata } from "next";
import { requireAdminSession } from "@/lib/auth/guard";
import { Badge } from "@/components/ui/badge";
import { MerchantsManager } from "@/components/admin/merchants-manager";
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
      <div>
        <Badge tone="line">Onboarding</Badge>
        <h1 className="mt-3 text-2xl font-semibold tracking-[-0.035em] sm:text-3xl">Merchants</h1>
        <p className="mt-1.5 max-w-xl text-[13.5px] leading-relaxed text-fg-muted">
          Review merchant access requests, approve accounts to issue API credentials, and moderate
          active stores.
        </p>
      </div>

      <MerchantsManager initialData={initialData} viewerRole={session.systemRole} />
    </div>
  );
}
