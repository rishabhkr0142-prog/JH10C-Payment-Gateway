"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AdminCard, Field, inputClass } from "@/components/admin/form-controls";
import { TwoFactorSetupNotice, useStepUpAction } from "@/components/merchant/step-up-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { PendingUpiChange, UpiChangeDocument } from "@/lib/models/gateway-types";

const UPI_RE = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z][a-zA-Z0-9.-]{1,64}$/;

function formatDateTime(value: string): string {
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

export function ChangeUpiForm({
  initialMaskedUpi,
  initialPending,
  cooldownHours,
  initialHistory,
}: {
  initialMaskedUpi: string;
  initialPending: PendingUpiChange | null;
  cooldownHours: number;
  initialHistory: Array<UpiChangeDocument & { id: string }>;
}) {
  const router = useRouter();
  const { needs2faSetup, executeWithStepUp, stepUpModal } = useStepUpAction();
  const [maskedUpi, setMaskedUpi] = useState(initialMaskedUpi);
  const [pending, setPending] = useState<PendingUpiChange | null>(initialPending);
  const [history, setHistory] = useState(initialHistory);

  const [newUpiId, setNewUpiId] = useState("");
  const [confirmNewUpiId, setConfirmNewUpiId] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    const normNew = newUpiId.trim().toLowerCase();
    const normConfirm = confirmNewUpiId.trim().toLowerCase();

    if (!UPI_RE.test(normNew)) {
      setError("Enter a valid UPI ID, for example 9876543210@fam.");
      return;
    }
    if (normNew !== normConfirm) {
      setError("UPI IDs do not match.");
      return;
    }
    if (!currentPassword) {
      setError("Enter your current password.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await executeWithStepUp(() =>
        fetch("/api/merchant/upi", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            newUpiId: normNew,
            confirmNewUpiId: normConfirm,
            currentPassword,
          }),
        }),
      );

      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        appliedImmediately?: boolean;
        currentMaskedUpi?: string;
        pendingUpiChange?: PendingUpiChange | null;
        history?: Array<UpiChangeDocument & { id: string }>;
      };

      if (!response.ok) {
        if (data.error === "STEP_UP_REQUIRED") {
          setError("Two-factor verification cancelled.");
        } else if (data.error !== "2FA_REQUIRED_SETUP") {
          setError(data.error ?? "Could not update UPI ID.");
        }
        return;
      }

      if (data.currentMaskedUpi) setMaskedUpi(data.currentMaskedUpi);
      setPending(data.pendingUpiChange ?? null);
      if (data.history) setHistory(data.history);

      setNewUpiId("");
      setConfirmNewUpiId("");
      setCurrentPassword("");
      setSuccess(
        data.appliedImmediately
          ? "UPI ID updated immediately."
          : `Pending change scheduled. Active from ${formatDateTime(data.pendingUpiChange?.effectiveAt ?? "")}.`,
      );
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function cancelPending() {
    setCancelling(true);
    setError(null);
    setSuccess(null);
    try {
      const response = await executeWithStepUp(() =>
        fetch("/api/merchant/upi", { method: "DELETE" }),
      );
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        if (data.error === "STEP_UP_REQUIRED") {
          setError("Two-factor verification cancelled.");
        } else if (data.error !== "2FA_REQUIRED_SETUP") {
          setError(data.error ?? "Could not cancel pending change.");
        }
        return;
      }
      setPending(null);
      setSuccess("Pending UPI change cancelled.");
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setCancelling(false);
    }
  }

  return (
    <div className="space-y-4">
      {stepUpModal}
      <AdminCard
        title="Current payout UPI ID"
        description={
          cooldownHours > 0
            ? `For security, UPI ID changes enter a ${cooldownHours}-hour cooling period unless an administrator approves immediately. Existing orders always keep the UPI snapshot created with them.`
            : "UPI changes activate immediately. Existing orders always keep the UPI snapshot created with them."
        }
        actions={<Badge tone="line">{cooldownHours > 0 ? `${cooldownHours}h cooldown` : "Instant"}</Badge>}
      >
        <div className="space-y-4">
          <div className="ds-input flex items-center justify-between border border-line bg-surface px-3.5 py-2.5">
            <span className="font-mono text-[10.5px] uppercase tracking-[0.15em] text-fg-subtle">
              Active UPI ID
            </span>
            <code className="font-mono text-[13px] font-medium text-fg">{maskedUpi}</code>
          </div>

          {pending ? (
            <div className="ds-input space-y-2.5 border border-accent/40 bg-accent-soft p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12.5px] font-medium text-fg">
                  Pending change, active from {formatDateTime(pending.effectiveAt)}
                </p>
                <Badge tone="solid">Pending</Badge>
              </div>
              <p className="font-mono text-[12px] text-fg-muted">
                Scheduled UPI: <span className="text-fg">{pending.newUpi}</span>
              </p>
              <Button variant="secondary" size="sm" onClick={cancelPending} disabled={cancelling}>
                {cancelling ? "Cancelling…" : "Cancel pending change"}
              </Button>
            </div>
          ) : null}

          <form onSubmit={onSubmit} className="max-w-md space-y-3.5" noValidate>
            <Field label="New UPI ID" htmlFor="upi-new" hint="Lowercase, format like name@fam">
              <input
                id="upi-new"
                type="text"
                inputMode="email"
                autoComplete="off"
                spellCheck={false}
                required
                value={newUpiId}
                onChange={(event) => setNewUpiId(event.target.value)}
                placeholder="newname@fam"
                className={inputClass}
              />
            </Field>

            <Field label="Confirm new UPI ID" htmlFor="upi-confirm">
              <input
                id="upi-confirm"
                type="text"
                inputMode="email"
                autoComplete="off"
                spellCheck={false}
                required
                value={confirmNewUpiId}
                onChange={(event) => setConfirmNewUpiId(event.target.value)}
                placeholder="newname@fam"
                className={inputClass}
              />
            </Field>

            <Field label="Current password" htmlFor="upi-password">
              <input
                id="upi-password"
                type="password"
                autoComplete="current-password"
                required
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                placeholder="••••••••••"
                className={inputClass}
              />
            </Field>

            {error ? (
              <p role="alert" className="ds-input border border-line-strong bg-surface-hover px-3 py-2 text-[12px] text-fg">
                {error}
              </p>
            ) : null}

            <TwoFactorSetupNotice visible={needs2faSetup} />

            {success ? (
              <p role="status" className="ds-input border border-accent/40 bg-accent-soft px-3 py-2 text-[12px] text-fg">
                {success}
              </p>
            ) : null}

            <Button type="submit" variant="primary" size="sm" disabled={submitting}>
              {submitting
                ? "Submitting…"
                : cooldownHours > 0
                  ? "Schedule UPI change"
                  : "Update UPI ID"}
            </Button>
          </form>
        </div>
      </AdminCard>

      {history.length > 0 ? (
        <AdminCard title="UPI change history" description="Past completed UPI ID updates for this store.">
          <ul className="divide-y divide-line">
            {history.map((entry) => (
              <li key={entry.id} className="flex flex-col gap-1 py-2.5 text-[12px] sm:flex-row sm:items-center sm:justify-between">
                <div className="font-mono text-fg">
                  <span className="text-fg-muted">{entry.oldUpi}</span> → <span>{entry.newUpi}</span>
                </div>
                <div className="text-fg-subtle">{formatDateTime(entry.changedAt)}</div>
              </li>
            ))}
          </ul>
        </AdminCard>
      ) : null}
    </div>
  );
}
