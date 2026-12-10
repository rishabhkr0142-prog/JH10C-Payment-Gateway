"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ActionProgress, useActionProgress } from "@/components/ui/action-progress";
import { Button } from "@/components/ui/button";
import { ApiKeyReveal } from "@/components/merchant/api-key-reveal";
import { TwoFactorSetupNotice, useStepUpAction } from "@/components/merchant/step-up-modal";

/**
 * API key panel.
 *
 * Shows the stored PREFIX only; the full key is never retrievable. Rotating
 * issues a new key, displays it once, and immediately invalidates the old one
 * (the server replaces the hash, so nothing else is needed).
 */
export function CredentialsPanel({
  apiKeyPrefix,
  mode,
  hasInitialKey = false,
}: {
  apiKeyPrefix: string;
  mode: "test" | "live";
  hasInitialKey?: boolean;
}) {
  const router = useRouter();
  const { needs2faSetup, executeWithStepUp, stepUpModal } = useStepUpAction();
  const rotateProgress = useActionProgress(2000);

  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [initialAvailable, setInitialAvailable] = useState(hasInitialKey);
  const [error, setError] = useState<string | null>(null);
  const [newKey, setNewKey] = useState<string | null>(null);

  async function claimInitial() {
    setClaiming(true);
    setError(null);

    try {
      const response = await executeWithStepUp(() =>
        fetch("/api/merchant/api-key/claim", { method: "POST" }),
      );
      const data = (await response.json().catch(() => ({}))) as { apiKey?: string; error?: string };

      if (!response.ok || !data.apiKey) {
        if (data.error === "STEP_UP_REQUIRED") {
          setError("Two-factor verification cancelled.");
        } else if (data.error !== "2FA_REQUIRED_SETUP") {
          setError(data.error ?? "Could not reveal initial API key.");
          setInitialAvailable(false);
        }
        return;
      }

      setNewKey(data.apiKey);
      setInitialAvailable(false);
      router.refresh();
    } catch {
      setError("Network error. Try again.");
    } finally {
      setClaiming(false);
    }
  }

  async function rotate() {
    setBusy(true);
    setError(null);
    rotateProgress.start();

    try {
      const response = await executeWithStepUp(
        () => fetch("/api/merchant/api-key", { method: "POST" }),
        { onPhase: (p) => rotateProgress.setPhase(p) },
      );
      const data = (await response.json().catch(() => ({}))) as { apiKey?: string; error?: string };

      if (!response.ok || !data.apiKey) {
        if (data.error === "STEP_UP_REQUIRED") {
          setError("Two-factor verification cancelled.");
          rotateProgress.fail("Two-factor verification cancelled.", "verifying_2fa");
        } else if (data.error === "2FA_REQUIRED_SETUP") {
          rotateProgress.fail("Enable 2FA first in merchant settings.", "checking");
        } else {
          const msg = data.error ?? "Could not rotate the key.";
          setError(msg);
          rotateProgress.fail(msg, "working");
        }
        return;
      }

      setNewKey(data.apiKey);
      setInitialAvailable(false);
      setConfirming(false);
      rotateProgress.setPhase("refreshing");
      router.refresh();
      rotateProgress.succeed("Done: New API key generated.");
    } catch {
      setError("Network error. Try again.");
      rotateProgress.fail("Network error. Try again.", "working");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card min-w-0 p-5" aria-labelledby="credentials-heading">
      {stepUpModal}
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 id="credentials-heading" className="text-[14px] font-semibold tracking-[-0.015em] text-fg">
            API key
          </h2>
          <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
            {mode === "test" ? "test mode" : "live mode"}
          </p>
        </div>
        <span className="rounded-full border border-line px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-fg-subtle">
          Secret
        </span>
      </header>

      <div className="mt-4 space-y-3">
        {initialAvailable && !newKey ? (
          <div className="ds-input space-y-2.5 border border-accent/40 bg-accent-soft p-3.5">
            <p className="text-[12.5px] font-medium text-fg">
              Account approved — reveal your initial API key
            </p>
            <p className="text-[11.5px] leading-relaxed text-fg-muted">
              Your API key was generated when an administrator approved your request. Click below to
              view and copy it once.
            </p>
            <Button variant="primary" size="sm" onClick={claimInitial} disabled={claiming}>
              {claiming ? "Revealing…" : "Reveal API key (one-time)"}
            </Button>
          </div>
        ) : null}

        <div className="flex items-center gap-2">
          <code className="ds-input min-w-0 flex-1 overflow-x-auto whitespace-nowrap border border-line bg-surface px-3 py-2.5 font-mono text-[12px] text-fg-muted">
            {apiKeyPrefix ? `${apiKeyPrefix}••••••••••••••••` : "••••••••••••••••"}
          </code>
        </div>

        {newKey ? (
          <div className="ds-input border border-accent/40 bg-accent-soft p-3">
            <p className="mb-2 text-[11.5px] text-fg-subtle">
              New key — copy it now, it will not be shown again.
            </p>
            <ApiKeyReveal apiKey={newKey} label="New API key" />
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="text-[12px] text-fg">
            {error}
          </p>
        ) : null}

        <TwoFactorSetupNotice visible={needs2faSetup} />

        <ActionProgress
          progress={rotateProgress}
          refreshLabel="Refreshing console"
          onRetry={() => void rotate()}
        />

        {confirming ? (
          <div className="ds-input border border-line-strong bg-surface-hover p-3">
            <p className="text-[12px] text-fg-muted">
              Rotating invalidates the current key immediately. Any integration using it will start
              failing with 401.
            </p>
            <div className="mt-2 flex gap-2">
              <Button variant="primary" size="sm" onClick={rotate} disabled={busy}>
                {busy ? "Rotating…" : "Yes, rotate key"}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirming(false)} disabled={busy}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="secondary" size="sm" onClick={() => setConfirming(true)}>
            Rotate API key
          </Button>
        )}

        <p className="text-[11px] leading-relaxed text-fg-subtle">
          Send it as <span className="font-mono text-fg-muted">Authorization: Bearer &lt;key&gt;</span>.
          Only a hash is stored, so a lost key must be rotated.
        </p>
      </div>
    </section>
  );
}
