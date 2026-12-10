"use client";

import { useState, type FormEvent } from "react";
import { AdminCard, inputClass } from "@/components/admin/form-controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useRegisterRefreshHandler } from "@/components/ui/refresh-context";
import type {
  AuditActionGroup,
  AuditOutcome,
  SafeAuditLogView,
} from "@/lib/audit/log-core";

function formatEventTime(iso: string): string {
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

function ResultChip({ outcome }: { outcome: AuditOutcome }) {
  if (outcome === "failure") {
    return (
      <span className="inline-flex items-center rounded-full border border-danger/45 bg-danger/10 px-2.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-danger">
        Failure
      </span>
    );
  }
  return <Badge tone="line">Success</Badge>;
}

export function AuditLogsViewer({
  initialItems,
  initialNextCursor,
  viewerRole,
}: {
  initialItems: SafeAuditLogView[];
  initialNextCursor: string | null;
  viewerRole: "super_admin" | "admin" | "merchant";
}) {
  const isAdminViewer = viewerRole === "super_admin" || viewerRole === "admin";

  const [items, setItems] = useState<SafeAuditLogView[]>(initialItems);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);

  const [group, setGroup] = useState<"" | AuditActionGroup>("");
  const [outcome, setOutcome] = useState<"" | AuditOutcome>("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [merchantFilter, setMerchantFilter] = useState("");

  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function buildParams(cursorValue: string | null): URLSearchParams {
    const params = new URLSearchParams();
    params.set("limit", "25");
    if (group) params.set("group", group);
    if (outcome) params.set("outcome", outcome);
    if (fromDate) params.set("from", fromDate);
    if (toDate) params.set("to", toDate);
    if (isAdminViewer && merchantFilter.trim()) {
      params.set("merchantId", merchantFilter.trim());
    }
    if (cursorValue) {
      params.set("cursor", cursorValue);
    }
    return params;
  }

  async function fetchLogs(cursorValue: string | null, append: boolean, throwOnError = false) {
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError(null);

    try {
      const params = buildParams(cursorValue);
      const res = await fetch(`/api/dashboard/audit-logs?${params.toString()}`, {
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as {
        items?: SafeAuditLogView[];
        nextCursor?: string | null;
        error?: string;
      };

      if (!res.ok || !Array.isArray(json.items)) {
        const msg = json.error ?? "Could not load audit logs.";
        setError(msg);
        if (throwOnError) throw new Error(msg);
        return;
      }

      setItems((prev) => (append ? [...prev, ...json.items!] : json.items!));
      setNextCursor(json.nextCursor ?? null);
    } catch (err) {
      if (err instanceof Error && err.message && throwOnError) {
        throw err;
      }
      setError("Network error while loading audit logs.");
      if (throwOnError) {
        throw new Error("Network error while loading audit logs.");
      }
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }

  useRegisterRefreshHandler(async () => {
    await fetchLogs(null, false, true);
  });

  function onApplyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void fetchLogs(null, false);
  }

  function onResetFilters() {
    setGroup("");
    setOutcome("");
    setFromDate("");
    setToDate("");
    setMerchantFilter("");
    setError(null);
    setLoading(true);
    fetch("/api/dashboard/audit-logs?limit=25", { cache: "no-store" })
      .then(async (res) => {
        const json = (await res.json().catch(() => ({}))) as {
          items?: SafeAuditLogView[];
          nextCursor?: string | null;
          error?: string;
        };
        if (!res.ok || !Array.isArray(json.items)) {
          setError(json.error ?? "Could not load audit logs.");
          return;
        }
        setItems(json.items);
        setNextCursor(json.nextCursor ?? null);
      })
      .catch(() => setError("Network error while loading audit logs."))
      .finally(() => setLoading(false));
  }

  return (
    <div className="space-y-5">
      <AdminCard
        title="Filter activity"
        description="Append-only security, forwarding, order, and moderation events retained for 90 days."
      >
        <form onSubmit={onApplyFilters} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label htmlFor="audit-group" className="mb-1 block text-[11.5px] font-medium text-fg-muted">
              Event group
            </label>
            <select
              id="audit-group"
              value={group}
              onChange={(event) => setGroup(event.target.value as "" | AuditActionGroup)}
              className={inputClass}
            >
              <option value="">All events</option>
              <option value="security">Security</option>
              <option value="orders">Orders</option>
              <option value="forwarding">Forwarding</option>
              {isAdminViewer ? <option value="admin">Admin</option> : null}
            </select>
          </div>

          <div>
            <label htmlFor="audit-outcome" className="mb-1 block text-[11.5px] font-medium text-fg-muted">
              Result
            </label>
            <select
              id="audit-outcome"
              value={outcome}
              onChange={(event) => setOutcome(event.target.value as "" | AuditOutcome)}
              className={inputClass}
            >
              <option value="">All results</option>
              <option value="success">Success</option>
              <option value="failure">Failure</option>
            </select>
          </div>

          <div>
            <label htmlFor="audit-from" className="mb-1 block text-[11.5px] font-medium text-fg-muted">
              From date
            </label>
            <input
              id="audit-from"
              type="date"
              value={fromDate}
              onChange={(event) => setFromDate(event.target.value)}
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="audit-to" className="mb-1 block text-[11.5px] font-medium text-fg-muted">
              To date
            </label>
            <input
              id="audit-to"
              type="date"
              value={toDate}
              onChange={(event) => setToDate(event.target.value)}
              className={inputClass}
            />
          </div>

          {isAdminViewer ? (
            <div>
              <label htmlFor="audit-merchant" className="mb-1 block text-[11.5px] font-medium text-fg-muted">
                Merchant ID
              </label>
              <input
                id="audit-merchant"
                type="text"
                spellCheck={false}
                placeholder="Optional merchant ID"
                value={merchantFilter}
                onChange={(event) => setMerchantFilter(event.target.value)}
                className={inputClass}
              />
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-5">
            <Button type="submit" variant="primary" size="sm" disabled={loading}>
              {loading ? "Loading…" : "Apply filters"}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={onResetFilters} disabled={loading}>
              Reset
            </Button>
          </div>
        </form>
      </AdminCard>

      {error ? (
        <div
          role="alert"
          className="ds-input border border-danger/45 bg-surface px-4 py-3 text-[13px] text-danger"
        >
          {error}
        </div>
      ) : null}

      {loading ? (
        <div className="card p-6 text-center text-sm text-fg-muted" aria-live="polite">
          Loading audit logs…
        </div>
      ) : items.length === 0 ? (
        <div className="card space-y-2 p-6 text-center">
          <p className="text-base font-semibold text-fg">No audit events found</p>
          <p className="text-[13px] text-fg-muted">
            No recorded events match your selected filters yet.
          </p>
        </div>
      ) : (
        <>
          {/* Desktop table */}
          <div className="card hidden overflow-x-auto md:block">
            <table className="w-full text-left text-[12.5px]">
              <thead className="border-b border-line font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
                <tr>
                  <th className="px-4 py-3">Time</th>
                  <th className="px-4 py-3">Event</th>
                  {isAdminViewer ? <th className="px-4 py-3">Merchant</th> : null}
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Result</th>
                  <th className="px-4 py-3">IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {items.map((item) => (
                  <tr key={item.id} className="hover:bg-surface-hover/50">
                    <td className="whitespace-nowrap px-4 py-3 text-fg-muted">
                      {formatEventTime(item.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-fg">{item.eventLabel}</p>
                      <p className="font-mono text-[10.5px] text-fg-subtle">{item.action}</p>
                    </td>
                    {isAdminViewer ? (
                      <td className="px-4 py-3 font-mono text-[11.5px] text-fg-muted">
                        {item.merchantId || "—"}
                      </td>
                    ) : null}
                    <td className="px-4 py-3 font-mono text-[11.5px] text-fg">
                      {item.actorId}
                    </td>
                    <td className="px-4 py-3">
                      <ResultChip outcome={item.outcome} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-[11.5px] text-fg-muted">
                      {item.ipMasked}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile card list */}
          <ul className="space-y-3 md:hidden">
            {items.map((item) => (
              <li key={item.id} className="card space-y-2.5 p-4 text-[12.5px]">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-fg">{item.eventLabel}</p>
                    <p className="font-mono text-[10.5px] text-fg-subtle">{item.action}</p>
                  </div>
                  <ResultChip outcome={item.outcome} />
                </div>

                <dl className="grid grid-cols-2 gap-2 border-t border-line pt-2 text-[11.5px]">
                  <div>
                    <dt className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-fg-subtle">
                      Time
                    </dt>
                    <dd className="text-fg-muted">{formatEventTime(item.createdAt)}</dd>
                  </div>
                  <div>
                    <dt className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-fg-subtle">
                      IP
                    </dt>
                    <dd className="font-mono text-fg-muted">{item.ipMasked}</dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-fg-subtle">
                      Actor
                    </dt>
                    <dd className="break-all font-mono text-fg">{item.actorId}</dd>
                  </div>
                  {isAdminViewer && item.merchantId ? (
                    <div className="col-span-2">
                      <dt className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-fg-subtle">
                        Merchant
                      </dt>
                      <dd className="break-all font-mono text-fg-muted">{item.merchantId}</dd>
                    </div>
                  ) : null}
                </dl>
              </li>
            ))}
          </ul>

          {nextCursor ? (
            <div className="flex justify-center pt-1">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void fetchLogs(nextCursor, true)}
                disabled={loadingMore}
              >
                {loadingMore ? "Loading more…" : "Load more"}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
