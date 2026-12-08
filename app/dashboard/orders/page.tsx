import type { Metadata } from "next";
import { loadDashboardContext } from "@/lib/dashboard/merchant-context";
import { merchantIdString } from "@/lib/models/merchants";
import { merchantTotals } from "@/lib/models/orders";
import { formatPaiseCompact } from "@/lib/money";
import { DashboardPageHeader } from "@/components/merchant/merchant-required";
import { StatTile } from "@/components/merchant/stat-tile";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export const metadata: Metadata = {
  title: "Orders",
};

export default async function DashboardOrdersPage() {
  const { merchant } = await loadDashboardContext("/dashboard/orders");
  const totals = merchant ? await merchantTotals(merchantIdString(merchant)) : null;

  return (
    <div className="space-y-6">
      <DashboardPageHeader
        eyebrow="Orders"
        title="Payment orders"
        description="Orders created through the merchant API will appear here with live status, UTR reference, and timestamps."
        stage="Coming in Stage 2"
      />

      {totals ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatTile label="Total revenue" value={formatPaiseCompact(totals.revenuePaise)} />
          <StatTile label="Today" value={formatPaiseCompact(totals.todayRevenuePaise)} />
          <StatTile label="Paid orders" value={String(totals.paidCount)} />
          <StatTile label="Pending" value={String(totals.pendingCount)} />
        </div>
      ) : null}

      <div className="card space-y-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-fg">Coming in Stage 2</h2>
          <Badge tone="line">Stage 2</Badge>
        </div>
        <p className="text-[13.5px] leading-relaxed text-fg-muted">
          Automated checkout links (<code className="font-mono text-fg">/pay/[orderId]</code>),
          <code className="font-mono text-fg"> POST /api/orders</code>, and searchable order
          tables are scheduled for Stage 2. No fake sample orders are displayed here.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button href="/docs" variant="primary" size="sm" className="w-full sm:w-auto">
            Read API docs
          </Button>
          <Button href="/dashboard" variant="secondary" size="sm" className="w-full sm:w-auto">
            Back to overview
          </Button>
        </div>
      </div>
    </div>
  );
}
