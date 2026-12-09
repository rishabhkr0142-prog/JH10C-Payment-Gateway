"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { LiquidCopy } from "@/components/ui/liquid-copy";
import { inputClass } from "@/components/admin/form-controls";
import type { SafeOrderDetailView } from "@/lib/orders/details-core";
import { formatPaise } from "@/lib/money";

export interface DashboardOrderListItem extends SafeOrderDetailView {
  checkoutUrl: string | null;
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

export function OrdersTable({ orders }: { orders: DashboardOrderListItem[] }) {
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const order of orders) {
      for (const item of order.items) {
        if (item.category) set.add(item.category);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [orders]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return orders.filter((order) => {
      if (query && !order.externalOrderId.toLowerCase().includes(query)) {
        return false;
      }
      if (categoryFilter !== "all") {
        const hasCat = order.items.some((item) => item.category === categoryFilter);
        if (!hasCat) return false;
      }
      return true;
    });
  }, [orders, search, categoryFilter]);

  return (
    <div className="space-y-4">
      {/* Search by externalOrderId & category filter */}
      <div className="card grid gap-3 p-4 sm:grid-cols-[1fr_220px]">
        <label className="block space-y-1">
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
            Search external order ID
          </span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Filter by externalOrderId…"
            className={inputClass}
          />
        </label>

        <label className="block space-y-1">
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
            Item category
          </span>
          <select
            value={categoryFilter}
            onChange={(event) => setCategoryFilter(event.target.value)}
            className={inputClass}
          >
            <option value="all">All categories</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </label>
      </div>

      {filtered.length === 0 ? (
        <div className="card p-5 text-center text-[13px] text-fg-muted">
          No matching orders found for the current filters.
        </div>
      ) : (
        <>
          {/* Desktop table */}
          <div className="card hidden overflow-x-auto md:block">
            <table className="w-full text-left text-[12.5px]">
              <thead className="border-b border-line font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
                <tr>
                  <th className="px-4 py-3">External Order ID</th>
                  <th className="px-4 py-3">Summary</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">UTR (last 4)</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filtered.map((order) => {
                  const detailHref = `/dashboard/orders/${encodeURIComponent(order.orderId)}`;
                  const primaryCategories = Array.from(
                    new Set(order.items.map((item) => item.category).filter(Boolean)),
                  ).slice(0, 2);
                  return (
                    <tr key={order.orderId} className="hover:bg-surface-hover/50">
                      <td className="px-4 py-3 font-mono text-fg">{order.externalOrderId}</td>
                      <td className="px-4 py-3 text-fg-muted">
                        <p className="max-w-[220px] truncate text-fg">{order.description}</p>
                        {primaryCategories.length > 0 ? (
                          <p className="mt-0.5 font-mono text-[10.5px] text-fg-subtle">
                            {primaryCategories.join(" · ")}
                            {order.items.length > 0 ? ` (${order.items.length} items)` : ""}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 font-medium tabular-nums text-fg">
                        {formatPaise(order.amountPaise)}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={order.status === "paid" ? "solid" : "line"}>
                          {order.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 font-mono text-fg-muted">
                        {order.utrLast4 ?? "—"}
                      </td>
                      <td className="px-4 py-3 text-fg-muted">
                        {formatCreatedAt(order.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-2">
                          {order.status === "pending" && order.checkoutUrl ? (
                            <LiquidCopy
                              value={order.checkoutUrl}
                              label="Copy checkout link"
                              copiedLabel="Copied"
                              size="sm"
                              variant="ghost"
                            />
                          ) : null}
                          <Link
                            href={detailHref}
                            className="inline-flex min-h-9 items-center rounded-lg border border-line bg-surface px-3 text-[12px] font-medium text-fg transition-colors hover:border-line-strong hover:bg-surface-hover"
                          >
                            View
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile card list (<768px) */}
          <ul className="space-y-3 md:hidden">
            {filtered.map((order) => {
              const detailHref = `/dashboard/orders/${encodeURIComponent(order.orderId)}`;
              return (
                <li key={order.orderId} className="card space-y-2.5 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <span className="break-all font-mono text-[13px] font-medium text-fg">
                      {order.externalOrderId}
                    </span>
                    <Badge tone={order.status === "paid" ? "solid" : "line"}>
                      {order.status}
                    </Badge>
                  </div>
                  <p className="text-[12.5px] text-fg-muted">{order.description}</p>
                  <dl className="space-y-1 text-[12px]">
                    <div className="flex justify-between gap-2">
                      <dt className="text-fg-subtle">Amount</dt>
                      <dd className="font-medium tabular-nums text-fg">
                        {formatPaise(order.amountPaise)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-fg-subtle">Submitted UTR</dt>
                      <dd className="font-mono text-fg-muted">{order.utrLast4 ?? "—"}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-fg-subtle">Created</dt>
                      <dd className="text-right text-fg-muted">{formatCreatedAt(order.createdAt)}</dd>
                    </div>
                  </dl>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Link
                      href={detailHref}
                      className="inline-flex min-h-10 flex-1 items-center justify-center rounded-lg border border-line-strong bg-surface px-3 text-[12.5px] font-medium text-fg transition-colors hover:bg-surface-hover"
                    >
                      View
                    </Link>
                    {order.status === "pending" && order.checkoutUrl ? (
                      <LiquidCopy
                        value={order.checkoutUrl}
                        label="Copy checkout link"
                        copiedLabel="Copied"
                        size="sm"
                        variant="secondary"
                      />
                    ) : null}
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
