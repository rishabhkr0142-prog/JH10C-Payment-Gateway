"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { Field, inputClass } from "@/components/admin/form-controls";
import { TwoFactorSetupNotice, useStepUpAction } from "@/components/merchant/step-up-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LiquidCopy } from "@/components/ui/liquid-copy";
import { OtpFusion, type OtpSubmitResult } from "@/components/ui/otp-fusion";

interface SetupPayload {
  otpauthUri: string;
  qrDataUrl: string;
  manualSecret: string;
}

export function TwoFactorSettingsCard({
  initialEnabled,
  initialEnabledAt,
  initialBackupCodesRemaining,
  totpConfigured,
}: {
  initialEnabled: boolean;
  initialEnabledAt: string | null;
  initialBackupCodesRemaining: number;
  totpConfigured: boolean;
}) {
  const router = useRouter();
  const { needs2faSetup, executeWithStepUp, stepUpModal } = useStepUpAction();

  const [enabled, setEnabled] = useState(initialEnabled);
  const [enabledAt, setEnabledAt] = useState(initialEnabledAt);
  const [backupRemaining, setBackupRemaining] = useState(initialBackupCodesRemaining);

  const [setupData, setSetupData] = useState<SetupPayload | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const pendingEnableSuccessRef = useRef<{ backupCodes: string[]; enabledAt: string } | null>(null);
  const [savedBackupConfirm, setSavedBackupConfirm] = useState(false);

  const [disablingOpen, setDisablingOpen] = useState(false);
  const [disableCode, setDisableCode] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  async function startSetup() {
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const response = await fetch("/api/dashboard/2fa/setup", { method: "POST" });
      const data = (await response.json().catch(() => ({}))) as Partial<SetupPayload> & {
        error?: string;
        message?: string;
      };

      if (!response.ok || !data.qrDataUrl || !data.manualSecret || !data.otpauthUri) {
        setError(data.message ?? data.error ?? "Could not start two-factor setup.");
        return;
      }

      setSetupData({
        otpauthUri: data.otpauthUri,
        qrDataUrl: data.qrDataUrl,
        manualSecret: data.manualSecret,
      });
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleEnableOtp(code: string): Promise<OtpSubmitResult> {
    setError(null);
    setStatusMessage(null);
    try {
      const response = await fetch("/api/dashboard/2fa/enable", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        backupCodes?: string[];
        enabledAt?: string;
        retryAfterSeconds?: number;
      };

      if (!response.ok || !Array.isArray(data.backupCodes)) {
        let lockedUntil: string | undefined;
        if (response.status === 429) {
          const retryHeader = Number(response.headers.get("Retry-After") ?? "0");
          const lockSeconds =
            typeof data.retryAfterSeconds === "number" && data.retryAfterSeconds > 0
              ? data.retryAfterSeconds
              : Number.isFinite(retryHeader) && retryHeader > 0
                ? retryHeader
                : 15 * 60;
          lockedUntil = new Date(Date.now() + lockSeconds * 1000).toISOString();
        }
        return {
          ok: false,
          error: data.error ?? "Invalid code. Please try again.",
          lockedUntil,
        };
      }

      pendingEnableSuccessRef.current = {
        backupCodes: data.backupCodes,
        enabledAt: data.enabledAt ?? new Date().toISOString(),
      };
      return { ok: true };
    } catch {
      return { ok: false, error: "Network error. Please try again." };
    }
  }

  function completeEnableSuccess() {
    const payload = pendingEnableSuccessRef.current;
    pendingEnableSuccessRef.current = null;
    if (!payload) return;
    setSetupData(null);
    setBackupCodes(payload.backupCodes);
    setSavedBackupConfirm(false);
    setEnabled(true);
    setEnabledAt(payload.enabledAt);
    setBackupRemaining(payload.backupCodes.length);
    router.refresh();
  }

  async function submitDisable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = disableCode.trim();
    if (!trimmed) {
      setError("Enter a 6-digit authenticator code or backup code to disable 2FA.");
      return;
    }

    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const response = await executeWithStepUp(() =>
        fetch("/api/dashboard/2fa/disable", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code: trimmed }),
        }),
      );
      const data = (await response.json().catch(() => ({}))) as { error?: string };

      if (!response.ok) {
        if (data.error === "STEP_UP_REQUIRED") {
          setError("Step-up verification cancelled.");
        } else if (data.error !== "2FA_REQUIRED_SETUP") {
          setError(data.error ?? "Could not disable two-factor authentication.");
        }
        return;
      }

      setEnabled(false);
      setEnabledAt(null);
      setBackupRemaining(0);
      setBackupCodes(null);
      setDisablingOpen(false);
      setDisableCode("");
      setStatusMessage("Two-factor authentication has been disabled.");
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="two-factor" className="card space-y-4 p-5" aria-labelledby="two-factor-heading">
      {stepUpModal}

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="two-factor-heading" className="text-[15px] font-semibold tracking-[-0.015em] text-fg">
            Two-factor authentication
          </h2>
          <p className="mt-0.5 text-[12.5px] text-fg-muted">
            Required step-up protection (10-minute window) for API key changes, webhook edits, UPI updates, password changes, and inbox rotation.
          </p>
        </div>
        <Badge tone={enabled ? "solid" : "line"}>{enabled ? "Enabled" : "Not enabled"}</Badge>
      </header>

      <TwoFactorSetupNotice visible={needs2faSetup} />

      {!totpConfigured ? (
        <p className="ds-input border border-line bg-surface px-3 py-2 text-[12px] text-fg-subtle">
          Two-factor authentication is currently disabled on the server (missing 32-byte{" "}
          <code className="font-mono text-fg-muted">TOTP_ENC_KEY</code>).
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="ds-input border border-line-strong bg-surface-hover px-3 py-2 text-[12px] text-danger">
          {error}
        </p>
      ) : null}

      {statusMessage ? (
        <p role="status" className="ds-input border border-accent/40 bg-accent-soft px-3 py-2 text-[12px] text-fg">
          {statusMessage}
        </p>
      ) : null}

      {backupCodes ? (
        <div className="ds-input space-y-3 border border-accent/40 bg-accent-soft p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[13.5px] font-semibold text-fg">Save your backup codes</h3>
            <LiquidCopy value={backupCodes.join("\n")} label="Copy all" copiedLabel="Copied" />
          </div>
          <p className="text-[12px] leading-relaxed text-fg-muted">
            Each code can be used once if you lose access to your authenticator app. They are shown only once and never stored in plaintext.
          </p>
          <ul className="grid grid-cols-2 gap-2 font-mono text-[12.5px] text-fg sm:grid-cols-4">
            {backupCodes.map((c) => (
              <li key={c} className="rounded border border-line bg-surface px-2.5 py-1.5 text-center">
                {c}
              </li>
            ))}
          </ul>
          <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-[12.5px] text-fg">
            <input
              type="checkbox"
              checked={savedBackupConfirm}
              onChange={(event) => setSavedBackupConfirm(event.target.checked)}
              className="h-4 w-4 accent-current"
            />
            <span>I have saved these backup codes safely.</span>
          </label>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={!savedBackupConfirm}
            onClick={() => {
              setBackupCodes(null);
              setStatusMessage("Two-factor authentication is active.");
            }}
          >
            Done
          </Button>
        </div>
      ) : null}

      {!enabled && totpConfigured && !setupData ? (
        <div>
          <Button type="button" variant="primary" size="sm" onClick={startSetup} disabled={busy}>
            {busy ? "Generating QR…" : "Set up two-factor auth"}
          </Button>
        </div>
      ) : null}

      {!enabled && setupData ? (
        <div className="space-y-4 rounded-lg border border-line bg-surface p-4">
          <p className="text-[12.5px] leading-relaxed text-fg-muted">
            Scan this QR code with Google Authenticator, 1Password, or Authy, then enter the 6-digit code below.
          </p>
          <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
            <div className="qr-surface shrink-0 rounded-lg border border-line p-2">
              <img src={setupData.qrDataUrl} alt="TOTP authenticator QR code" width={180} height={180} />
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
                Manual entry key
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <code className="break-all rounded border border-line bg-bg px-2.5 py-1.5 font-mono text-[12px] text-fg">
                  {setupData.manualSecret}
                </code>
                <LiquidCopy value={setupData.manualSecret} label="Copy key" copiedLabel="Copied" />
              </div>
            </div>
          </div>

          <div className="max-w-md space-y-3">
            <p className="text-[12px] font-medium text-fg-muted">Verification code</p>
            <OtpFusion
              onSubmit={handleEnableOtp}
              onSuccess={completeEnableSuccess}
              disabled={busy}
            />
            <div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSetupData(null);
                  setError(null);
                }}
                disabled={busy}
              >
                Cancel
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {enabled && !backupCodes ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-fg-muted">
            <span>
              Enabled{" "}
              {enabledAt
                ? new Date(enabledAt).toLocaleString("en-IN", {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                  })
                : "active"}
            </span>
            <span className="font-mono">{backupRemaining} backup codes remaining</span>
          </div>

          {disablingOpen ? (
            <form onSubmit={submitDisable} className="max-w-sm space-y-3 rounded-lg border border-line bg-surface p-3.5" noValidate>
              <Field
                label="Confirm disabling 2FA"
                htmlFor="totp-disable-code"
                hint="Enter your 6-digit authenticator code or a backup code."
              >
                <input
                  id="totp-disable-code"
                  type="text"
                  autoComplete="one-time-code"
                  value={disableCode}
                  onChange={(event) => setDisableCode(event.target.value)}
                  placeholder="123456"
                  className={inputClass}
                  disabled={busy}
                />
              </Field>
              <div className="flex gap-2">
                <Button
                  type="submit"
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  className="border-transparent bg-danger-bg text-white hover:bg-danger-hover"
                >
                  {busy ? "Disabling…" : "Disable 2FA"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setDisablingOpen(false);
                    setDisableCode("");
                    setError(null);
                  }}
                  disabled={busy}
                >
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setError(null);
                setStatusMessage(null);
                setDisablingOpen(true);
              }}
            >
              Disable 2FA
            </Button>
          )}
        </div>
      ) : null}
    </section>
  );
}
