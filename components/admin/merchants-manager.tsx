"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useRegisterRefreshHandler } from "@/components/ui/refresh-context";
import { inputClass, textareaClass } from "@/components/admin/form-controls";
import { TwoFactorSetupNotice, useStepUpAction } from "@/components/merchant/step-up-modal";
import {
  ADMIN_ACTION_TIMEOUT_MESSAGE,
  ADMIN_ACTION_TIMEOUT_MS,
  type AdminActionPhase,
  applyOptimisticMerchantUpdate,
  formatConfirmActionButtonLabel,
  getMerchantDisplaySummary,
} from "@/lib/admin/merchants-ui-helpers";
import type {
  AdminBanView,
  AdminMerchantView,
  MerchantStatus,
} from "@/lib/models/gateway-types";
import type { AdminMerchantsQueryResult } from "@/lib/models/merchants";
import type { AdminMerchantAction } from "@/lib/validation-gateway";
import { cn } from "@/lib/utils";

type FilterStatus = "all" | MerchantStatus;
type ModalAction = AdminMerchantAction | "ban" | "unban";

interface AuditLogEntry {
  id: string;
  actor: string;
  action: string;
  note: string;
  ip: string;
  createdAt: string;
}

function formatStamp(value: string | null): string {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return value;
  }
}

function statusBadgeTone(status: MerchantStatus): "solid" | "line" | "quiet" {
  if (status === "approved") return "solid";
  if (status === "pending") return "line";
  return "quiet";
}

export function MerchantsManager({
  initialData,
  viewerRole = "super_admin",
}: {
  initialData: AdminMerchantsQueryResult;
  viewerRole?: "super_admin" | "admin";
}) {
  const router = useRouter();
  const isSuperAdmin = viewerRole === "super_admin";
  const { needs2faSetup, executeWithStepUp, stepUpModal } = useStepUpAction();

  const [data, setData] = useState<AdminMerchantsQueryResult>(initialData);
  const [statusFilter, setStatusFilter] = useState<FilterStatus>("all");
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [page, setPage] = useState(initialData.page);
  const [loadingList, setLoadingList] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Detail drawer state
  const [drawerMerchant, setDrawerMerchant] = useState<AdminMerchantView | null>(null);
  const [drawerLogs, setDrawerLogs] = useState<AuditLogEntry[]>([]);
  const [loadingDrawer, setLoadingDrawer] = useState(false);
  const activeDrawerIdRef = useRef<string | null>(null);

  function closeDetailDrawer() {
    activeDrawerIdRef.current = null;
    setDrawerMerchant(null);
  }

  // Confirmation modal state
  const [confirmState, setConfirmState] = useState<{
    merchant?: AdminMerchantView;
    orphanBan?: AdminBanView;
    action: ModalAction;
    confirmEmail: string;
    note: string;
    phase: AdminActionPhase;
    submitting: boolean;
    error: string | null;
  } | null>(null);
  const activeActionAbortRef = useRef<AbortController | null>(null);

  async function fetchList(
    nextFilter: FilterStatus,
    nextSearch: string,
    nextPage: number,
    throwOnError = false,
  ) {
    setLoadingList(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        status: nextFilter,
        page: String(nextPage),
        pageSize: String(data.pageSize),
      });
      if (nextSearch.trim()) params.set("q", nextSearch.trim());

      const response = await fetch(`/api/admin/merchants?${params.toString()}`, {
        cache: "no-store",
      });
      const json = (await response.json().catch(() => ({}))) as Partial<AdminMerchantsQueryResult> & {
        error?: string;
      };

      if (!response.ok || !Array.isArray(json.items)) {
        const msg = json.error ?? "Failed to load merchants.";
        setError(msg);
        if (throwOnError) throw new Error(msg);
        return;
      }

      setData(json as AdminMerchantsQueryResult);
      setPage(json.page ?? nextPage);
    } catch (err) {
      if (err instanceof Error && throwOnError) {
        throw err;
      }
      setError("Network error while loading merchants.");
      if (throwOnError) {
        throw new Error("Network error while loading merchants.");
      }
    } finally {
      setLoadingList(false);
    }
  }

  useRegisterRefreshHandler(async () => {
    await fetchList(statusFilter, appliedSearch, page, true);
    if (drawerMerchant) {
      void openDetailDrawer(drawerMerchant);
    }
    router.refresh();
  });

  async function openDetailDrawer(merchant: AdminMerchantView) {
    activeDrawerIdRef.current = merchant.id;
    setDrawerMerchant(merchant);
    setDrawerLogs([]);
    setLoadingDrawer(true);
    try {
      const response = await fetch(
        `/api/admin/merchants?detailId=${encodeURIComponent(merchant.id)}`,
        { cache: "no-store" },
      );
      const json = (await response.json().catch(() => ({}))) as {
        merchant?: AdminMerchantView;
        auditLogs?: AuditLogEntry[];
      };
      if (activeDrawerIdRef.current !== merchant.id) return;
      if (response.ok && json.merchant) {
        setDrawerMerchant(json.merchant);
        setDrawerLogs(json.auditLogs ?? []);
      }
    } finally {
      if (activeDrawerIdRef.current === merchant.id) {
        setLoadingDrawer(false);
      }
    }
  }

  async function refreshDrawerAuditOnly(merchantId: string) {
    try {
      const response = await fetch(
        `/api/admin/merchants?detailId=${encodeURIComponent(merchantId)}`,
        { cache: "no-store" },
      );
      const json = (await response.json().catch(() => ({}))) as {
        merchant?: AdminMerchantView;
        auditLogs?: AuditLogEntry[];
      };
      if (activeDrawerIdRef.current !== merchantId) return;
      if (response.ok && json.merchant) {
        setDrawerMerchant(json.merchant);
        setDrawerLogs(json.auditLogs ?? []);
      }
    } catch {
      /* keep optimistic drawer data cleanly if background refresh fails */
    }
  }

  // Escape closes confirmation modal first, then drawer.
  useEffect(() => {
    if (!confirmState && !drawerMerchant) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (confirmState) {
        if (!confirmState.submitting) setConfirmState(null);
      } else if (drawerMerchant) {
        closeDetailDrawer();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmState, drawerMerchant]);

  function onFilterChange(next: FilterStatus) {
    setStatusFilter(next);
    fetchList(next, appliedSearch, 1);
  }

  function onSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAppliedSearch(searchInput);
    fetchList(statusFilter, searchInput, 1);
  }

  function startAction(merchant: AdminMerchantView, action: ModalAction) {
    setConfirmState({
      merchant,
      action,
      confirmEmail: "",
      note: "",
      phase: "idle",
      submitting: false,
      error: null,
    });
  }

  function startOrphanUnban(orphanBan: AdminBanView) {
    setConfirmState({
      orphanBan,
      action: "unban",
      confirmEmail: "",
      note: "",
      phase: "idle",
      submitting: false,
      error: null,
    });
  }

  async function submitConfirmedAction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!confirmState || confirmState.submitting) return;

    const currentConfirm = confirmState;
    const trimmedNote = currentConfirm.note.trim();

    if (currentConfirm.action === "ban") {
      if (!currentConfirm.merchant) return;
      const expectedConfirm = getMerchantDisplaySummary(currentConfirm.merchant)
        .emailLabel.trim()
        .toLowerCase();
      if (currentConfirm.confirmEmail.trim().toLowerCase() !== expectedConfirm) {
        setConfirmState({
          ...currentConfirm,
          error: "Typed identifier does not match this merchant.",
        });
        return;
      }
      if (trimmedNote.length < 3 || trimmedNote.length > 200) {
        setConfirmState({
          ...currentConfirm,
          error: "Ban reason must be between 3 and 200 characters.",
        });
        return;
      }
    } else if (currentConfirm.action === "reject" || currentConfirm.action === "suspend") {
      if (trimmedNote.length < 3) {
        setConfirmState({
          ...currentConfirm,
          error: `Please provide a reason (at least 3 characters) to ${currentConfirm.action} this account.`,
        });
        return;
      }
    }

    const controller = new AbortController();
    activeActionAbortRef.current = controller;
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, ADMIN_ACTION_TIMEOUT_MS);

    const setPhase = (nextPhase: AdminActionPhase) => {
      setConfirmState((prev) =>
        prev ? { ...prev, phase: nextPhase, submitting: true, error: null } : prev,
      );
    };

    setPhase("checking");

    try {
      const doAction = async (): Promise<Response> => {
        setPhase("saving");
        if (currentConfirm.action === "ban" && currentConfirm.merchant) {
          return fetch(
            `/api/admin/merchants/${encodeURIComponent(currentConfirm.merchant.id)}/ban`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                confirmEmail: currentConfirm.confirmEmail.trim(),
                reason: trimmedNote,
              }),
              signal: controller.signal,
            },
          );
        }
        if (currentConfirm.action === "unban") {
          if (currentConfirm.orphanBan) {
            return fetch(
              `/api/admin/merchants/${encodeURIComponent(currentConfirm.orphanBan.id)}/unban`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ isBanRecordId: true, note: trimmedNote }),
                signal: controller.signal,
              },
            );
          }
          if (currentConfirm.merchant) {
            return fetch(
              `/api/admin/merchants/${encodeURIComponent(currentConfirm.merchant.id)}/unban`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ note: trimmedNote }),
                signal: controller.signal,
              },
            );
          }
        }
        if (!currentConfirm.merchant) {
          throw new Error("Missing merchant target");
        }
        if (currentConfirm.action === "approve") {
          return fetch(
            `/api/admin/merchants/${encodeURIComponent(currentConfirm.merchant.id)}/grant-access`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ note: trimmedNote }),
              signal: controller.signal,
            },
          );
        }
        if (currentConfirm.action === "suspend") {
          return fetch(
            `/api/admin/merchants/${encodeURIComponent(currentConfirm.merchant.id)}/revoke-access`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ note: trimmedNote }),
              signal: controller.signal,
            },
          );
        }
        return fetch("/api/admin/merchants", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            merchantId: currentConfirm.merchant.id,
            action: currentConfirm.action,
            note: trimmedNote,
          }),
          signal: controller.signal,
        });
      };

      const needsStepUp =
        currentConfirm.action === "suspend" ||
        currentConfirm.action === "reactivate" ||
        currentConfirm.action === "ban" ||
        currentConfirm.action === "unban";
      const response = needsStepUp
        ? await executeWithStepUp(doAction, {
            onPhase: (stepPhase) => {
              setPhase(stepPhase === "working" ? "saving" : "checking");
            },
          })
        : await doAction();

      const json = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        merchant?: AdminMerchantView | null;
        previousStatus?: MerchantStatus;
      };

      const actionSucceeded =
        response.ok &&
        (currentConfirm.action === "unban" ? json.ok !== false : Boolean(json.merchant));

      if (!actionSucceeded) {
        if (json.error === "2FA_REQUIRED_SETUP" || json.error === "STEP_UP_REQUIRED") {
          setConfirmState((prev) =>
            prev
              ? {
                  ...prev,
                  phase: "idle",
                  submitting: false,
                  error:
                    json.error === "2FA_REQUIRED_SETUP"
                      ? "Enable two-factor authentication first in Settings."
                      : "Two-factor verification required to continue.",
                }
              : null,
          );
          return;
        }
        setConfirmState((prev) =>
          prev
            ? {
                ...prev,
                phase: "idle",
                submitting: false,
                error: json.error ?? "Action failed.",
              }
            : null,
        );
        return;
      }

      setPhase("done");

      if (currentConfirm.action === "unban" && currentConfirm.orphanBan && !json.merchant) {
        const targetBanId = currentConfirm.orphanBan.id;
        setData((prev) => ({
          ...prev,
          orphanBans: (prev.orphanBans ?? []).filter((b) => b.id !== targetBanId),
          counts: {
            ...prev.counts,
            banned: Math.max(0, prev.counts.banned - 1),
          },
        }));
        setConfirmState(null);
        return;
      }

      if (json.merchant) {
        const updatedMerchant = json.merchant;
        setData((prev) => {
          const next = applyOptimisticMerchantUpdate(
            prev,
            updatedMerchant,
            statusFilter,
            json.previousStatus,
          );
          return {
            ...next,
            orphanBans:
              currentConfirm.action === "unban"
                ? (prev.orphanBans ?? []).filter((b) => b.merchantId !== updatedMerchant.id)
                : prev.orphanBans ?? [],
          };
        });
        if (drawerMerchant?.id === updatedMerchant.id) {
          setDrawerMerchant(updatedMerchant);
          void refreshDrawerAuditOnly(updatedMerchant.id);
        }
      }
      setConfirmState(null);
    } catch {
      setConfirmState((prev) =>
        prev
          ? {
              ...prev,
              phase: "idle",
              submitting: false,
              error: timedOut ? ADMIN_ACTION_TIMEOUT_MESSAGE : "Network error. Try again.",
            }
          : null,
      );
    } finally {
      clearTimeout(timeoutId);
      if (activeActionAbortRef.current === controller) {
        activeActionAbortRef.current = null;
      }
    }
  }

  const tabs: Array<{ key: FilterStatus; label: string; count: number }> = [
    { key: "all", label: "Active", count: data.counts.all },
    { key: "pending", label: "Pending", count: data.counts.pending },
    { key: "approved", label: "Approved", count: data.counts.approved },
    { key: "rejected", label: "Rejected", count: data.counts.rejected },
    { key: "suspended", label: "Suspended", count: data.counts.suspended },
    { key: "banned", label: "Banned", count: data.counts.banned },
  ];

  const orphanBans = statusFilter === "banned" ? data.orphanBans ?? [] : [];

  return (
    <div className="space-y-5">
      {/* Status summary counts */}
      <TwoFactorSetupNotice visible={needs2faSetup} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <SummaryTile label="Pending" value={data.counts.pending} />
        <SummaryTile label="Approved" value={data.counts.approved} />
        <SummaryTile label="Rejected" value={data.counts.rejected} />
        <SummaryTile label="Suspended" value={data.counts.suspended} />
      </div>

      {/* Filters & search */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter merchants by status">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={statusFilter === tab.key}
              onClick={() => onFilterChange(tab.key)}
              className={cn(
                "ds-btn min-h-10 border px-3 text-[12.5px] font-medium transition-colors",
                statusFilter === tab.key
                  ? "border-accent bg-accent text-on-accent"
                  : "border-line bg-surface text-fg-muted hover:border-line-strong hover:text-fg",
              )}
            >
              {tab.label} ({tab.count})
            </button>
          ))}
        </div>

        <form onSubmit={onSearchSubmit} className="flex w-full gap-2 lg:max-w-sm">
          <input
            type="search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search email, Discord, or UPI…"
            aria-label="Search merchants"
            className={inputClass}
          />
          <Button type="submit" variant="secondary" size="sm" className="shrink-0">
            Search
          </Button>
        </form>
      </div>

      {error ? (
        <p role="alert" className="ds-input border border-line-strong bg-surface-hover px-3 py-2 text-[12.5px] text-fg">
          {error}
        </p>
      ) : null}

      {data.items.length === 0 && orphanBans.length === 0 ? (
        <div className="card p-8 text-center">
          <p className="text-sm font-medium text-fg">No merchants match this filter</p>
          <p className="mt-1 text-[12.5px] text-fg-subtle">
            Try switching the status tab or clearing your search query.
          </p>
        </div>
      ) : (
        <>
          {data.items.length > 0 ? (
            <>
              {/* Desktop table */}
              <div className="card hidden overflow-x-auto md:block">
            <table className="w-full text-left text-[12.5px]">
              <thead className="border-b border-line font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
                <tr>
                  <th className="px-4 py-3">Discord</th>
                  <th className="px-4 py-3">Merchant</th>
                  <th className="px-4 py-3">UPI ID</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Requested</th>
                  <th className="px-4 py-3">Reviewed</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.items.map((merchant) => {
                  const display = getMerchantDisplaySummary(merchant);
                  return (
                  <tr key={merchant.id} className="hover:bg-surface-hover/50">
                    <td className="px-4 py-3 align-top">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="font-medium text-fg">{display.discordLabel}</p>
                        {display.isGoogle ? <Badge tone="line">Google</Badge> : null}
                      </div>
                      <p className="font-mono text-[11px] text-fg-subtle">
                        {merchant.discordId || (display.isGoogle ? `ID · ${merchant.id.slice(-6).toUpperCase()}` : "No Discord ID")}
                      </p>
                    </td>
                    <td className="px-4 py-3 align-top">
                      <p className="font-medium text-fg">
                        {merchant.businessName || display.primaryName}
                      </p>
                      <p className="break-all text-fg-muted">{display.emailLabel}</p>
                    </td>
                    <td className="px-4 py-3 align-top font-mono text-fg">{merchant.upiId || "—"}</td>
                    <td className="px-4 py-3 align-top">
                      <div className="flex flex-wrap gap-1">
                        <Badge tone={statusBadgeTone(merchant.status)}>{merchant.status}</Badge>
                        {merchant.pendingUpiChange ? (
                          <Badge tone="line">UPI change</Badge>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top text-fg-muted">
                      {formatStamp(merchant.requestedAt)}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <p className="text-fg-muted">{formatStamp(merchant.reviewedAt)}</p>
                      {merchant.reviewedBy ? (
                        <p className="font-mono text-[10.5px] text-fg-subtle">
                          by {merchant.reviewedBy}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 align-top text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openDetailDrawer(merchant)}
                        >
                          Details
                        </Button>
                        <MerchantActionButtons
                          merchant={merchant}
                          isSuperAdmin={isSuperAdmin}
                          onAction={startAction}
                        />
                        <DeleteActionButton
                          merchantId={merchant.id}
                          isSuperAdmin={isSuperAdmin}
                        />
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile cards (<768px) */}
          <ul className="space-y-3 md:hidden">
            {data.items.map((merchant) => {
              const display = getMerchantDisplaySummary(merchant);
              return (
              <li key={merchant.id} className="card space-y-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate text-[14px] font-semibold text-fg">
                        {display.primaryName}
                      </p>
                      {display.isGoogle ? <Badge tone="line">Google</Badge> : null}
                    </div>
                    <p className="truncate text-[12px] text-fg-muted">{display.emailLabel}</p>
                  </div>
                  <Badge tone={statusBadgeTone(merchant.status)}>{merchant.status}</Badge>
                </div>

                <dl className="space-y-1 text-[12px]">
                  <div className="flex justify-between gap-2">
                    <dt className="text-fg-subtle">{display.isGoogle && !merchant.discordId ? "Sign-in" : "Discord"}</dt>
                    <dd className="truncate font-mono text-fg">
                      {merchant.discordUsername
                        ? `@${merchant.discordUsername} (${merchant.discordId})`
                        : merchant.discordId || display.discordLabel}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-fg-subtle">UPI</dt>
                    <dd className="break-all font-mono text-fg">{merchant.upiId || "—"}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-fg-subtle">Requested</dt>
                    <dd className="text-fg-muted">{formatStamp(merchant.requestedAt)}</dd>
                  </div>
                  {merchant.reviewedAt ? (
                    <div className="flex justify-between gap-2">
                      <dt className="text-fg-subtle">Reviewed</dt>
                      <dd className="text-fg-muted">
                        {formatStamp(merchant.reviewedAt)}
                        {merchant.reviewedBy ? ` (${merchant.reviewedBy})` : ""}
                      </dd>
                    </div>
                  ) : null}
                </dl>

                <div className="flex flex-wrap gap-2 pt-1">
                  <Button variant="secondary" size="sm" onClick={() => openDetailDrawer(merchant)}>
                    Details
                  </Button>
                  <MerchantActionButtons
                    merchant={merchant}
                    isSuperAdmin={isSuperAdmin}
                    onAction={startAction}
                  />
                  <DeleteActionButton
                    merchantId={merchant.id}
                    isSuperAdmin={isSuperAdmin}
                  />
                </div>
              </li>
              );
            })}
          </ul>
            </>
          ) : null}

          {orphanBans.length > 0 ? (
            <div className="card space-y-3 p-4 sm:p-5">
              <div>
                <h2 className="text-sm font-semibold text-fg">
                  Banned identities from deleted merchants ({orphanBans.length})
                </h2>
                <p className="text-[12px] text-fg-subtle">
                  These identities remain blocked even though their merchant records were deleted.
                </p>
              </div>
              <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
                {orphanBans.map((ban) => (
                  <li
                    key={ban.id}
                    className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="quiet">{ban.identityType}</Badge>
                        <span className="break-all font-mono text-[12.5px] text-fg">
                          {ban.displayHint}
                        </span>
                      </div>
                      <p className="text-[12px] text-fg-muted">Reason: {ban.reason || "—"}</p>
                      <p className="font-mono text-[11px] text-fg-subtle">
                        Banned {formatStamp(ban.bannedAt)}
                      </p>
                    </div>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={!isSuperAdmin}
                      title={!isSuperAdmin ? "Super admin only" : undefined}
                      onClick={() => startOrphanUnban(ban)}
                    >
                      Unban
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* Pagination */}
          {data.totalPages > 1 ? (
            <div className="flex items-center justify-between gap-3 pt-1">
              <p className="font-mono text-[11px] text-fg-subtle">
                Page {page} of {data.totalPages} ({data.total} results)
              </p>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={loadingList || page <= 1}
                  onClick={() => fetchList(statusFilter, appliedSearch, page - 1)}
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={loadingList || page >= data.totalPages}
                  onClick={() => fetchList(statusFilter, appliedSearch, page + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </>
      )}

      {/* Detail Drawer */}
      {drawerMerchant ? (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Merchant request details"
        >
          <div
            aria-hidden="true"
            onClick={closeDetailDrawer}
            className="fixed inset-0 bg-black/60 backdrop-blur-[2px]"
          />
          <div className="relative z-10 flex h-full w-full max-w-lg flex-col border-l border-line-strong bg-ink-raised shadow-2xl">
            <div className="flex h-14 items-center justify-between border-b border-line px-5">
              <div className="flex min-w-0 items-center gap-2">
                <h2 className="truncate text-[15px] font-semibold text-fg">
                  {getMerchantDisplaySummary(drawerMerchant).primaryName}
                </h2>
                {getMerchantDisplaySummary(drawerMerchant).isGoogle ? (
                  <Badge tone="line">Google</Badge>
                ) : null}
              </div>
              <button
                type="button"
                onClick={closeDetailDrawer}
                aria-label="Close detail drawer"
                className="ds-btn inline-flex h-10 w-10 items-center justify-center border border-line bg-surface text-fg hover:bg-surface-hover"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge tone={statusBadgeTone(drawerMerchant.status)}>
                  {drawerMerchant.status}
                </Badge>
                <span className="font-mono text-[11px] text-fg-subtle">
                  ID: {drawerMerchant.id}
                </span>
              </div>

              <dl className="divide-y divide-line rounded-xl border border-line bg-surface text-[12.5px]">
                <DrawerRow
                  label={getMerchantDisplaySummary(drawerMerchant).isGoogle && !drawerMerchant.discordId ? "Sign-in" : "Discord"}
                  value={
                    drawerMerchant.discordUsername
                      ? `@${drawerMerchant.discordUsername} (${drawerMerchant.discordId ?? "—"})`
                      : drawerMerchant.discordId || getMerchantDisplaySummary(drawerMerchant).discordLabel
                  }
                  mono
                />
                <DrawerRow
                  label={getMerchantDisplaySummary(drawerMerchant).isGoogle ? "Google account" : "Email"}
                  value={getMerchantDisplaySummary(drawerMerchant).emailLabel}
                />
                <DrawerRow label="UPI ID" value={drawerMerchant.upiId || "Not set yet"} mono />
                <DrawerRow
                  label="Business name"
                  value={drawerMerchant.businessName || "Not provided"}
                />
                <DrawerRow label="Requested at" value={formatStamp(drawerMerchant.requestedAt)} />
                <DrawerRow label="Reviewed at" value={formatStamp(drawerMerchant.reviewedAt)} />
                <DrawerRow
                  label="Reviewed by"
                  value={drawerMerchant.reviewedBy || "—"}
                  mono
                />
                <DrawerRow
                  label="API Key"
                  value={drawerMerchant.hasApiKey ? "Issued" : "Not issued"}
                />
              </dl>

              <div className="space-y-1.5">
                <p className="font-mono text-[10px] uppercase tracking-[0.15em] text-fg-subtle">
                  Access reason
                </p>
                <p className="ds-input whitespace-pre-line border border-line bg-surface px-3 py-2.5 text-[13px] text-fg-muted">
                  {drawerMerchant.requestReason || "No reason submitted."}
                </p>
              </div>

              {drawerMerchant.pendingUpiChange ? (
                <div className="space-y-3 rounded-xl border border-accent/40 bg-accent-soft p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg">
                      Pending UPI ID change
                    </p>
                    <Badge tone="solid">Cooldown</Badge>
                  </div>
                  <div className="space-y-1 text-[12px]">
                    <p className="text-fg-muted">
                      Current: <code className="font-mono text-fg">{drawerMerchant.upiId}</code>
                    </p>
                    <p className="text-fg-muted">
                      Requested:{" "}
                      <code className="font-mono text-fg">
                        {drawerMerchant.pendingUpiChange.newUpi}
                      </code>
                    </p>
                    <p className="text-fg-muted">
                      Active from:{" "}
                      <span className="text-fg">
                        {formatStamp(drawerMerchant.pendingUpiChange.effectiveAt)}
                      </span>
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => startAction(drawerMerchant, "approve_upi")}
                    >
                      Approve UPI now
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => startAction(drawerMerchant, "cancel_upi")}
                    >
                      Cancel UPI change
                    </Button>
                  </div>
                </div>
              ) : null}

              {drawerMerchant.reviewNote ? (
                <div className="space-y-1.5">
                  <p className="font-mono text-[10px] uppercase tracking-[0.15em] text-fg-subtle">
                    Latest review note
                  </p>
                  <p className="ds-input whitespace-pre-line border border-line-strong bg-surface-hover px-3 py-2.5 text-[13px] text-fg">
                    {drawerMerchant.reviewNote}
                  </p>
                </div>
              ) : null}

              {drawerMerchant.status === "banned" ? (
                <div className="space-y-2 rounded-xl border border-line-strong bg-surface-hover p-3.5 text-[12.5px]">
                  <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
                    Banned account
                  </p>
                  <p className="text-fg">
                    Banned on {formatStamp(drawerMerchant.bannedAt ?? null)}
                    {drawerMerchant.bannedBy ? ` by ${drawerMerchant.bannedBy}` : ""}
                  </p>
                  {drawerMerchant.banReason ? (
                    <p className="text-fg-muted">Reason: {drawerMerchant.banReason}</p>
                  ) : null}
                  {drawerMerchant.banPreviousStatus ? (
                    <p className="text-[11.5px] text-fg-subtle">
                      Previous status: {drawerMerchant.banPreviousStatus}
                    </p>
                  ) : null}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  <MerchantActionButtons
                    merchant={drawerMerchant}
                    isSuperAdmin={isSuperAdmin}
                    onAction={startAction}
                  />
                </div>
                <DeleteActionButton
                  merchantId={drawerMerchant.id}
                  isSuperAdmin={isSuperAdmin}
                />
              </div>

              <div className="space-y-2 border-t border-line pt-4">
                <p className="font-mono text-[10px] uppercase tracking-[0.15em] text-fg-subtle">
                  Past actions
                </p>
                {loadingDrawer ? (
                  <p className="text-[12px] text-fg-subtle">Loading audit history…</p>
                ) : drawerLogs.length === 0 ? (
                  <p className="text-[12px] text-fg-subtle">No recorded actions yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {drawerLogs.map((entry) => (
                      <li
                        key={entry.id}
                        className="rounded-lg border border-line bg-surface px-3 py-2 text-[12px]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono font-medium text-fg">{entry.action}</span>
                          <span className="text-fg-subtle">{formatStamp(entry.createdAt)}</span>
                        </div>
                        <p className="mt-0.5 font-mono text-[11px] text-fg-muted">
                          Actor: {entry.actor} · IP: {entry.ip}
                        </p>
                        {entry.note ? (
                          <p className="mt-1 text-fg-muted">Note: {entry.note}</p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Confirmation dialog */}
      {confirmState ? (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Confirm ${confirmState.action}`}
        >
          <div
            aria-hidden="true"
            onClick={() => !confirmState.submitting && setConfirmState(null)}
            className="fixed inset-0 bg-black/70 backdrop-blur-[2px]"
          />
          <form
            onSubmit={submitConfirmedAction}
            autoComplete="off"
            className="card relative z-10 w-full max-w-md space-y-4 border-line-strong bg-ink-raised p-5 shadow-2xl"
          >
            <div>
              <h3 className="text-base font-semibold capitalize text-fg">
                Confirm {confirmState.action}
              </h3>
              {confirmState.merchant ? (
                <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[13px] text-fg-muted">
                  <span>Merchant:</span>
                  <strong className="font-medium text-fg">
                    {getMerchantDisplaySummary(confirmState.merchant).emailLabel}
                  </strong>
                  {getMerchantDisplaySummary(confirmState.merchant).isGoogle ? (
                    <Badge tone="line">Google</Badge>
                  ) : confirmState.merchant.discordUsername ? (
                    <span>(@{confirmState.merchant.discordUsername})</span>
                  ) : null}
                </p>
              ) : confirmState.orphanBan ? (
                <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[13px] text-fg-muted">
                  <span>Identity:</span>
                  <strong className="font-mono text-fg">{confirmState.orphanBan.displayHint}</strong>
                </p>
              ) : null}
            </div>

            {confirmState.action === "ban" && confirmState.merchant ? (
              <div>
                <label
                  htmlFor="ban-confirm-identifier"
                  className="mb-1.5 block text-[12px] font-medium text-fg-muted"
                >
                  Type &ldquo;{getMerchantDisplaySummary(confirmState.merchant).emailLabel}&rdquo; to confirm
                </label>
                <input
                  id="ban-confirm-identifier"
                  name="banConfirmIdentifier"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  disabled={confirmState.submitting}
                  value={confirmState.confirmEmail}
                  onChange={(event) =>
                    setConfirmState({
                      ...confirmState,
                      confirmEmail: event.target.value,
                      error: null,
                    })
                  }
                  placeholder={getMerchantDisplaySummary(confirmState.merchant).emailLabel}
                  className={inputClass}
                />
              </div>
            ) : null}

            <div>
              <label
                htmlFor="moderation-note"
                className="mb-1.5 block text-[12px] font-medium text-fg-muted"
              >
                {confirmState.action === "reject" ||
                confirmState.action === "suspend" ||
                confirmState.action === "ban"
                  ? "Reason (required)"
                  : "Note (optional)"}
              </label>
              <textarea
                key={`${confirmState.merchant?.id ?? confirmState.orphanBan?.id ?? "ban"}:${confirmState.action}`}
                id="moderation-note"
                name="adminModerationNote"
                rows={3}
                maxLength={confirmState.action === "ban" ? 200 : 400}
                autoComplete="off"
                data-lpignore="true"
                data-1p-ignore="true"
                disabled={confirmState.submitting}
                value={confirmState.note}
                onChange={(event) =>
                  setConfirmState({ ...confirmState, note: event.target.value, error: null })
                }
                placeholder={
                  confirmState.action === "reject" ||
                  confirmState.action === "suspend" ||
                  confirmState.action === "ban"
                    ? "Explain clearly why this action is being taken…"
                    : "Optional internal or review note…"
                }
                className={textareaClass}
              />
            </div>

            {confirmState.error ? (
              <p role="alert" className="text-[12px] text-fg">
                {confirmState.error}
              </p>
            ) : null}

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={confirmState.submitting}
                onClick={() => setConfirmState(null)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={confirmState.submitting}>
                {formatConfirmActionButtonLabel(confirmState.action, confirmState.phase)}
              </Button>
            </div>
          </form>
        </div>
      ) : null}

      {stepUpModal}
    </div>
  );
}

function SummaryTile({ label, value }: { label: string; value: number }) {
  return (
    <div className="card p-4">
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-fg">{value}</p>
    </div>
  );
}

function DrawerRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
      <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">{label}</dt>
      <dd className={mono ? "break-all font-mono text-fg" : "break-all text-fg-muted"}>{value}</dd>
    </div>
  );
}

function DeleteActionButton({
  merchantId,
  isSuperAdmin,
}: {
  merchantId: string;
  isSuperAdmin: boolean;
}) {
  if (!isSuperAdmin) {
    return (
      <Button
        variant="secondary"
        size="sm"
        disabled
        title="Super admin only"
      >
        Delete (clear all data)
      </Button>
    );
  }
  return (
    <Link
      href={`/admin/merchants/${encodeURIComponent(merchantId)}/delete`}
      className="ds-btn inline-flex min-h-9 items-center border border-line-strong bg-surface px-3 text-[12.5px] font-medium text-fg transition-colors hover:bg-surface-hover"
    >
      Delete (clear all data)
    </Link>
  );
}

function MerchantActionButtons({
  merchant,
  isSuperAdmin,
  onAction,
}: {
  merchant: AdminMerchantView;
  isSuperAdmin: boolean;
  onAction: (merchant: AdminMerchantView, action: ModalAction) => void;
}) {
  if (merchant.status === "banned") {
    return (
      <Button
        variant="primary"
        size="sm"
        disabled={!isSuperAdmin}
        title={!isSuperAdmin ? "Super admin only" : undefined}
        onClick={() => onAction(merchant, "unban")}
      >
        Unban
      </Button>
    );
  }

  const banButton = (
    <Button
      variant="secondary"
      size="sm"
      disabled={!isSuperAdmin}
      title={!isSuperAdmin ? "Super admin only" : undefined}
      onClick={() => onAction(merchant, "ban")}
    >
      Ban
    </Button>
  );

  if (merchant.status === "pending") {
    return (
      <>
        <Button variant="primary" size="sm" onClick={() => onAction(merchant, "approve")}>
          Approve
        </Button>
        <Button variant="secondary" size="sm" onClick={() => onAction(merchant, "reject")}>
          Reject
        </Button>
        {banButton}
      </>
    );
  }
  if (merchant.status === "approved") {
    return (
      <>
        {isSuperAdmin ? (
          <Button variant="secondary" size="sm" onClick={() => onAction(merchant, "suspend")}>
            Revoke access
          </Button>
        ) : null}
        {banButton}
      </>
    );
  }
  if (merchant.status === "deleted") {
    return null;
  }
  return (
    <>
      {isSuperAdmin ? (
        <Button variant="primary" size="sm" onClick={() => onAction(merchant, "reactivate")}>
          Reactivate
        </Button>
      ) : null}
      {banButton}
    </>
  );
}
