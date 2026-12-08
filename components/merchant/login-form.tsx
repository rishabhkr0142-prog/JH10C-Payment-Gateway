"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, inputClass } from "@/components/admin/form-controls";

/**
 * Merchant login form.
 * Posts to /api/merchant/login and follows the `next` param when it is a local
 * path; anything else falls back to /dashboard so it cannot be an open redirect.
 */
export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const nextPath = params.get("next") || "/dashboard";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const response = await fetch("/api/merchant/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const data = (await response.json().catch(() => ({}))) as { error?: string };

      if (!response.ok) {
        setError(data.error ?? "Invalid email or password.");
        return;
      }

      const destination = nextPath.startsWith("/") && !nextPath.startsWith("//") ? nextPath : "/dashboard";
      router.replace(destination);
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3.5" noValidate>
      <Field label="Email" htmlFor="merchant-email">
        <input
          id="merchant-email"
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@store.com"
          className={inputClass}
        />
      </Field>

      <Field label="Password" htmlFor="merchant-password">
        <input
          id="merchant-password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="••••••••••"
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
        {submitting ? "Signing in…" : "Sign in"}
      </Button>

      <p className="text-center text-[11.5px] text-fg-subtle">
        No account?{" "}
        <Link
          href="/signup"
          className="text-fg-muted underline-offset-4 transition-colors hover:text-fg hover:underline"
        >
          Create one
        </Link>
      </p>
    </form>
  );
}
