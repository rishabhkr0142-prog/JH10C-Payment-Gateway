"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AdminCard, Field, inputClass, textareaClass } from "@/components/admin/form-controls";
import {
  DeleteProgressPanel,
  replayServerSteps,
  type ProgressStep,
} from "@/components/admin/delete-progress-panel";
import { Badge } from "@/components/ui/badge";
import { TwoFactorSetupNotice, useStepUpAction } from "@/components/merchant/step-up-modal";

export interface PurgeMerchantSummary {
  id: string;
  email: string;
  discordUsername: string;
  discordId: string | null;
  upiId: string;
  businessName: string;
  deletedAt: string | null;
  paidOrders: number;
  nonPaidOrders: number;
  claimedPayments: number;
  unmatchedPayments: number;
  reviewsCount: number;
}

const PURGE_CONFIRMATION_LABELS = [
  "This removes the merchant record from the database",
  "The email and Discord ID become free for new signup",
  "This action cannot be undone",
] as const;

const PURGE_STEP_DEFS = [
  { id: "permission", label: "Checking permission" },
  { id: "audit", label: "Saving audit log" },
  { id: "records", label: "Removing orders and payments" },
  { id: "cleanup", label: "Removing reviews and rate-limit keys" },
  { id: "merchant", label: "Removing merchant record" },
  { id: "done", label: "Done" },
] as const;

export function PurgeMerchantForm({ merchant }: { merchant: PurgeMerchantSummary }) {
  const router = useRouter();
  const [checks, setChecks] = useState<[boolean, boolean, boolean]>([false, false, false]);
  const [confirmEmail, setConfirmEmail] = useState("");
  const [forcePurgeRecords, setForcePurgeRecords] = useState(false);
  const [confirmPurgeWord, setConfirmPurgeWord] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [steps, setSteps] = useState<ProgressStep[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const { needs2faSetup, executeWithStepUp, stepUpModal } = useStepUpAction();

  const hasPaidRecords = merchant.paidOrders > 0 || merchant.claimedPayments > 0;
  const allChecked = checks[0] && checks[1] && checks[2];
  const emailMatches =
    confirmEmail.trim().toLowerCase() === merchant.email.trim().toLowerCase();
  const forceOverrideReady =
    !hasPaidRecords || (forcePurgeRecords && confirmPurgeWord.trim() === "PURGE");
  const canSubmit = allChecked && emailMatches && forceOverrideReady && !submitting && !successMessage;

  function toggleCheck(index: 0 | 1 | 2) {
    if (submitting) return;
    setChecks((prev) => {
      const next: [boolean, boolean, boolean] = [...prev];
      next[index] = !next[index];
      return next;
    });
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;

    setSubmitting(true);
    setError(null);
    setSuccessMessage(null);
    setSteps(
      PURGE_STEP_DEFS.map((step, index) => ({
        id: step.id,
        label: step.label,
        status: index === 0 ? "running" : "pending",
      })),
    );

    try {
      const response = await executeWithStepUp(() =>
        fetch(`/api/admin/merchants/${encodeURIComponent(merchant.id)}/purge`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            confirmEmail: confirmEmail.trim(),
            confirmations: checks,
            note: note.trim(),
            forcePurgeRecords,
            confirmPurgeWord: confirmPurgeWord.trim(),
          }),
        }),
      );

      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        failedStep?: string;
        steps?: ProgressStep[];
      };

      const ok = Boolean(response.ok && data.ok);
      await replayServerSteps({
        stepDefs: PURGE_STEP_DEFS,
        serverSteps: data.steps,
        ok,
        failedStep: data.failedStep ?? "permission",
        onUpdate: setSteps,
      });

      if (!ok) {
        setError(data.error ?? "Could not permanently delete merchant.");
        setSubmitting(false);
        return;
      }

      setSuccessMessage("Merchant permanently deleted");
      setTimeout(() => {
        router.replace("/admin/merchants");
        router.refresh();
      }, 1500);
    } catch {
      setSteps(
        PURGE_STEP_DEFS.map((step, index) => ({
          id: step.id,
          label: step.label,
          status: index === 0 ? "failed" : "pending",
        })),
      );
      setError("Network error. Please try again.");
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <TwoFactorSetupNotice visible={needs2faSetup} />
      <AdminCard
        title="Purge summary"
        description="Removes the merchant document, non-paid orders, unmatched payments, reviews, and rate-limit keys while preserving audit logs."
        actions={<Badge tone="line">Soft deleted</Badge>}
      >
        <dl className="divide-y divide-line rounded-xl border border-line bg-surface text-[13px]">
          <SummaryRow label="Email" value={merchant.email} />
          <SummaryRow
            label="Discord"
            value={
              merchant.discordUsername
                ? `@${merchant.discordUsername} (${merchant.discordId ?? "—"})`
                : merchant.discordId || "Legacy account"
            }
            mono
          />
          <SummaryRow label="UPI ID" value={merchant.upiId} mono />
          <SummaryRow
            label="Soft deleted at"
            value={
              merchant.deletedAt
                ? new Date(merchant.deletedAt).toLocaleString("en-IN")
                : "—"
            }
          />
          <SummaryRow label="Paid orders" value={String(merchant.paidOrders)} />
          <SummaryRow label="Pending / expired orders" value={String(merchant.nonPaidOrders)} />
          <SummaryRow label="Unmatched payments" value={String(merchant.unmatchedPayments)} />
          <SummaryRow label="Reviews" value={String(merchant.reviewsCount)} />
        </dl>

        {hasPaidRecords ? (
          <p className="mt-4 rounded-xl border border-danger/40 bg-surface-hover px-3.5 py-2.5 text-[12px] leading-relaxed text-danger">
            This merchant has {merchant.paidOrders} paid order{merchant.paidOrders === 1 ? "" : "s"}
            {merchant.claimedPayments > 0
              ? ` and ${merchant.claimedPayments} matched payment record${merchant.claimedPayments === 1 ? "" : "s"}`
              : ""}
            . Records are kept by default unless you explicitly enable override and type{" "}
            <code className="font-mono font-semibold">PURGE</code> below.
          </p>
        ) : null}
      </AdminCard>

      <AdminCard
        title="Confirm permanent delete"
        description="Complete all confirmations below and type the exact merchant email."
      >
        <form onSubmit={onSubmit} autoComplete="off" className="space-y-4" noValidate>
          <fieldset className="space-y-2.5" disabled={submitting || Boolean(successMessage)}>
            <legend className="sr-only">Permanent deletion acknowledgements</legend>
            {PURGE_CONFIRMATION_LABELS.map((label, index) => {
              const i = index as 0 | 1 | 2;
              return (
                <label
                  key={label}
                  className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[13px] text-fg transition-colors hover:border-line-strong"
                >
                  <input
                    type="checkbox"
                    checked={checks[i]}
                    disabled={submitting || Boolean(successMessage)}
                    onChange={() => toggleCheck(i)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--ds-danger-bg)]"
                  />
                  <span>{label}</span>
                </label>
              );
            })}
          </fieldset>

          {hasPaidRecords ? (
            <div className="space-y-3 rounded-xl border border-danger/40 bg-surface p-3.5">
              <label className="flex min-h-10 cursor-pointer items-start gap-3 text-[13px] text-fg">
                <input
                  type="checkbox"
                  checked={forcePurgeRecords}
                  disabled={submitting || Boolean(successMessage)}
                  onChange={(event) => setForcePurgeRecords(event.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--ds-danger-bg)]"
                />
                <span>
                  Also force-remove paid orders and matched payment records for this merchant
                </span>
              </label>

              {forcePurgeRecords ? (
                <Field label='Type "PURGE" to confirm removing paid records' htmlFor="purge-confirm-word">
                  <input
                    id="purge-confirm-word"
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    disabled={submitting || Boolean(successMessage)}
                    value={confirmPurgeWord}
                    onChange={(event) => setConfirmPurgeWord(event.target.value)}
                    placeholder="PURGE"
                    className={inputClass}
                  />
                </Field>
              ) : null}
            </div>
          ) : null}

          <Field label={`Type "${merchant.email}" to confirm`} htmlFor="purge-confirm-email">
            <input
              id="purge-confirm-email"
              type="email"
              autoComplete="off"
              spellCheck={false}
              required
              disabled={submitting || Boolean(successMessage)}
              value={confirmEmail}
              onChange={(event) => setConfirmEmail(event.target.value)}
              placeholder={merchant.email}
              className={inputClass}
            />
          </Field>

          <Field label="Reason / internal note (optional)" htmlFor="purge-note">
            <textarea
              id="purge-note"
              name="adminPurgeNote"
              rows={2}
              maxLength={400}
              autoComplete="off"
              data-lpignore="true"
              data-1p-ignore="true"
              disabled={submitting || Boolean(successMessage)}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Optional note recorded in merchant.purged audit log…"
              className={textareaClass}
            />
          </Field>

          {steps ? (
            <DeleteProgressPanel
              steps={steps}
              error={error}
              successMessage={successMessage}
            />
          ) : null}

          {!submitting && !successMessage ? (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <Link
                href="/admin/merchants"
                className="ds-btn inline-flex min-h-10 items-center border border-line-strong px-4 text-[13px] font-medium text-fg-muted transition-colors hover:bg-surface-hover hover:text-fg"
              >
                Cancel
              </Link>
              <button
                type="submit"
                disabled={!canSubmit}
                className="ds-btn inline-flex min-h-10 cursor-pointer items-center justify-center bg-danger-bg px-4 text-[13px] font-medium text-white transition-colors hover:bg-danger-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                Delete permanently
              </button>
            </div>
          ) : (
            <div className="flex justify-start pt-1">
              <span
                aria-disabled="true"
                className="ds-btn inline-flex min-h-10 cursor-not-allowed items-center border border-line px-4 text-[13px] font-medium text-fg-subtle opacity-60"
              >
                Cancel
              </span>
            </div>
          )}
        </form>
      </AdminCard>
      {stepUpModal}
    </div>
  );
}

function SummaryRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
      <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">{label}</dt>
      <dd className={mono ? "break-all font-mono text-fg" : "break-all font-medium text-fg"}>
        {value}
      </dd>
    </div>
  );
}
