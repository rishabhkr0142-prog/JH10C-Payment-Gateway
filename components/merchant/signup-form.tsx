"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, inputClass } from "@/components/admin/form-controls";
import { ApiKeyReveal } from "@/components/merchant/api-key-reveal";

/**
 * Signup form.
 *
 * Two-step UX: submit → account created → the API key is shown ONCE before we
 * navigate to the dashboard. The key panel is the only moment it exists in the
 * browser, so the "continue" button is deliberate rather than an auto-redirect.
 */
export function SignupForm() {
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [upiId, setUpiId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [created, setCreated] = useState<{ apiKey: string; webhookSecret: string; inbox: string } | null>(
    null,
  );

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const response = await fetch("/api/merchant/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, upiId }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        apiKey?: string;
        webhookSecret?: string;
        merchant?: { forwardingAddress?: string };
      };

      if (!response.ok || !data.apiKey) {
        setError(data.error ?? "Could not create the account.");
        return;
      }

      setCreated({
        apiKey: data.apiKey,
        webhookSecret: data.webhookSecret ?? "",
        inbox: data.merchant?.forwardingAddress ?? "",
      });
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (created) {
    return (
      <div className="space-y-4">
        <div className="ds-input border border-accent/40 bg-accent-soft px-3 py-2.5">
          <p className="text-[12.5px] font-medium text-fg">Account created.</p>
          <p className="mt-0.5 text-[11.5px] leading-relaxed text-fg-subtle">
            Save these two values now — the API key and webhook secret are never shown again.
          </p>
        </div>

        <ApiKeyReveal apiKey={created.apiKey} label="API key" />
        {created.webhookSecret ? (
          <ApiKeyReveal apiKey={created.webhookSecret} label="Webhook secret" />
        ) : null}

        {created.inbox ? (
          <Field label="Your forwarding address" hint="Use this in FamPay → auto-forwarding.">
            <div className="ds-input border border-line bg-surface px-3 py-2.5 font-mono text-[12.5px] text-fg">
              {created.inbox}
            </div>
          </Field>
        ) : null}

        <Button
          variant="primary"
          size="md"
          className="w-full"
          onClick={() => {
            router.push("/dashboard");
            router.refresh();
          }}
        >
          I saved them — open dashboard
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3.5" noValidate>
      <Field label="Work email" htmlFor="signup-email">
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

      <Field label="Password" htmlFor="signup-password" hint="At least 10 characters.">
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

      <Field
        label="FamPay UPI ID"
        htmlFor="signup-upi"
        hint="Where your customers send money. Example: 9876543210@fam"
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

      {error ? (
        <p
          role="alert"
          className="ds-input border border-line-strong bg-surface-hover px-3 py-2 text-[12px] text-fg"
        >
          {error}
        </p>
      ) : null}

      <Button type="submit" variant="primary" size="md" className="w-full" disabled={submitting}>
        {submitting ? "Creating account…" : "Create merchant account"}
      </Button>

      <p className="text-center text-[11px] leading-relaxed text-fg-subtle">
        Accounts start in <span className="font-mono text-fg-muted">test mode</span>. Order creation
        and payment matching are not enabled yet.
      </p>
    </form>
  );
}
