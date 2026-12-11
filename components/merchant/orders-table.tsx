"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActionProgress, useActionProgress } from "@/components/ui/action-progress";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LiquidCopy } from "@/components/ui/liquid-copy";
import { WhatsAppSupportLink } from "@/components/ui/whatsapp-support-link";
import { inputClass } from "@/components/admin/form-controls";
import { TwoFactorSetupNotice, useStepUpAction } from "@/components/merchant/step-up-modal";
import {
  MAX_BULK_DELETE_ORDER_IDS,
  isOrderDeletable,
  type SafeOrderDetailView,
} from "@/lib/orders/details-core";
import { formatPaise } from "@/lib/money";
import { buildOrderSupportMessage } from "@/lib/support";

export interface DashboardOrderListItem extends SafeOrderDetailView {
  checkoutUrl: string | null;
}

type StatusFilter = "all" | "paid" | "pending" | "expired";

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
  const router = useRouter();
  const { needs2faSetup, executeWithStepUp, stepUpModal } = useStepUpAction();
  const deleteProgress = useActionProgress(2000);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [fadingIds, setFadingIds] = useState<Set<string>>(() => new Set());
  const [optimisticallyRemovedIds, setOptimisticallyRemovedIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [lastAttemptIds, setLastAttemptIds] = useState<string[]>([]);

  const selectAllRef = useRef<HTMLInputElement | null>(null);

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
      if (optimisticallyRemovedIds.has(order.orderId)) {
        return false;
      }
      if (statusFilter !== "all" && order.status !== statusFilter) {
        return false;
      }
      if (query && !order.externalOrderId.toLowerCase().includes(query)) {
        return false;
      }
      if (categoryFilter !== "all") {
        const hasCat = order.items.some((item) => item.category === categoryFilter);
        if (!hasCat) return false;
      }
      return true;
    });
  }, [orders, optimisticallyRemovedIds, search, statusFilter, categoryFilter]);

  const eligibleVisibleIds = useMemo(
    () => filtered.filter((o) => isOrderDeletable(o)).map((o) => o.orderId),
    [filtered],
  );

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedEligibleCount = selectedIds.length;
  const allVisibleSelected =
    eligibleVisibleIds.length > 0 && eligibleVisibleIds.every((id) => selectedSet.has(id));
  const someVisibleSelected =
    eligibleVisibleIds.some((id) => selectedSet.has(id)) && !allVisibleSelected;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected]);

  // Prune selection and optimistic removals after server refresh delivers updated rows.
  useEffect(() => {
    const liveIds = new Set(orders.map((o) => o.orderId));
    setOptimisticallyRemovedIds((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set<string>();
      for (const id of prev) {
        if (liveIds.has(id)) next.add(id);
      }
      return next.size === prev.size ? prev : next;
    });

    const validEligible = new Set(orders.filter((o) => isOrderDeletable(o)).map((o) => o.orderId));
    setSelectedIds((prev) => {
      const next = prev.filter((id) => validEligible.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [orders]);

  useEffect(() => {
    if (!confirmOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !deleting) {
        setConfirmOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmOpen, deleting]);

  function toggleRow(order: DashboardOrderListItem) {
    if (!isOrderDeletable(order)) return;
    deleteProgress.reset();
    setSelectedIds((prev) => {
      if (prev.includes(order.orderId)) {
        return prev.filter((id) => id !== order.orderId);
      }
      if (prev.length >= MAX_BULK_DELETE_ORDER_IDS) {
        deleteProgress.fail(
          `You can select up to ${MAX_BULK_DELETE_ORDER_IDS} expired orders at once.`,
          "checking",
        );
        return prev;
      }
      return [...prev, order.orderId];
    });
  }

  function toggleSelectAllVisible() {
    deleteProgress.reset();
    if (allVisibleSelected) {
      const visibleSet = new Set(eligibleVisibleIds);
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
      return;
    }

    setSelectedIds((prev) => {
      const merged = new Set(prev);
      for (const id of eligibleVisibleIds) {
        if (merged.size >= MAX_BULK_DELETE_ORDER_IDS) break;
        merged.add(id);
      }
      return Array.from(merged);
    });
  }

  async function runBulkDelete(targetIds: string[]) {
    if (targetIds.length === 0 || deleting) return;
    setDeleting(true);
    setConfirmOpen(false);
    setLastAttemptIds(targetIds);

    // Fade matching rows out optimistically right away; restore immediately if refused.
    setFadingIds(new Set(targetIds));
    deleteProgress.start();

    try {
      const response = await executeWithStepUp(
        () =>
          fetch("/api/dashboard/orders/bulk-delete", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ orderIds: targetIds }),
          }),
        { onPhase: (p) => deleteProgress.setPhase(p) },
      );

      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        deleted?: string[];
        skipped?: Array<{ id: string; reason: string }>;
      };

      if (!response.ok || !data.ok) {
        setFadingIds(new Set());
        if (data.error === "STEP_UP_REQUIRED") {
          deleteProgress.fail("Two-factor verification cancelled.", "verifying_2fa");
        } else if (data.error === "2FA_REQUIRED_SETUP") {
          deleteProgress.fail("Enable 2FA first in merchant settings.", "checking");
        } else {
          deleteProgress.fail(data.error ?? "Could not delete selected orders.", "working");
        }
        return;
      }

      const deletedList = Array.isArray(data.deleted) ? data.deleted : [];
      const skippedCount = Array.isArray(data.skipped) ? data.skipped.length : 0;

      if (deletedList.length > 0) {
        setOptimisticallyRemovedIds((prev) => {
          const next = new Set(prev);
          for (const id of deletedList) next.add(id);
          return next;
        });
      }
      setFadingIds(new Set());
      setSelectedIds([]);

      deleteProgress.setPhase("refreshing");
      router.refresh();

      const deletedCount = deletedList.length;
      const doneText =
        skippedCount > 0
          ? `Done: ${deletedCount} order${deletedCount === 1 ? "" : "s"} deleted (${skippedCount} skipped)`
          : `Done: ${deletedCount} order${deletedCount === 1 ? "" : "s"} deleted`;
      deleteProgress.succeed(doneText);
    } catch {
      setFadingIds(new Set());
      deleteProgress.fail("Network error. Please try again.", "working");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-4">
      {stepUpModal}
      <TwoFactorSetupNotice visible={needs2faSetup} />

      {/* Search, status filter, and item category filter */}
      <div className="card grid gap-3 p-4 sm:grid-cols-[1fr_170px_200px]">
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
            Status
          </span>
          <select
            aria-label="Filter by order status"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
            className={inputClass}
          >
            <option value="all">All statuses</option>
            <option value="paid">Paid</option>
            <option value="pending">Pending</option>
            <option value="expired">Expired</option>
          </select>
        </label>

        <label className="block space-y-1">
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
            Item category
          </span>
          <select
            aria-label="Filter by item category"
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

      {/* Bulk selection bar */}
      {selectedEligibleCount > 0 ? (
        <div
          role="region"
          aria-label="Bulk expired order actions"
          className="card flex flex-wrap items-center justify-between gap-3 border-accent/50 bg-accent-soft px-4 py-3"
        >
          <span className="text-[13px] font-semibold text-fg">
            {selectedEligibleCount} selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setSelectedIds([])}
              disabled={deleting}
            >
              Clear
            </Button>
            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              disabled={deleting}
              className="inline-flex min-h-9 items-center justify-center rounded-lg border border-danger/50 bg-surface px-3.5 text-[12.5px] font-semibold text-danger transition-colors hover:bg-danger/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger"
            >
              Delete selected
            </button>
          </div>
        </div>
      ) : null}

      <ActionProgress
        progress={deleteProgress}
        refreshLabel="Refreshing list"
        onRetry={
          lastAttemptIds.length > 0 ? () => void runBulkDelete(lastAttemptIds) : undefined
        }
      />

      {/* Confirmation dialog */}
      {confirmOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-delete-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div className="card w-full max-w-md space-y-4 p-5 shadow-2xl">
            <div className="space-y-1.5">
              <h2 id="bulk-delete-title" className="text-base font-semibold text-fg">
                Delete {selectedEligibleCount} expired order{selectedEligibleCount === 1 ? "" : "s"}?
              </h2>
              <p className="text-[13px] leading-relaxed text-fg-muted">
                Delete {selectedEligibleCount} expired order{selectedEligibleCount === 1 ? "" : "s"}? This cannot be undone from the dashboard.
              </p>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setConfirmOpen(false)}
                disabled={deleting}
              >
                Cancel
              </Button>
              <button
                type="button"
                onClick={() => void runBulkDelete(selectedIds)}
                disabled={deleting}
                className="inline-flex min-h-9 items-center justify-center rounded-lg border border-danger/60 bg-danger px-4 text-[13px] font-semibold text-ink transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {deleting ? "Deleting…" : "Confirm delete"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {filtered.length === 0 ? (
        <div className="card p-5 text-center text-[13px] text-fg-muted">
          No matching orders found for the current filters.
        </div>
      ) : (
        <>
          {/* Mobile select-all helper when expired orders exist */}
          {eligibleVisibleIds.length > 0 ? (
            <div className="flex items-center justify-between px-1 md:hidden">
              <label className="inline-flex items-center gap-2 text-[12.5px] font-medium text-fg-muted">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={toggleSelectAllVisible}
                  className="h-4 w-4 rounded border-line-strong accent-accent"
                />
                Select all expired ({eligibleVisibleIds.length})
              </label>
            </div>
          ) : null}

          {/* Desktop table */}
          <div className="card hidden overflow-x-auto md:block">
            <table className="w-full text-left text-[12.5px]">
              <thead className="border-b border-line font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
                <tr>
                  <th className="w-10 px-4 py-3">
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      checked={allVisibleSelected}
                      disabled={eligibleVisibleIds.length === 0 || deleting}
                      onChange={toggleSelectAllVisible}
                      aria-label="Select all expired orders on this page"
                      title={
                        eligibleVisibleIds.length === 0
                          ? "Only expired orders can be deleted"
                          : "Select all expired orders"
                      }
                      className="h-4 w-4 rounded border-line-strong accent-accent disabled:cursor-not-allowed disabled:opacity-40"
                    />
                  </th>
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
                  const deletable = isOrderDeletable(order);
                  const checked = deletable && selectedSet.has(order.orderId);
                  const isFading = fadingIds.has(order.orderId);
                  const primaryCategories = Array.from(
                    new Set(order.items.map((item) => item.category).filter(Boolean)),
                  ).slice(0, 2);

                  return (
                    <tr
                      key={order.orderId}
                      className={`transition-opacity duration-200 motion-reduce:transition-none ${
                        isFading ? "pointer-events-none opacity-30" : "hover:bg-surface-hover/50"
                      }`}
                    >
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!deletable || deleting}
                          onChange={() => toggleRow(order)}
                          aria-label={
                            deletable
                              ? `Select expired order ${order.externalOrderId}`
                              : `Cannot select ${order.status} order ${order.externalOrderId}`
                          }
                          title={deletable ? "Select expired order" : "Only expired orders can be deleted"}
                          className="h-4 w-4 rounded border-line-strong accent-accent disabled:cursor-not-allowed disabled:opacity-35"
                        />
                      </td>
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
                          <WhatsAppSupportLink
                      message={buildOrderSupportMessage({
                        externalOrderId: order.externalOrderId,
                        amountPaise: order.amountPaise,
                        status: order.status,
                      })}
                      variant="ghost"
                    />
                    {order.status === "pending" && order.checkoutUrl ? (
                            <LiquidCopy
                              value={order.checkoutUrl}
                              label="Copy checkout link"
                              copiedLabel="Copied"
                              size="sm"
                              variant="ghost"
                            />
                          ) : null}
                          <WhatsAppSupportLink
                            message={buildOrderSupportMessage({
                              externalOrderId: order.externalOrderId,
                              amountPaise: order.amountPaise,
                              status: order.status,
                            })}
                            label="Support"
                            variant="ghost"
                          />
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
              const deletable = isOrderDeletable(order);
              const checked = deletable && selectedSet.has(order.orderId);
              const isFading = fadingIds.has(order.orderId);
              return (
                <li
                  key={order.orderId}
                  className={`card space-y-2.5 p-4 transition-opacity duration-200 motion-reduce:transition-none ${
                    isFading ? "pointer-events-none opacity-30" : ""
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <label className="flex min-w-0 items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!deletable || deleting}
                        onChange={() => toggleRow(order)}
                        aria-label={
                          deletable
                            ? `Select expired order ${order.externalOrderId}`
                            : `Cannot select ${order.status} order ${order.externalOrderId}`
                        }
                        title={deletable ? "Select expired order" : "Only expired orders can be deleted"}
                        className="h-4 w-4 shrink-0 rounded border-line-strong accent-accent disabled:cursor-not-allowed disabled:opacity-35"
                      />
                      <span className="break-all font-mono text-[13px] font-medium text-fg">
                        {order.externalOrderId}
                      </span>
                    </label>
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
                    <WhatsAppSupportLink
                      message={buildOrderSupportMessage({
                        externalOrderId: order.externalOrderId,
                        amountPaise: order.amountPaise,
                        status: order.status,
                      })}
                      variant="ghost"
                    />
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
