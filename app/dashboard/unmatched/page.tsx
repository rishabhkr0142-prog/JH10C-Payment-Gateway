import type { Metadata } from "next";
import { loadDashboardContext } from "@/lib/dashboard/merchant-context";
import { merchantIdString } from "@/lib/models/merchants";
import { countUnmatchedPayments } from "@/lib/models/payments";
import { DashboardPageHeader } from "@/components/merchant/merchant-required";
import { StatTile } from "@/components/merchant/stat-tile";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export const metadata: Metadata = {
  title: "Unmatched payments",
};

export default async function DashboardUnmatchedPage() {
  const { merchant } = await loadDashboardContext("/dashboard/unmatched");
  const unmatchedCount = merchant ? await countUnmatchedPayments(merchantIdString(merchant)) : 0;

  return (
    <div className="space-y-6">
      <DashboardPageHeader
        eyebrow="Reconciliation"
        title="Unmatched payments"
        description="Forwarded FamPay credits that arrive without a matching open order will land here for manual settlement or refund."
        stage="Coming in Stage 4"
      />

      {merchant ? (
        <div className="grid grid-cols-2 gap-3 sm:max-w-md">
          <StatTile label="Waiting review" value={String(unmatchedCount)} />
          <StatTile label="Mode" value={merchant.mode === "test" ? "Test" : "Live"} />
        </div>
      ) : null}

      <div className="card space-y-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-fg">Coming in Stage 4</h2>
          <Badge tone="line">Stage 4</Badge>
        </div>
        <p className="text-[13.5px] leading-relaxed text-fg-muted">
          Inbound receipt matching and manual unmatched-payment resolution are scheduled for Stage
          4. Your store currently has <strong className="font-medium text-fg">{unmatchedCount}</strong>{" "}
          unmatched payments recorded in the database.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button href="/dashboard/forwarding" variant="secondary" size="sm" className="w-full sm:w-auto">
            View forwarding setup
          </Button>
          <Button href="/dashboard" variant="ghost" size="sm" className="w-full sm:w-auto">
            Back to overview
          </Button>
        </div>
      </div>
    </div>
  );
}
