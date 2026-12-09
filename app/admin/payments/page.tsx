import type { Metadata } from "next";
import { requireAdminSession } from "@/lib/auth/guard";
import { getRole } from "@/lib/auth/roles";
import { listOrdersForAdmin } from "@/lib/models/orders";
import { listPaymentsForAdmin } from "@/lib/models/payments";
import { formatPaise } from "@/lib/money";
import { AdminCard } from "@/components/admin/form-controls";
import { Badge } from "@/components/ui/badge";

export const metadata: Metadata = {
  title: "Orders & Payments",
};

export const dynamic = "force-dynamic";

function formatTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export default async function AdminPaymentsPage() {
  const session = await requireAdminSession("/admin/payments");
  const role = await getRole(session);

  const [orders, unmatchedPayments] = await Promise.all([
    listOrdersForAdmin({ limit: 40, includeDeleted: role === "super_admin" }),
    listPaymentsForAdmin({ limit: 40 }),
  ]);

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
          Read-only ledger
        </p>
        <h1 className="text-2xl font-semibold tracking-tight text-fg sm:text-3xl">
          Orders & unmatched payments
        </h1>
        <p className="text-sm text-fg-muted">
          Recent checkout orders and unmatched FamApp payment receipts. All credentials and secret
          identifiers are omitted.
        </p>
      </div>

      <AdminCard
        title="Recent orders"
        description={`Showing up to ${orders.length} latest orders across merchants.`}
      >
        {orders.length === 0 ? (
          <p className="text-sm text-fg-muted">No orders recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px]">
              <thead className="border-b border-line font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
                <tr>
                  <th className="py-2.5 pr-4">External ID</th>
                  <th className="py-2.5 pr-4">Store</th>
                  <th className="py-2.5 pr-4">Amount</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 pr-4">UTR</th>
                  <th className="py-2.5">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {orders.map((order) => (
                  <tr key={order.id}>
                    <td className="py-2.5 pr-4 font-mono text-fg">{order.externalOrderId}</td>
                    <td className="py-2.5 pr-4 text-fg-muted">
                      {order.merchantName || order.merchantId}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-fg">{formatPaise(order.amountPaise)}</td>
                    <td className="py-2.5 pr-4">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={order.status === "paid" ? "solid" : "line"}>{order.status}</Badge>
                        {order.deletedAt ? (
                          <Badge tone="line">Soft deleted</Badge>
                        ) : null}
                      </div>
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-fg-muted">
                      {order.utrLast4 ? `••••${order.utrLast4}` : "—"}
                    </td>
                    <td className="py-2.5 text-fg-muted">{formatTime(order.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </AdminCard>

      <AdminCard
        title="Unmatched payments"
        description={`Showing ${unmatchedPayments.length} unmatched or unclaimed receipts.`}
      >
        {unmatchedPayments.length === 0 ? (
          <p className="text-sm text-fg-muted">No unmatched payments right now.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px]">
              <thead className="border-b border-line font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
                <tr>
                  <th className="py-2.5 pr-4">UTR</th>
                  <th className="py-2.5 pr-4">Merchant ID</th>
                  <th className="py-2.5 pr-4">Amount</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5">Received</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {unmatchedPayments.map((payment) => (
                  <tr key={payment.id}>
                    <td className="py-2.5 pr-4 font-mono text-fg">
                      {payment.utrLast4 ? `••••${payment.utrLast4}` : "—"}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-fg-muted">{payment.merchantId}</td>
                    <td className="py-2.5 pr-4 font-mono text-fg">{formatPaise(payment.amountPaise)}</td>
                    <td className="py-2.5 pr-4">
                      <Badge tone="line">{payment.status}</Badge>
                    </td>
                    <td className="py-2.5 text-fg-muted">{formatTime(payment.paymentTimeUtc)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </AdminCard>
    </div>
  );
}
