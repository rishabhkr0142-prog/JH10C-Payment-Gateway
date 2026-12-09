import type { Metadata } from "next";
import { queryAuditEvents } from "@/lib/audit/log";
import { getAuthSession } from "@/lib/auth/guard";
import { getRole, isAdminOrSuperRole } from "@/lib/auth/roles";
import { loadDashboardContext } from "@/lib/dashboard/merchant-context";
import { merchantIdString, resolveMerchantStatus } from "@/lib/models/merchants";
import {
  DashboardPageHeader,
  MerchantAccountRequired,
} from "@/components/merchant/merchant-required";
import { AuditLogsViewer } from "@/components/merchant/audit-logs-viewer";

export const metadata: Metadata = {
  title: "Audit logs",
};

export const dynamic = "force-dynamic";

export default async function DashboardAuditLogsPage() {
  const [discordSession, { merchant }] = await Promise.all([
    getAuthSession(),
    loadDashboardContext("/dashboard/audit-logs"),
  ]);

  const role = discordSession ? await getRole(discordSession) : "merchant";
  const isAdminViewer = isAdminOrSuperRole(role);

  if (isAdminViewer) {
    const initial = await queryAuditEvents({ limit: 25 });
    return (
      <div className="space-y-6">
        <DashboardPageHeader
          eyebrow="Security & Activity"
          title="Audit logs"
          description="Read-only trail across merchant security actions, forwarding events, payments, and admin moderation."
        />
        <AuditLogsViewer
          initialItems={initial.items}
          initialNextCursor={initial.nextCursor}
          viewerRole={role as "super_admin" | "admin"}
        />
      </div>
    );
  }

  if (!merchant || resolveMerchantStatus(merchant) !== "approved") {
    return (
      <div className="space-y-6">
        <DashboardPageHeader
          eyebrow="Security & Activity"
          title="Audit logs"
          description="Track logins, two-factor checks, key rotations, forwarding changes, and order settlements."
        />
        <MerchantAccountRequired feature="audit logs" />
      </div>
    );
  }

  const merchantId = merchantIdString(merchant);
  const initial = await queryAuditEvents({
    merchantId,
    excludeAdminInternal: true,
    limit: 25,
  });

  return (
    <div className="space-y-6">
      <DashboardPageHeader
        eyebrow="Security & Activity"
        title="Audit logs"
        description="Read-only record of security actions, key changes, forwarding verification events, and paid orders for your store."
      />
      <AuditLogsViewer
        initialItems={initial.items}
        initialNextCursor={initial.nextCursor}
        viewerRole="merchant"
      />
    </div>
  );
}
