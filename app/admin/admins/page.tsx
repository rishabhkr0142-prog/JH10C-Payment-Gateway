import type { Metadata } from "next";
import { requireSuperAdminSession } from "@/lib/auth/guard";
import { listAdmins } from "@/lib/models/admins";
import { AdminsManager } from "@/components/admin/admins-manager";
import { AdminPageHeader } from "@/components/merchant/merchant-required";

export const metadata: Metadata = {
  title: "Admins",
};

export const dynamic = "force-dynamic";

export default async function AdminAdminsPage() {
  await requireSuperAdminSession("/admin/admins");
  const admins = await listAdmins({ includeDisabled: false });

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Super admin only"
        title="Admin management"
        description="Grant or revoke database admin access. Admins can review merchant applications, grant access, and read orders or unmatched payments, but cannot delete records, revoke merchant access, view secrets, or manage admins."
      />

      <AdminsManager initialAdmins={admins} />
    </div>
  );
}
