"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, inputClass, textareaClass } from "@/components/admin/form-controls";

const UPI_RE = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z][a-zA-Z0-9.-]{1,64}$/;

/**
 * Admin-approval merchant access request form.
 *
 * All checks run on both client (immediate feedback) and server (never trusted).
 * No API key or secret is issued until an admin approves the request.
 */
export function SignupForm({ discordUsername }: { discordUsername: string }) {
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [upiId, setUpiId] = useState("");
  const [confirmUpiId, setConfirmUpiId] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [requestReason, setRequestReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submittedMessage, setSubmittedMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const normEmail = email.trim().toLowerCase();
    const normUpi = upiId.trim().toLowerCase();
    const normConfirmUpi = confirmUpiId.trim().toLowerCase();

    if (!normEmail || !normEmail.includes("@")) {
      setError("Enter a valid email address.");
      return;
    }
    if (password.length < 10) {
      setError("Password must be at least 10 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    if (!UPI_RE.test(normUpi)) {
      setError("Enter a valid UPI ID, for example 9876543210@fam.");
      return;
    }
    if (normUpi !== normConfirmUpi) {
      setError("UPI IDs do not match.");
      return;
    }
    if (requestReason.trim().length > 300) {
      setError("Access reason must be 300 characters or fewer.");
      return;
    }

    setSubmitting(true);

    try {
      const response = await fetch("/api/merchant/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: normEmail,
          password,
          confirmPassword,
          upiId: normUpi,
          confirmUpiId: normConfirmUpi,
          businessName: businessName.trim(),
          requestReason: requestReason.trim(),
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
        redirectTo?: string;
      };

      if (!response.ok) {
        setError(data.error ?? "Could not submit your request.");
        return;
      }

      setSubmittedMessage(
        data.message ?? "Request sent. You will get access after admin approval.",
      );
      router.replace(data.redirectTo || "/dashboard");
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (submittedMessage) {
    return (
      <div className="space-y-4">
        <div
          role="status"
          className="ds-input border border-accent/40 bg-accent-soft px-3.5 py-3 text-[13px] text-fg"
        >
          {submittedMessage}
        </div>
        <Button
          variant="primary"
          size="md"
          className="w-full"
          onClick={() => {
            router.replace("/dashboard");
            router.refresh();
          }}
        >
          View request status
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3.5" noValidate>
      <div className="ds-input flex items-center justify-between border border-line bg-surface px-3 py-2 text-[12px]">
        <span className="text-fg-subtle">Linked Discord</span>
        <span className="font-mono font-medium text-fg">@{discordUsername}</span>
      </div>

      <Field label="Email" htmlFor="signup-email">
        <input
          id="signup-email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@store.com"
          className={inputClass}
        />
      </Field>

      <Field label="Password" htmlFor="signup-password" hint="Minimum 10 characters.">
        <input
          id="signup-password"
          type="password"
          autoComplete="new-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="••••••••••"
          className={inputClass}
        />
      </Field>

      <Field label="Confirm password" htmlFor="signup-confirm-password">
        <input
          id="signup-confirm-password"
          type="password"
          autoComplete="new-password"
          required
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          placeholder="••••••••••"
          className={inputClass}
        />
      </Field>

      <Field
        label="FamPay UPI ID"
        htmlFor="signup-upi"
        hint="Example: 9876543210@fam"
      >
        <input
          id="signup-upi"
          type="text"
          inputMode="email"
          autoComplete="off"
          spellCheck={false}
          required
          value={upiId}
          onChange={(event) => setUpiId(event.target.value)}
          placeholder="9876543210@fam"
          className={inputClass}
        />
      </Field>

      <Field label="Confirm UPI ID" htmlFor="signup-confirm-upi">
        <input
          id="signup-confirm-upi"
          type="text"
          inputMode="email"
          autoComplete="off"
          spellCheck={false}
          required
          value={confirmUpiId}
          onChange={(event) => setConfirmUpiId(event.target.value)}
          placeholder="9876543210@fam"
          className={inputClass}
        />
      </Field>

      <Field label="Business name (optional)" htmlFor="signup-business">
        <input
          id="signup-business"
          type="text"
          maxLength={80}
          value={businessName}
          onChange={(event) => setBusinessName(event.target.value)}
          placeholder="Acme Store"
          className={inputClass}
        />
      </Field>

      <Field
        label="Why do you need access (optional)"
        htmlFor="signup-reason"
        hint={`${requestReason.length}/300 characters`}
      >
        <textarea
          id="signup-reason"
          rows={3}
          maxLength={300}
          value={requestReason}
          onChange={(event) => setRequestReason(event.target.value)}
          placeholder="Briefly describe what you plan to sell or integrate."
          className={textareaClass}
        />
      </Field>

      {error ? (
        <p
          role="alert"
          className="ds-input border border-line-strong bg-surface-hover px-3 py-2 text-[12px] text-fg"
        >
          {error}
        </p>
      ) : null}

      <Button type="submit" variant="primary" size="md" className="w-full" disabled={submitting}>
        {submitting ? "Submitting request…" : "Request merchant access"}
      </Button>
    </form>
  );
}
