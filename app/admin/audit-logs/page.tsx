import type { Metadata } from "next";
import { queryAuditEvents } from "@/lib/audit/log";
import { requireAdminSession } from "@/lib/auth/guard";
import { AuditLogsViewer } from "@/components/merchant/audit-logs-viewer";
import { Badge } from "@/components/ui/badge";

export const metadata: Metadata = {
  title: "Audit logs",
};

export const dynamic = "force-dynamic";

export default async function AdminAuditLogsPage() {
  const session = await requireAdminSession("/admin/audit-logs");
  const initial = await queryAuditEvents({ limit: 25 });

  return (
    <div className="space-y-6">
      <div>
        <Badge tone="line">Append-only</Badge>
        <h1 className="mt-3 text-2xl font-semibold tracking-[-0.035em] sm:text-3xl">
          Audit logs
        </h1>
        <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-fg-muted">
          Read-only trail of security, forwarding, payment, and moderation events retained for 90
          days. All sensitive credentials, codes, links, and full IPs are omitted or masked.
        </p>
      </div>

      <AuditLogsViewer
        initialItems={initial.items}
        initialNextCursor={initial.nextCursor}
        viewerRole={session.systemRole}
      />
    </div>
  );
}
