import type { Metadata } from "next";
import Link from "next/link";
import { loadDashboardContext } from "@/lib/dashboard/merchant-context";
import { merchantIdString } from "@/lib/models/merchants";
import {
  expireOrderIfDue,
  listOrdersForMerchant,
  merchantTotals,
} from "@/lib/models/orders";
import { formatPaise, formatPaiseCompact } from "@/lib/money";
import {
  DashboardPageHeader,
  MerchantAccountRequired,
} from "@/components/merchant/merchant-required";
import { StatTile } from "@/components/merchant/stat-tile";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export const metadata: Metadata = {
  title: "Orders",
};

function maskUtr(utr: string | null | undefined): string {
  if (!utr) return "—";
  return `••••${utr.slice(-4)}`;
}

function formatCreatedAt(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export default async function DashboardOrdersPage() {
  const { merchant } = await loadDashboardContext("/dashboard/orders");

  if (!merchant) {
    return (
      <div className="space-y-6">
        <DashboardPageHeader
          eyebrow="Orders"
          title="Payment orders"
          description="Orders created through POST /api/orders appear here with status, amount, and masked submitted UTRs."
          stage="Stage 2"
        />
        <MerchantAccountRequired feature="payment orders" />
      </div>
    );
  }

  const merchantId = merchantIdString(merchant);
  const [rawOrders, totals] = await Promise.all([
    listOrdersForMerchant({ merchantId, limit: 50 }),
    merchantTotals(merchantId),
  ]);
  const orders = await Promise.all(rawOrders.map(expireOrderIfDue));

  return (
    <div className="space-y-6">
      <DashboardPageHeader
        eyebrow="Orders"
        title="Payment orders"
        description="Orders created through POST /api/orders with live status, masked UTR submission, and checkout link."
        stage="Stage 2"
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label="Total revenue" value={formatPaiseCompact(totals.revenuePaise)} />
        <StatTile label="Today" value={formatPaiseCompact(totals.todayRevenuePaise)} />
        <StatTile label="Paid orders" value={String(totals.paidCount)} />
        <StatTile label="Pending" value={String(totals.pendingCount)} />
      </div>

      {orders.length === 0 ? (
        <div className="card space-y-4 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-fg">No orders yet</h2>
            <Badge tone="line">Stage 2 ready</Badge>
          </div>
          <p className="text-[13.5px] leading-relaxed text-fg-muted">
            Create your first checkout order via <code className="font-mono text-fg">POST /api/orders</code>{" "}
            using your Bearer API key. Automated FamPay email matching and webhooks ship in Stages 3–4.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button href="/docs" variant="primary" size="sm" className="w-full sm:w-auto">
              Read API docs
            </Button>
            <Button href="/dashboard/api-key" variant="secondary" size="sm" className="w-full sm:w-auto">
              View API key
            </Button>
          </div>
        </div>
      ) : (
        <>
          {/* Desktop table */}
          <div className="card hidden overflow-x-auto md:block">
            <table className="w-full text-left text-[12.5px]">
              <thead className="border-b border-line font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
                <tr>
                  <th className="px-4 py-3">External Order ID</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">UTR (last 4)</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3 text-right">Checkout</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {orders.map((order) => {
                  const id = order._id.toString();
                  const shownUtr = order.utr ?? order.submittedUtr;
                  return (
                    <tr key={id} className="hover:bg-surface-hover/50">
                      <td className="px-4 py-3 font-mono text-fg">{order.externalOrderId}</td>
                      <td className="px-4 py-3 font-medium tabular-nums text-fg">
                        {formatPaise(order.amountPaise)}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={order.status === "paid" ? "solid" : "line"}>
                          {order.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 font-mono text-fg-muted">{maskUtr(shownUtr)}</td>
                      <td className="px-4 py-3 text-fg-muted">
                        {formatCreatedAt(order.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          href={`/pay/${encodeURIComponent(id)}`}
                          className="text-accent-fg underline-offset-4 hover:underline"
                        >
                          Open
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile card list (<768px) */}
          <ul className="space-y-3 md:hidden">
            {orders.map((order) => {
              const id = order._id.toString();
              const shownUtr = order.utr ?? order.submittedUtr;
              return (
                <li key={id} className="card space-y-2.5 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <span className="break-all font-mono text-[13px] font-medium text-fg">
                      {order.externalOrderId}
                    </span>
                    <Badge tone={order.status === "paid" ? "solid" : "line"}>
                      {order.status}
                    </Badge>
                  </div>
                  <dl className="space-y-1 text-[12px]">
                    <div className="flex justify-between gap-2">
                      <dt className="text-fg-subtle">Amount</dt>
                      <dd className="font-medium tabular-nums text-fg">
                        {formatPaise(order.amountPaise)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-fg-subtle">Submitted UTR</dt>
                      <dd className="font-mono text-fg-muted">{maskUtr(shownUtr)}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-fg-subtle">Created</dt>
                      <dd className="text-fg-muted">{formatCreatedAt(order.createdAt)}</dd>
                    </div>
                  </dl>
                  <div className="pt-1">
                    <Button
                      href={`/pay/${encodeURIComponent(id)}`}
                      variant="secondary"
                      size="sm"
                      className="w-full"
                    >
                      Open checkout page
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
