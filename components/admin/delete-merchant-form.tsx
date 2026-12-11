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
import { Button } from "@/components/ui/button";
import { TwoFactorSetupNotice, useStepUpAction } from "@/components/merchant/step-up-modal";

export interface DeleteMerchantSummary {
  id: string;
  email: string;
  discordUsername: string;
  discordId: string | null;
  upiId: string;
  businessName: string;
  status: string;
  paidOrders: number;
  pendingOrders: number;
  unmatchedPayments: number;
}

const CONFIRMATION_LABELS = [
  "I understand the merchant's API key stops working immediately.",
  "I understand the merchant can no longer log in.",
  "I understand this action cannot be undone.",
] as const;

const SOFT_DELETE_STEP_DEFS = [
  { id: "permission", label: "Checking permission" },
  { id: "revoke", label: "Revoking API key and login" },
  { id: "orders", label: "Expiring pending orders" },
  { id: "audit", label: "Saving audit log" },
  { id: "done", label: "Done" },
] as const;

export function DeleteMerchantForm({ merchant }: { merchant: DeleteMerchantSummary }) {
  const router = useRouter();
  const [checks, setChecks] = useState<[boolean, boolean, boolean]>([false, false, false]);
  const [confirmEmail, setConfirmEmail] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [steps, setSteps] = useState<ProgressStep[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const { needs2faSetup, executeWithStepUp, stepUpModal } = useStepUpAction();

  const allChecked = checks[0] && checks[1] && checks[2];
  const emailMatches =
    confirmEmail.trim().toLowerCase() === merchant.email.trim().toLowerCase();
  const canSubmit = allChecked && emailMatches && !submitting && !successMessage;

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
      SOFT_DELETE_STEP_DEFS.map((step, index) => ({
        id: step.id,
        label: step.label,
        status: index === 0 ? "running" : "pending",
      })),
    );

    try {
      const response = await executeWithStepUp(() =>
        fetch(`/api/admin/merchants/${encodeURIComponent(merchant.id)}/delete`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            confirmEmail: confirmEmail.trim(),
            confirmations: checks,
            note: note.trim(),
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
        stepDefs: SOFT_DELETE_STEP_DEFS,
        serverSteps: data.steps,
        ok,
        failedStep: data.failedStep ?? "permission",
        onUpdate: setSteps,
      });

      if (!ok) {
        setError(data.error ?? "Could not delete merchant.");
        setSubmitting(false);
        return;
      }

      setSuccessMessage("Merchant soft deleted");
      setTimeout(() => {
        router.replace("/admin/merchants");
        router.refresh();
      }, 1500);
    } catch {
      setSteps(
        SOFT_DELETE_STEP_DEFS.map((step, index) => ({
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
        title="Merchant summary"
        description="Soft delete revokes credentials and expires pending orders, while preserving paid orders, payments, and audit logs."
        actions={<Badge tone="line">{merchant.status}</Badge>}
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
          <SummaryRow label="Paid orders" value={String(merchant.paidOrders)} />
          <SummaryRow label="Pending orders" value={String(merchant.pendingOrders)} />
          <SummaryRow label="Unmatched payments" value={String(merchant.unmatchedPayments)} />
        </dl>

        <p className="mt-4 rounded-xl border border-line-strong bg-surface-hover px-3.5 py-2.5 text-[12px] leading-relaxed text-fg-muted">
          <strong className="font-medium text-fg">Admin note:</strong> The email stays reserved
          until you permanently delete this merchant from the Deleted tab.
        </p>
      </AdminCard>

      <AdminCard
        title="Confirm soft delete"
        description="Complete every check below and type the exact merchant email to proceed."
      >
        <form onSubmit={onSubmit} autoComplete="off" className="space-y-4" noValidate>
          <fieldset className="space-y-2.5" disabled={submitting || Boolean(successMessage)}>
            <legend className="sr-only">Deletion acknowledgements</legend>
            {CONFIRMATION_LABELS.map((label, index) => {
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
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--ds-accent)]"
                  />
                  <span>{label}</span>
                </label>
              );
            })}
          </fieldset>

          <Field
            label={`Type "${merchant.email}" to confirm`}
            htmlFor="delete-confirm-email"
          >
            <input
              id="delete-confirm-email"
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

          <Field label="Deletion reason / internal note (optional)" htmlFor="delete-note">
            <textarea
              id="delete-note"
              name="adminDeleteNote"
              rows={2}
              maxLength={400}
              autoComplete="off"
              data-lpignore="true"
              data-1p-ignore="true"
              disabled={submitting || Boolean(successMessage)}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Optional reason recorded in auditLogs…"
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
              <Button type="submit" variant="primary" size="md" disabled={!canSubmit}>
                Delete merchant
              </Button>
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
