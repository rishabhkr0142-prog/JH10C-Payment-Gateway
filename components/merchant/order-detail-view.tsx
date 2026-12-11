import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { LiquidCopy } from "@/components/ui/liquid-copy";
import { RefreshButton } from "@/components/ui/refresh-button";
import { WhatsAppSupportLink } from "@/components/ui/whatsapp-support-link";
import type { SafeAuditLogView } from "@/lib/audit/log-core";
import type { SafeOrderDetailView } from "@/lib/orders/details-core";
import { formatPaise } from "@/lib/money";
import { buildOrderSupportMessage } from "@/lib/support";

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function OrderDetailView({
  order,
  auditEvents,
  pendingCheckoutUrl,
}: {
  order: SafeOrderDetailView;
  auditEvents: SafeAuditLogView[];
  pendingCheckoutUrl: string | null;
}) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <Link
            href="/dashboard/orders"
            className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-fg-muted hover:text-fg"
          >
            ← Back to orders
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-[-0.03em] text-fg">
              {order.externalOrderId}
            </h1>
            <Badge tone={order.status === "paid" ? "solid" : "line"} className="capitalize">
              {order.status}
            </Badge>
          </div>
          <p className="text-[13px] text-fg-muted">{order.description}</p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {order.status === "pending" && pendingCheckoutUrl ? (
            <LiquidCopy
              value={pendingCheckoutUrl}
              label="Copy checkout link"
              copiedLabel="Copied"
              size="sm"
              variant="secondary"
            />
          ) : null}
          <WhatsAppSupportLink
            message={buildOrderSupportMessage({
              externalOrderId: order.externalOrderId,
              amountPaise: order.amountPaise,
              status: order.status,
            })}
            variant="secondary"
          />
          <RefreshButton />
        </div>
      </div>

      {/* Summary fields */}
      <section className="card divide-y divide-line" aria-label="Order summary">
        <DetailRow label="Order ID" value={order.orderId} mono />
        <DetailRow label="External order ID" value={order.externalOrderId} mono />
        <DetailRow label="Status" value={order.status} />
        <DetailRow
          label="Amount"
          value={`${formatPaise(order.amountPaise)} (${order.amountPaise} paise)`}
          mono
        />
        <DetailRow label="Description" value={order.description} />
        <DetailRow label="UTR (last 4)" value={order.utrLast4 ?? "—"} mono />
      </section>

      {/* Items breakdown */}
      <section className="card space-y-3 p-5" aria-labelledby="order-items-heading">
        <header className="flex items-center justify-between gap-2">
          <h2 id="order-items-heading" className="text-[15px] font-semibold text-fg">
            Order items
          </h2>
          <span className="font-mono text-[11px] text-fg-subtle">
            Total: {formatPaise(order.amountPaise)}
          </span>
        </header>

        {order.items.length === 0 ? (
          <p className="text-[13px] text-fg-muted">
            No individual line items were attached when this order was created.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px]">
              <thead className="border-b border-line font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
                <tr>
                  <th className="py-2 pr-3">Item</th>
                  <th className="py-2 pr-3">Category</th>
                  <th className="py-2 pr-3 text-right">Qty</th>
                  <th className="py-2 pr-3 text-right">Unit price</th>
                  <th className="py-2 text-right">Line total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {order.items.map((item, idx) => (
                  <tr key={`${item.name}-${idx}`}>
                    <td className="py-2.5 pr-3 font-medium text-fg">{item.name}</td>
                    <td className="py-2.5 pr-3 text-fg-muted">{item.category || "—"}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums text-fg-muted">
                      {item.quantity}
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums text-fg-muted">
                      {formatPaise(item.unitAmountPaise)}
                    </td>
                    <td className="py-2.5 text-right font-medium tabular-nums text-fg">
                      {formatPaise(item.lineTotalPaise)}
                    </td>
                  </tr>
                ))}

                {order.otherChargesPaise > 0 ? (
                  <tr>
                    <td className="py-2.5 pr-3 text-fg-muted">Other charges</td>
                    <td className="py-2.5 pr-3 text-fg-subtle">—</td>
                    <td className="py-2.5 pr-3 text-right text-fg-subtle">1</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums text-fg-muted">
                      {formatPaise(order.otherChargesPaise)}
                    </td>
                    <td className="py-2.5 text-right font-medium tabular-nums text-fg">
                      {formatPaise(order.otherChargesPaise)}
                    </td>
                  </tr>
                ) : null}

                <tr className="border-t border-line-strong">
                  <td colSpan={4} className="pt-3 font-semibold text-fg">
                    Order total
                  </td>
                  <td className="pt-3 text-right font-semibold tabular-nums text-fg">
                    {formatPaise(order.amountPaise)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Lifecycle timeline */}
      <section className="card space-y-3 p-5" aria-labelledby="order-timeline-heading">
        <h2 id="order-timeline-heading" className="text-[15px] font-semibold text-fg">
          Timeline
        </h2>
        <ol className="divide-y divide-line">
          {order.timeline.map((step) => (
            <li
              key={step.key}
              className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[12.5px]"
            >
              <span className={step.done ? "font-medium text-fg" : "text-fg-subtle"}>
                {step.done ? "✓ " : "○ "}
                {step.label}
              </span>
              <span className="font-mono text-[11.5px] text-fg-muted">
                {formatDateTime(step.at)}
              </span>
            </li>
          ))}
        </ol>
      </section>

      {/* Related audit events */}
      <section className="card space-y-3 p-5" aria-labelledby="order-audit-heading">
        <h2 id="order-audit-heading" className="text-[15px] font-semibold text-fg">
          Audit events
        </h2>
        {auditEvents.length === 0 ? (
          <p className="text-[13px] text-fg-muted">No audit events recorded for this order yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px]">
              <thead className="border-b border-line font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
                <tr>
                  <th className="py-2 pr-3">Time</th>
                  <th className="py-2 pr-3">Event</th>
                  <th className="py-2 pr-3">Actor</th>
                  <th className="py-2 pr-3">Result</th>
                  <th className="py-2">IP (masked)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {auditEvents.map((ev) => (
                  <tr key={ev.id}>
                    <td className="py-2.5 pr-3 whitespace-nowrap font-mono text-[11.5px] text-fg-muted">
                      {formatDateTime(ev.createdAt)}
                    </td>
                    <td className="py-2.5 pr-3 font-medium text-fg">{ev.eventLabel}</td>
                    <td className="py-2.5 pr-3 font-mono text-[11.5px] text-fg-muted">
                      {ev.actorId}
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge tone={ev.outcome === "failure" ? "solid" : "line"}>
                        {ev.outcome}
                      </Badge>
                    </td>
                    <td className="py-2.5 font-mono text-[11.5px] text-fg-subtle">
                      {ev.ipMasked}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function DetailRow({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
      <dt className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-fg-subtle">{label}</dt>
      <dd
        className={
          mono
            ? "break-all font-mono text-[12.5px] text-fg"
            : "text-[13.5px] font-medium text-fg"
        }
      >
        {value}
      </dd>
    </div>
  );
}
