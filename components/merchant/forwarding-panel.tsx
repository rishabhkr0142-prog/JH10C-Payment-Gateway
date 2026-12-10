"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LiquidCopy } from "@/components/ui/liquid-copy";
import { useRegisterRefreshHandler } from "@/components/ui/refresh-context";
import { TwoFactorSetupNotice, useStepUpAction } from "@/components/merchant/step-up-modal";
import { Button } from "@/components/ui/button";
import type {
  ForwardingConfirmation,
  ForwardingVerificationView,
  MerchantInboundStats,
} from "@/lib/models/gateway-types";

const POLL_INTERVAL_MS = 10_000;
const AUTO_HIDE_AFTER_OPEN_MS = 2 * 60 * 1000;

function verificationsSignature(items: readonly ForwardingVerificationView[]): string {
  return items.map((item) => `${item.id}:${item.receivedAt}:${item.expiresAt}`).join("|");
}

function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return "Never";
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

export function ForwardingPanel({
  forwardingAddress: initialAddress,
  verified,
  confirmation = null,
  initialVerifications = [],
  stats,
  canRotate = true,
}: {
  forwardingAddress: string;
  verified: boolean;
  confirmation?: ForwardingConfirmation | null;
  initialVerifications?: ForwardingVerificationView[];
  stats?: MerchantInboundStats;
  canRotate?: boolean;
}) {
  const router = useRouter();
  const { needs2faSetup, executeWithStepUp, stepUpModal } = useStepUpAction();
  const [address, setAddress] = useState(initialAddress);
  const [verifications, setVerifications] = useState<ForwardingVerificationView[]>(initialVerifications);
  const [openedAtMs, setOpenedAtMs] = useState<number | null>(null);
  const [autoHidden, setAutoHidden] = useState(false);
  const [clearingVerifications, setClearingVerifications] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);
  const [confirmingRotate, setConfirmingRotate] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [rotateError, setRotateError] = useState<string | null>(null);
  const [rotatedOnce, setRotatedOnce] = useState(false);

  const counters: MerchantInboundStats = stats ?? {
    lastReceivedAt: null,
    accepted: 0,
    ignored: 0,
    rejected: 0,
    duplicates: 0,
    rateLimited: 0,
  };

  useEffect(() => {
    setVerifications((prev) =>
      verificationsSignature(prev) === verificationsSignature(initialVerifications)
        ? prev
        : initialVerifications,
    );
  }, [initialVerifications]);

  // Reset open/auto-hide state if server clears records or a newer link arrives.
  useEffect(() => {
    if (verifications.length === 0) {
      setOpenedAtMs(null);
      setAutoHidden(false);
      setClearError(null);
      return;
    }
    if (openedAtMs !== null) {
      const latestMs = Math.max(
        ...verifications.map((item) => {
          const parsed = Date.parse(item.receivedAt);
          return Number.isFinite(parsed) ? parsed : 0;
        }),
      );
      if (latestMs > openedAtMs) {
        setOpenedAtMs(null);
        setAutoHidden(false);
      }
    }
  }, [verifications, openedAtMs]);

  // Auto-hide the pending verification card 2 minutes after clicking Open verification link.
  useEffect(() => {
    if (openedAtMs === null || autoHidden) return;
    const elapsed = Date.now() - openedAtMs;
    const remaining = Math.max(0, AUTO_HIDE_AFTER_OPEN_MS - elapsed);
    const timer = window.setTimeout(() => {
      setAutoHidden(true);
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [openedAtMs, autoHidden]);

  useEffect(() => {
    if (!canRotate) return;

    let cancelled = false;

    async function fetchVerifications() {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      try {
        const res = await fetch("/api/dashboard/forwarding-verification", {
          method: "GET",
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json().catch(() => null)) as
          | { verifications?: ForwardingVerificationView[] }
          | null;
        if (!cancelled && Array.isArray(data?.verifications)) {
          const next = data.verifications;
          setVerifications((prev) =>
            verificationsSignature(prev) === verificationsSignature(next) ? prev : next,
          );
        }
      } catch {
        // Ignore transient network errors during background polling.
      }
    }

    void fetchVerifications();
    const timer = window.setInterval(() => {
      void fetchVerifications();
    }, POLL_INTERVAL_MS);

    function handleVisibilityChange() {
      if (document.visibilityState === "visible") {
        void fetchVerifications();
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [canRotate]);

  useRegisterRefreshHandler(async () => {
    if (canRotate) {
      const res = await fetch("/api/dashboard/forwarding-verification", {
        method: "GET",
        cache: "no-store",
      });
      if (!res.ok) {
        throw new Error("Could not refresh verification state.");
      }
      const data = (await res.json().catch(() => null)) as
        | { verifications?: ForwardingVerificationView[] }
        | null;
      if (Array.isArray(data?.verifications)) {
        const next = data.verifications;
        setVerifications((prev) =>
          verificationsSignature(prev) === verificationsSignature(next) ? prev : next,
        );
      }
    }
    router.refresh();
  });

  async function handleClearVerifications() {
    if (clearingVerifications) return;
    setClearingVerifications(true);
    setClearError(null);
    try {
      const res = await fetch("/api/dashboard/forwarding-verification", {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setClearError(data.error ?? "Could not dismiss verification notice.");
        return;
      }
      setVerifications([]);
      setOpenedAtMs(null);
      setAutoHidden(false);
    } catch {
      setClearError("Network error. Please try again.");
    } finally {
      setClearingVerifications(false);
    }
  }

  async function handleRotate() {
    setRotating(true);
    setRotateError(null);

    try {
      const response = await executeWithStepUp(() =>
        fetch("/api/merchant/forwarding/rotate", {
          method: "POST",
        }),
      );
      const data = (await response.json().catch(() => ({}))) as {
        forwardingAddress?: string;
        error?: string;
      };

      if (!response.ok || !data.forwardingAddress) {
        if (data.error === "STEP_UP_REQUIRED") {
          setRotateError("Two-factor verification cancelled.");
        } else if (data.error !== "2FA_REQUIRED_SETUP") {
          setRotateError(data.error ?? "Could not rotate forwarding address.");
        }
        return;
      }

      setAddress(data.forwardingAddress);
      setConfirmingRotate(false);
      setRotatedOnce(true);
      router.refresh();
    } catch {
      setRotateError("Network error. Please try again.");
    } finally {
      setRotating(false);
    }
  }

  return (
    <section className="card min-w-0 p-5" aria-labelledby="forwarding-heading">
      {stepUpModal}
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 id="forwarding-heading" className="text-[14px] font-semibold tracking-[-0.015em] text-fg">
            Email forwarding
          </h2>
          <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
            inbound address
          </p>
        </div>
        <span
          className="inline-flex items-center gap-1.5 rounded-full border border-line px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-fg-muted"
          aria-live="polite"
        >
          <span
            aria-hidden="true"
            className={verified ? "h-1.5 w-1.5 rounded-full bg-accent" : "h-1.5 w-1.5 rounded-full bg-fg-subtle"}
          />
          {verified ? "Receipts active" : "Waiting receipts"}
        </span>
      </header>

      <div className="mt-4 space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
          <code className="ds-input flex min-h-11 min-w-0 flex-1 items-center break-all border border-line bg-surface px-3 py-2 font-mono text-[12px] leading-relaxed text-fg">
            {address || "Not assigned yet"}
          </code>
          <div className="flex items-stretch gap-2">
            <LiquidCopy value={address} label="Copy" copiedLabel="Copied" />
            {canRotate && !confirmingRotate ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setRotateError(null);
                  setConfirmingRotate(true);
                }}
              >
                Rotate
              </Button>
            ) : null}
          </div>
        </div>

        {rotatedOnce ? (
          <p className="ds-input border border-accent/40 bg-accent-soft px-3 py-2 text-[12px] text-fg">
            Address rotated. Update your Gmail forwarding address and filter — the old address stopped working immediately.
          </p>
        ) : null}

        {rotateError ? (
          <p role="alert" className="text-[12px] text-danger">
            {rotateError}
          </p>
        ) : null}

        <TwoFactorSetupNotice visible={needs2faSetup} />

        {confirmingRotate ? (
          <div className="ds-input space-y-2.5 border border-line-strong bg-surface-hover p-3">
            <p className="text-[12px] leading-relaxed text-fg-muted">
              Rotating generates a brand new forwarding address and stops the current one immediately. You will need to add the new address in Gmail again.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="primary" size="sm" onClick={handleRotate} disabled={rotating}>
                {rotating ? "Rotating…" : "Yes, rotate address"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setConfirmingRotate(false)}
                disabled={rotating}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : null}

        {verifications.length > 0 && !autoHidden ? (
          <div className="ds-input space-y-3 border border-accent/40 bg-accent-soft p-3.5" aria-live="polite">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg">
                  Gmail verification pending
                </span>
                {openedAtMs !== null ? (
                  <span className="rounded-full border border-line-strong bg-surface px-2 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.12em] text-fg-muted">
                    Link opened
                  </span>
                ) : null}
              </div>
              <span className="text-[11px] text-fg-subtle">
                {openedAtMs !== null
                  ? "This card hides in 2 minutes automatically"
                  : "Link expires in 24 hours"}
              </span>
            </div>
            <div className="space-y-2">
              {verifications.map((item) => {
                const safeHref = item.link.startsWith("https://") ? item.link : "#";
                return (
                  <div
                    key={item.id}
                    className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-2.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <p className="text-[11.5px] text-fg-muted">
                      Received {formatTimestamp(item.receivedAt)}
                    </p>
                    <a
                      href={safeHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => {
                        setOpenedAtMs(Date.now());
                        setAutoHidden(false);
                      }}
                      className="ds-btn inline-flex min-h-10 items-center justify-center bg-accent px-3.5 text-[12.5px] font-medium text-on-accent transition-colors hover:bg-accent-hover"
                    >
                      Open verification link
                    </a>
                  </div>
                );
              })}
            </div>
            {clearError ? (
              <p role="alert" className="text-[11.5px] text-danger">
                {clearError}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleClearVerifications}
                disabled={clearingVerifications}
              >
                {clearingVerifications ? "Clearing…" : "Done, I verified it"}
              </Button>
            </div>
          </div>
        ) : !confirmation ? (
          <p className="ds-input border border-line bg-surface px-3 py-2 text-[11.5px] leading-relaxed text-fg-subtle">
            No pending Gmail verification. If you add this address in Gmail, the verification link or code appears here automatically within a few seconds.
          </p>
        ) : null}

        {confirmation ? (
          <div className="ds-input space-y-2 border border-accent/40 bg-accent-soft p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
                Gmail confirmation code
              </span>
              <span className="text-[11px] text-fg-subtle">
                Received {formatTimestamp(confirmation.receivedAt)} (expires after 24h)
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <code className="font-mono text-lg font-semibold tracking-[0.12em] text-fg">
                {confirmation.code}
              </code>
              <LiquidCopy value={confirmation.code} label="Copy code" copiedLabel="Copied" />
            </div>
          </div>
        ) : null}

        <ol className="space-y-1.5 text-[12.5px] leading-relaxed text-fg-muted">
          <li>
            1. Open <strong className="font-medium text-fg">Gmail &gt; Settings &gt; Forwarding</strong>, click{" "}
            <strong className="font-medium text-fg">Add forwarding address</strong>, and paste the address above.
          </li>
          <li>
            2. Open the Gmail verification link or copy the confirmation code shown here back into Gmail.
          </li>
          <li>
            3. Create a Gmail filter: from{" "}
            <code className="font-mono text-fg">no-reply@famapp.in</code> with subject{" "}
            <code className="font-mono text-fg">You received</code> &gt; Forward to the address above.
          </li>
        </ol>

        <div className="grid grid-cols-2 gap-2 border-t border-line pt-3 sm:grid-cols-5">
          <StatCell label="Last email" value={formatTimestamp(counters.lastReceivedAt)} />
          <StatCell label="Accepted" value={String(counters.accepted)} />
          <StatCell label="Ignored" value={String(counters.ignored)} />
          <StatCell label="Rejected" value={String(counters.rejected)} />
          <StatCell label="Duplicates" value={String(counters.duplicates)} />
        </div>
      </div>
    </section>
  );
}

function StatCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-line bg-surface px-2.5 py-2">
      <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-fg-subtle">{label}</p>
      <p className="mt-1 truncate text-[12px] font-medium tabular-nums text-fg" title={value}>
        {value}
      </p>
    </div>
  );
}
