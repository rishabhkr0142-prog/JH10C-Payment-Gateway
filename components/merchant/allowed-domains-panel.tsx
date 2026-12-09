"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, inputClass } from "@/components/admin/form-controls";
import { TwoFactorSetupNotice, useStepUpAction } from "@/components/merchant/step-up-modal";
import { MAX_ALLOWED_ORIGINS, validateAllowedOrigin } from "@/lib/checkout/allowed-origins";

/**
 * Merchant settings cards for Store Display Name & Allowed Website Domains.
 * Both protect writes with TOTP step-up 2FA via `useStepUpAction()`.
 */
export function AllowedDomainsPanel({
  initialAllowedOrigins,
  initialStoreName,
}: {
  initialAllowedOrigins: string[];
  initialStoreName: string;
}) {
  const router = useRouter();
  const { needs2faSetup, executeWithStepUp, stepUpModal } = useStepUpAction();

  // Store name state
  const [storeName, setStoreName] = useState(initialStoreName);
  const [savingName, setSavingName] = useState(false);
  const [nameSaved, setNameSaved] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  // Allowed domains state
  const [origins, setOrigins] = useState<string[]>(initialAllowedOrigins);
  const [draftOrigin, setDraftOrigin] = useState("");
  const [savingOrigins, setSavingOrigins] = useState(false);
  const [originsSaved, setOriginsSaved] = useState(false);
  const [originsError, setOriginsError] = useState<string | null>(null);

  function addOriginToList() {
    setOriginsError(null);
    setOriginsSaved(false);
    const checked = validateAllowedOrigin(draftOrigin);
    if (!checked.ok) {
      setOriginsError(checked.error);
      return;
    }
    if (origins.includes(checked.origin)) {
      setDraftOrigin("");
      return;
    }
    if (origins.length >= MAX_ALLOWED_ORIGINS) {
      setOriginsError(`You can configure at most ${MAX_ALLOWED_ORIGINS} allowed website domains.`);
      return;
    }
    setOrigins((prev) => [...prev, checked.origin]);
    setDraftOrigin("");
  }

  function removeOrigin(target: string) {
    setOriginsError(null);
    setOriginsSaved(false);
    setOrigins((prev) => prev.filter((item) => item !== target));
  }

  async function saveStoreName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNameError(null);
    setNameSaved(false);

    const cleaned = storeName.replace(/\s+/g, " ").trim();
    if (cleaned.length < 2 || cleaned.length > 60) {
      setNameError("Store name must be between 2 and 60 characters.");
      return;
    }

    setSavingName(true);
    try {
      const response = await executeWithStepUp(() =>
        fetch("/api/merchant/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ storeName: cleaned }),
        }),
      );
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        storeName?: string;
      };
      if (!response.ok) {
        if (data.error === "STEP_UP_REQUIRED") {
          setNameError("Two-factor verification cancelled.");
        } else if (data.error !== "2FA_REQUIRED_SETUP") {
          setNameError(data.error ?? "Could not save store name.");
        }
        return;
      }
      if (data.storeName) setStoreName(data.storeName);
      setNameSaved(true);
      router.refresh();
    } catch {
      setNameError("Network error. Try again.");
    } finally {
      setSavingName(false);
    }
  }

  async function saveAllowedOrigins(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setOriginsError(null);
    setOriginsSaved(false);

    let nextOrigins = origins;
    if (draftOrigin.trim().length > 0) {
      const checked = validateAllowedOrigin(draftOrigin);
      if (!checked.ok) {
        setOriginsError(checked.error);
        return;
      }
      if (!nextOrigins.includes(checked.origin)) {
        if (nextOrigins.length >= MAX_ALLOWED_ORIGINS) {
          setOriginsError(`You can configure at most ${MAX_ALLOWED_ORIGINS} allowed website domains.`);
          return;
        }
        nextOrigins = [...nextOrigins, checked.origin];
        setOrigins(nextOrigins);
      }
      setDraftOrigin("");
    }

    setSavingOrigins(true);
    try {
      const response = await executeWithStepUp(() =>
        fetch("/api/merchant/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ allowedOrigins: nextOrigins }),
        }),
      );
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        allowedOrigins?: string[];
      };
      if (!response.ok) {
        if (data.error === "STEP_UP_REQUIRED") {
          setOriginsError("Two-factor verification cancelled.");
        } else if (data.error !== "2FA_REQUIRED_SETUP") {
          setOriginsError(data.error ?? "Could not save allowed website domains.");
        }
        return;
      }
      if (Array.isArray(data.allowedOrigins)) {
        setOrigins(data.allowedOrigins);
      }
      setOriginsSaved(true);
      router.refresh();
    } catch {
      setOriginsError("Network error. Try again.");
    } finally {
      setSavingOrigins(false);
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

        <form onSubmit={saveStoreName} className="mt-4 space-y-3">
          <Field label="Store name" htmlFor="merchant-store-name">
            <input
              id="merchant-store-name"
              type="text"
              maxLength={60}
              required
              value={storeName}
              onChange={(event) => {
                setStoreName(event.target.value);
                setNameSaved(false);
                setNameError(null);
              }}
              placeholder="Acme Digital Store"
              className={inputClass}
            />
          </Field>

          {nameError ? (
            <p
              role="alert"
              className="ds-input border border-danger/40 bg-surface-hover px-3 py-2 text-[12px] font-medium text-danger"
            >
              {nameError}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" size="sm" variant="secondary" disabled={savingName}>
              {savingName ? "Saving…" : "Save store name"}
            </Button>
            {nameSaved ? (
              <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-success">
                Saved
              </span>
            ) : null}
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

        <form onSubmit={saveAllowedOrigins} className="mt-4 space-y-4">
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
                    setOriginsError(null);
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

          {originsError ? (
            <p
              role="alert"
              className="ds-input border border-danger/40 bg-surface-hover px-3 py-2 text-[12px] font-medium text-danger"
            >
              {originsError}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" size="sm" variant="primary" disabled={savingOrigins}>
              {savingOrigins ? "Saving…" : "Save allowed domains"}
            </Button>
            {originsSaved ? (
              <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-success">
                Domains updated
              </span>
            ) : null}
          </div>
        </form>
      </section>
    </div>
  );
}
