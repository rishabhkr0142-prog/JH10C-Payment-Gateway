"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ActionProgress, useActionProgress } from "@/components/ui/action-progress";
import { Button } from "@/components/ui/button";
import { Field, inputClass } from "@/components/admin/form-controls";
import { TwoFactorSetupNotice, useStepUpAction } from "@/components/merchant/step-up-modal";
import { MAX_ALLOWED_ORIGINS, validateAllowedOrigin } from "@/lib/checkout/allowed-origins";
import type { AutoDeleteExpiredConfig } from "@/lib/models/gateway-types";
import { DEFAULT_AUTO_DELETE_AFTER_MINUTES } from "@/lib/orders/cleanup-core";

/**
 * Merchant settings cards for Store Display Name, Allowed Website Domains, and
 * Auto-Delete Expired Orders. All writes require TOTP 2FA step-up and show live
 * step-by-step ActionProgress feedback.
 */
export function AllowedDomainsPanel({
  initialAllowedOrigins,
  initialStoreName,
  initialAutoDeleteExpired = {
    enabled: false,
    afterMinutes: DEFAULT_AUTO_DELETE_AFTER_MINUTES,
  },
}: {
  initialAllowedOrigins: string[];
  initialStoreName: string;
  initialAutoDeleteExpired?: AutoDeleteExpiredConfig;
}) {
  const router = useRouter();
  const { needs2faSetup, executeWithStepUp, stepUpModal } = useStepUpAction();

  // Store name state + progress
  const [storeName, setStoreName] = useState(initialStoreName);
  const [savingName, setSavingName] = useState(false);
  const nameProgress = useActionProgress(2000);

  // Allowed domains state + progress
  const [origins, setOrigins] = useState<string[]>(initialAllowedOrigins);
  const [draftOrigin, setDraftOrigin] = useState("");
  const [savingOrigins, setSavingOrigins] = useState(false);
  const originsProgress = useActionProgress(2000);

  // Auto-delete toggle state + progress
  const [autoDelete, setAutoDelete] = useState<AutoDeleteExpiredConfig>(initialAutoDeleteExpired);
  const [savingAutoDelete, setSavingAutoDelete] = useState(false);
  const autoDeleteProgress = useActionProgress(2000);

  function addOriginToList() {
    originsProgress.reset();
    const checked = validateAllowedOrigin(draftOrigin);
    if (!checked.ok) {
      originsProgress.fail(checked.error, "checking");
      return;
    }
    if (origins.includes(checked.origin)) {
      setDraftOrigin("");
      return;
    }
    if (origins.length >= MAX_ALLOWED_ORIGINS) {
      originsProgress.fail(
        `You can configure at most ${MAX_ALLOWED_ORIGINS} allowed website domains.`,
        "checking",
      );
      return;
    }
    setOrigins((prev) => [...prev, checked.origin]);
    setDraftOrigin("");
  }

  function removeOrigin(target: string) {
    originsProgress.reset();
    setOrigins((prev) => prev.filter((item) => item !== target));
  }

  async function runSaveStoreName() {
    const cleaned = storeName.replace(/\s+/g, " ").trim();
    if (cleaned.length < 2 || cleaned.length > 60) {
      nameProgress.fail("Store name must be between 2 and 60 characters.", "checking");
      return;
    }

    setSavingName(true);
    nameProgress.start();
    try {
      const response = await executeWithStepUp(
        () =>
          fetch("/api/merchant/settings", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ storeName: cleaned }),
          }),
        { onPhase: (p) => nameProgress.setPhase(p) },
      );

      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        storeName?: string;
      };
      if (!response.ok) {
        if (data.error === "STEP_UP_REQUIRED") {
          nameProgress.fail("Two-factor verification cancelled.", "verifying_2fa");
        } else if (data.error === "2FA_REQUIRED_SETUP") {
          nameProgress.fail("Enable 2FA first in merchant settings.", "checking");
        } else {
          nameProgress.fail(data.error ?? "Could not save store name.", "working");
        }
        return;
      }

      if (data.storeName) setStoreName(data.storeName);
      nameProgress.setPhase("refreshing");
      router.refresh();
      nameProgress.succeed("Done: Store name saved.");
    } catch {
      nameProgress.fail("Network error. Try again.", "working");
    } finally {
      setSavingName(false);
    }
  }

  function onSubmitStoreName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runSaveStoreName();
  }

  async function runSaveAllowedOrigins() {
    let nextOrigins = origins;
    if (draftOrigin.trim().length > 0) {
      const checked = validateAllowedOrigin(draftOrigin);
      if (!checked.ok) {
        originsProgress.fail(checked.error, "checking");
        return;
      }
      if (!nextOrigins.includes(checked.origin)) {
        if (nextOrigins.length >= MAX_ALLOWED_ORIGINS) {
          originsProgress.fail(
            `You can configure at most ${MAX_ALLOWED_ORIGINS} allowed website domains.`,
            "checking",
          );
          return;
        }
        nextOrigins = [...nextOrigins, checked.origin];
        setOrigins(nextOrigins);
      }
      setDraftOrigin("");
    }

    setSavingOrigins(true);
    originsProgress.start();
    try {
      const response = await executeWithStepUp(
        () =>
          fetch("/api/merchant/settings", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ allowedOrigins: nextOrigins }),
          }),
        { onPhase: (p) => originsProgress.setPhase(p) },
      );

      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        allowedOrigins?: string[];
      };
      if (!response.ok) {
        if (data.error === "STEP_UP_REQUIRED") {
          originsProgress.fail("Two-factor verification cancelled.", "verifying_2fa");
        } else if (data.error === "2FA_REQUIRED_SETUP") {
          originsProgress.fail("Enable 2FA first in merchant settings.", "checking");
        } else {
          originsProgress.fail(data.error ?? "Could not save allowed website domains.", "working");
        }
        return;
      }

      if (Array.isArray(data.allowedOrigins)) {
        setOrigins(data.allowedOrigins);
      }
      originsProgress.setPhase("refreshing");
      router.refresh();
      originsProgress.succeed("Done: Allowed website domains updated.");
    } catch {
      originsProgress.fail("Network error. Try again.", "working");
    } finally {
      setSavingOrigins(false);
    }
  }

  function onSubmitAllowedOrigins(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runSaveAllowedOrigins();
  }

  async function toggleAutoDelete(targetEnabled: boolean) {
    if (savingAutoDelete) return;
    setSavingAutoDelete(true);
    autoDeleteProgress.start();

    try {
      const response = await executeWithStepUp(
        () =>
          fetch("/api/merchant/settings", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              autoDeleteExpired: {
                enabled: targetEnabled,
                afterMinutes: autoDelete.afterMinutes || DEFAULT_AUTO_DELETE_AFTER_MINUTES,
              },
            }),
          }),
        { onPhase: (p) => autoDeleteProgress.setPhase(p) },
      );

      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        autoDeleteExpired?: AutoDeleteExpiredConfig;
      };
      if (!response.ok) {
        if (data.error === "STEP_UP_REQUIRED") {
          autoDeleteProgress.fail("Two-factor verification cancelled.", "verifying_2fa");
        } else if (data.error === "2FA_REQUIRED_SETUP") {
          autoDeleteProgress.fail("Enable 2FA first in merchant settings.", "checking");
        } else {
          autoDeleteProgress.fail(data.error ?? "Could not update auto-delete setting.", "working");
        }
        return;
      }

      if (data.autoDeleteExpired) {
        setAutoDelete(data.autoDeleteExpired);
      } else {
        setAutoDelete({
          enabled: targetEnabled,
          afterMinutes: autoDelete.afterMinutes || DEFAULT_AUTO_DELETE_AFTER_MINUTES,
        });
      }

      autoDeleteProgress.setPhase("refreshing");
      router.refresh();
      autoDeleteProgress.succeed(
        targetEnabled
          ? "Done: Auto-delete expired orders enabled."
          : "Done: Auto-delete expired orders disabled.",
      );
    } catch {
      autoDeleteProgress.fail("Network error. Try again.", "working");
    } finally {
      setSavingAutoDelete(false);
    }
  }

  return (
    <div className="space-y-4">
      {stepUpModal}

      <TwoFactorSetupNotice visible={needs2faSetup} />

      {/* Store profile name shown on payer checkout */}
      <section className="card min-w-0 p-5" aria-labelledby="store-profile-heading">
        <header>
          <h2 id="store-profile-heading" className="text-[14px] font-semibold tracking-[-0.015em] text-fg">
            Checkout store name
          </h2>
          <p className="mt-1 text-[12.5px] leading-relaxed text-fg-muted">
            Name displayed to customers at the top of the UPI checkout modal and hosted payment page.
          </p>
        </header>

        <form onSubmit={onSubmitStoreName} className="mt-4 space-y-3">
          <Field label="Store name" htmlFor="merchant-store-name">
            <input
              id="merchant-store-name"
              type="text"
              maxLength={60}
              required
              value={storeName}
              onChange={(event) => {
                setStoreName(event.target.value);
                nameProgress.reset();
              }}
              placeholder="Acme Digital Store"
              className={inputClass}
            />
          </Field>

          <ActionProgress
            progress={nameProgress}
            refreshLabel="Refreshing settings"
            onRetry={() => void runSaveStoreName()}
          />

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" size="sm" variant="secondary" disabled={savingName}>
              {savingName ? "Saving…" : "Save store name"}
            </Button>
          </div>
        </form>
      </section>

      {/* Allowed website domains for popup modal embed */}
      <section className="card min-w-0 p-5" aria-labelledby="allowed-domains-heading">
        <header className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2
              id="allowed-domains-heading"
              className="text-[14px] font-semibold tracking-[-0.015em] text-fg"
            >
              Allowed website domains
            </h2>
            <p className="mt-1 text-[12.5px] leading-relaxed text-fg-muted">
              Only these exact origins may embed your checkout inside the desktop popup modal (
              <code className="font-mono text-fg">https://</code> required;{" "}
              <code className="font-mono text-fg">http://localhost</code> allowed for local development; max{" "}
              {MAX_ALLOWED_ORIGINS}; no wildcards). Leave empty to disallow iframe embedding.
            </p>
          </div>
          <span className="shrink-0 rounded-full border border-line px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
            {origins.length} / {MAX_ALLOWED_ORIGINS}
          </span>
        </header>

        <form onSubmit={onSubmitAllowedOrigins} className="mt-4 space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="flex-1">
              <Field
                label="Add origin"
                htmlFor="allowed-origin-input"
                hint="Example: https://shop.example.com or http://localhost:5000"
              >
                <input
                  id="allowed-origin-input"
                  type="url"
                  inputMode="url"
                  spellCheck={false}
                  value={draftOrigin}
                  onChange={(event) => {
                    setDraftOrigin(event.target.value);
                    originsProgress.reset();
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      addOriginToList();
                    }
                  }}
                  placeholder="https://shop.example.com"
                  className={inputClass}
                />
              </Field>
            </div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={addOriginToList}
              disabled={origins.length >= MAX_ALLOWED_ORIGINS}
              className="min-h-11 shrink-0 sm:mb-0.5"
            >
              Add origin
            </Button>
          </div>

          {origins.length > 0 ? (
            <ul className="space-y-2" aria-label="Configured allowed origins">
              {origins.map((origin) => (
                <li
                  key={origin}
                  className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3.5 py-2"
                >
                  <span className="break-all font-mono text-[12.5px] text-fg">{origin}</span>
                  <button
                    type="button"
                    onClick={() => removeOrigin(origin)}
                    className="inline-flex min-h-[36px] shrink-0 items-center rounded-lg border border-line px-2.5 text-[11.5px] font-medium text-fg-muted transition-colors hover:border-danger/50 hover:text-danger"
                    aria-label={`Remove ${origin}`}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-xl border border-dashed border-line px-3.5 py-3 text-[12.5px] text-fg-muted">
              No allowed domains configured. Popup iframe embedding is blocked; hosted full-page checkout continues to work.
            </p>
          )}

          <ActionProgress
            progress={originsProgress}
            refreshLabel="Refreshing settings"
            onRetry={() => void runSaveAllowedOrigins()}
          />

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" size="sm" variant="primary" disabled={savingOrigins}>
              {savingOrigins ? "Saving…" : "Save allowed domains"}
            </Button>
          </div>
        </form>
      </section>

      {/* Auto-delete expired orders setting */}
      <section className="card min-w-0 space-y-4 p-5" aria-labelledby="auto-delete-heading">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-1">
            <h2
              id="auto-delete-heading"
              className="text-[14px] font-semibold tracking-[-0.015em] text-fg"
            >
              Auto-delete expired orders
            </h2>
            <p className="text-[12.5px] leading-relaxed text-fg-muted">
              Expired orders older than 30 minutes are removed from your dashboard automatically. Paid and pending orders are never deleted.
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={autoDelete.enabled}
            aria-label="Toggle auto-delete expired orders"
            disabled={savingAutoDelete}
            onClick={() => void toggleAutoDelete(!autoDelete.enabled)}
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50 ${
              autoDelete.enabled
                ? "border-accent bg-accent"
                : "border-line-strong bg-surface"
            }`}
          >
            <span
              className={`inline-block h-5 w-5 rounded-full transition-transform motion-reduce:transition-none ${
                autoDelete.enabled
                  ? "translate-x-6 bg-on-accent"
                  : "translate-x-1 bg-fg-muted"
              }`}
            />
          </button>
        </div>

        <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-fg-subtle">
          Status: {autoDelete.enabled ? "ON (every 30 min window)" : "OFF"}
        </p>

        <ActionProgress
          progress={autoDeleteProgress}
          refreshLabel="Refreshing settings"
          onRetry={() => void toggleAutoDelete(!autoDelete.enabled)}
        />
      </section>
    </div>
  );
}
