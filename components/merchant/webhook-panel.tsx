"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, inputClass } from "@/components/admin/form-controls";
import { ApiKeyReveal } from "@/components/merchant/api-key-reveal";
import { TwoFactorSetupNotice, useStepUpAction } from "@/components/merchant/step-up-modal";

/**
 * Webhook panel.
 *
 * Both the URL and the signing secret are shown. The secret is not "write once":
 * it is stable per merchant and needed by their server to verify signatures, so
 * the dashboard is the right place to retrieve it (unlike the API key, which is
 * a bearer credential).
 *
 * SSRF hardening (DNS resolution, private-range blocking) is applied server-side
 * when Stage 4 starts delivering; Stage 1 already restricts the scheme to https.
 */
export function WebhookPanel({
  webhookUrl,
  webhookSecret,
}: {
  webhookUrl: string;
  webhookSecret: string;
}) {
  const router = useRouter();
  const { needs2faSetup, executeWithStepUp, stepUpModal } = useStepUpAction();

  const [url, setUrl] = useState(webhookUrl);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setSaved(false);

    try {
      const response = await executeWithStepUp(() =>
        fetch("/api/merchant/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ webhookUrl: url }),
        }),
      );

      const data = (await response.json().catch(() => ({}))) as { error?: string; webhookUrl?: string };

      if (!response.ok) {
        if (data.error === "STEP_UP_REQUIRED") {
          setError("Two-factor verification cancelled.");
        } else if (data.error !== "2FA_REQUIRED_SETUP") {
          setError(data.error ?? "Could not save.");
        }
        return;
      }

      setSaved(true);
      setUrl(data.webhookUrl ?? "");
      router.refresh();
    } catch {
      setError("Network error. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card min-w-0 p-5" aria-labelledby="webhook-heading">
      {stepUpModal}
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 id="webhook-heading" className="text-[14px] font-semibold tracking-[-0.015em] text-fg">
            Webhook
          </h2>
          <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
            webhook url
          </p>
        </div>
        <span className="shrink-0 rounded-full border border-line px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-fg-subtle">
          Stage 4
        </span>
      </header>

      <form onSubmit={save} className="mt-4 space-y-3">
        <Field
          label="Endpoint URL"
          htmlFor="webhook-url"
          hint="HTTPS only. Reserved for Stage 4 — nothing is sent here yet."
        >
          <input
            id="webhook-url"
            type="url"
            inputMode="url"
            spellCheck={false}
            placeholder="https://your-server.com/webhooks/upi"
            value={url}
            onChange={(event) => {
              setUrl(event.target.value);
              setSaved(false);
            }}
            className={inputClass}
          />
        </Field>

        <div className="flex items-center gap-2">
          <Button type="submit" variant="secondary" size="sm" disabled={saving}>
            {saving ? "Saving…" : "Save webhook"}
          </Button>
          {saved ? (
            <span role="status" aria-live="polite" className="text-[11.5px] text-fg-muted">
              Saved
            </span>
          ) : null}
        </div>

        {error ? (
          <p role="alert" className="text-[12px] text-fg">
            {error}
          </p>
        ) : null}

        <TwoFactorSetupNotice visible={needs2faSetup} />
      </form>

      <div className="mt-4 border-t border-line pt-4">
        <ApiKeyReveal apiKey={webhookSecret} label="Signing secret" defaultVisible={false} />
        <p className="mt-2 text-[11px] leading-relaxed text-fg-subtle">
          <span className="font-mono uppercase tracking-[0.14em]">Reserved for Stage 4.</span>{" "}
          Nothing is delivered to this URL yet. When delivery ships, the signature will be{" "}
          <span className="font-mono text-fg-muted">HMAC_SHA256(secret, timestamp + &quot;.&quot; + rawBody)</span>{" "}
          and you should reject anything older than five minutes.
        </p>
      </div>
    </section>
  );
}
