import type { Metadata } from "next";
import { queryAuditEvents } from "@/lib/audit/log";
import { requireAdminSession } from "@/lib/auth/guard";
import { AuditLogsViewer } from "@/components/merchant/audit-logs-viewer";
import { AdminPageHeader } from "@/components/merchant/merchant-required";

export const metadata: Metadata = {
  title: "Audit logs",
};

export const dynamic = "force-dynamic";

export default async function AdminAuditLogsPage() {
  const session = await requireAdminSession("/admin/audit-logs");
  const initial = await queryAuditEvents({ limit: 25 });

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Append-only"
        title="Audit logs"
        description="Read-only trail of security, forwarding, payment, and moderation events retained for 90 days. All sensitive credentials, codes, links, and full IPs are omitted or masked."
      />

      <AuditLogsViewer
        initialItems={initial.items}
        initialNextCursor={initial.nextCursor}
        viewerRole={session.systemRole}
      />
    </div>
  );
}
