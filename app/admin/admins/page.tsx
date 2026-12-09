import type { Metadata } from "next";
import { requireSuperAdminSession } from "@/lib/auth/guard";
import { listAdmins } from "@/lib/models/admins";
import { Badge } from "@/components/ui/badge";
import { AdminsManager } from "@/components/admin/admins-manager";

export const metadata: Metadata = {
  title: "Admins",
};

export const dynamic = "force-dynamic";

export default async function AdminAdminsPage() {
  await requireSuperAdminSession("/admin/admins");
  const admins = await listAdmins({ includeDisabled: false });

  return (
    <div className="space-y-6">
      <div>
        <Badge tone="line">Super admin only</Badge>
        <h1 className="mt-3 text-2xl font-semibold tracking-[-0.035em] sm:text-3xl">
          Admin management
        </h1>
        <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-fg-muted">
          Grant or revoke database admin access. Admins can review merchant applications, grant
          access, and read orders or unmatched payments, but cannot delete records, revoke merchant
          access, view secrets, or manage admins.
        </p>
      </div>

      <AdminsManager initialAdmins={admins} />
    </div>
  );
}
