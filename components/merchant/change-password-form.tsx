"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AdminCard, Field, inputClass } from "@/components/admin/form-controls";
import { TwoFactorSetupNotice, useStepUpAction } from "@/components/merchant/step-up-modal";
import { Button } from "@/components/ui/button";

export function ChangePasswordForm({
  passwordChangedAt,
}: {
  passwordChangedAt: string | null;
}) {
  const router = useRouter();
  const { needs2faSetup, executeWithStepUp, stepUpModal } = useStepUpAction();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    if (!currentPassword) {
      setError("Enter your current password.");
      return;
    }
    if (newPassword.length < 10) {
      setError("New password must be at least 10 characters.");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError("New passwords do not match.");
      return;
    }
    if (newPassword === currentPassword) {
      setError("New password must be different from your current password.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await executeWithStepUp(() =>
        fetch("/api/merchant/password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            currentPassword,
            newPassword,
            confirmNewPassword,
          }),
        }),
      );

      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
      };

      if (!response.ok) {
        if (data.error === "STEP_UP_REQUIRED") {
          setError("Two-factor verification cancelled.");
        } else if (data.error !== "2FA_REQUIRED_SETUP") {
          setError(data.error ?? "Could not update password.");
        }
        return;
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      setSuccess(
        data.message ?? "Password updated. Other merchant sessions have been signed out.",
      );
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AdminCard
      title="Change password"
      description={
        passwordChangedAt
          ? `Last changed ${new Date(passwordChangedAt).toLocaleString("en-IN")}. Changing your password signs out other active merchant sessions.`
          : "Changing your password invalidates all other active merchant sessions."
      }
    >
      {stepUpModal}
      <form onSubmit={onSubmit} className="max-w-md space-y-4" noValidate>
        <Field label="Current password" htmlFor="pw-current">
          <input
            id="pw-current"
            type="password"
            autoComplete="current-password"
            required
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            placeholder="••••••••••"
            className={inputClass}
          />
        </Field>

        <Field label="New password" htmlFor="pw-new" hint="Minimum 10 characters.">
          <input
            id="pw-new"
            type="password"
            autoComplete="new-password"
            required
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            placeholder="••••••••••"
            className={inputClass}
          />
        </Field>

        <Field label="Confirm new password" htmlFor="pw-confirm">
          <input
            id="pw-confirm"
            type="password"
            autoComplete="new-password"
            required
            value={confirmNewPassword}
            onChange={(event) => setConfirmNewPassword(event.target.value)}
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
          {submitting ? "Updating password…" : "Update password"}
        </Button>
      </form>
    </AdminCard>
  );
}
