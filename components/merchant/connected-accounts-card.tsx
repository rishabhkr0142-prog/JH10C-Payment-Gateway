"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { GoogleAuthNotice } from "@/components/auth/google-signin-button";
import { TwoFactorSetupNotice, useStepUpAction } from "@/components/merchant/step-up-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return "";
  }
}

/**
 * Settings > Connected accounts card.
 * - Shows Discord connection status (read-only).
 * - Allows connecting / disconnecting a Google account, protected by 2FA step-up.
 * - Disconnect is disabled if Google is the only login method on the account.
 */
export function ConnectedAccountsCard({
  discordLinked,
  discordUsername,
  googleLinked,
  googleEmail,
  googleLinkedAt,
  hasPasswordLogin,
  googleConfigured,
  showOfficialGoogleIcon,
  initialNotice,
}: {
  discordLinked: boolean;
  discordUsername: string;
  googleLinked: boolean;
  googleEmail: string | null;
  googleLinkedAt: string | null;
  hasPasswordLogin: boolean;
  googleConfigured: boolean;
  showOfficialGoogleIcon: boolean;
  initialNotice?: string | null;
}) {
  const router = useRouter();
  const { needs2faSetup, executeWithStepUp, stepUpModal } = useStepUpAction();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const canDisconnectGoogle = discordLinked || hasPasswordLogin;

  async function handleConnectGoogle() {
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const response = await executeWithStepUp(() =>
        fetch("/api/dashboard/connected-accounts/google", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
        }),
      );
      const data = (await response.json().catch(() => ({}))) as {
        startUrl?: string;
        error?: string;
      };
      if (!response.ok || !data.startUrl) {
        if (response.status === 403 && (data.error === "2FA_REQUIRED_SETUP" || data.error === "STEP_UP_REQUIRED")) {
          return;
        }
        setError(data.error ?? "Could not start Google connection.");
        return;
      }
      window.location.assign(data.startUrl);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDisconnectGoogle() {
    if (!canDisconnectGoogle) return;
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const response = await executeWithStepUp(() =>
        fetch("/api/dashboard/connected-accounts/google", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
        }),
      );
      const data = (await response.json().catch(() => ({}))) as {
        unlinked?: boolean;
        error?: string;
      };
      if (!response.ok) {
        if (response.status === 403 && (data.error === "2FA_REQUIRED_SETUP" || data.error === "STEP_UP_REQUIRED")) {
          return;
        }
        setError(data.error ?? "Could not disconnect Google.");
        return;
      }
      setStatusMessage("Google account disconnected.");
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      id="connected-accounts"
      className="card space-y-4 p-5"
      aria-labelledby="connected-accounts-heading"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
            Authentication
          </p>
          <h2 id="connected-accounts-heading" className="mt-1 text-[15px] font-semibold text-fg">
            Connected accounts
          </h2>
          <p className="mt-0.5 text-[12.5px] text-fg-muted">
            Sign-in providers connected to this merchant profile. Google connect and disconnect require 2FA verification.
          </p>
        </div>
      </div>

      <TwoFactorSetupNotice visible={needs2faSetup} />
      <GoogleAuthNotice status={initialNotice} />

      {error ? (
        <p
          role="alert"
          className="ds-input border border-line-strong bg-surface-hover px-3 py-2 text-[12px] text-fg"
        >
          {error}
        </p>
      ) : null}

      {statusMessage ? (
        <p
          role="status"
          className="ds-input border border-accent/40 bg-accent-soft px-3 py-2 text-[12px] text-fg"
        >
          {statusMessage}
        </p>
      ) : null}

      <div className="divide-y divide-line rounded-xl border border-line bg-surface">
        {/* Discord status (read-only) */}
        <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13.5px] font-medium text-fg">Discord</span>
              <Badge tone={discordLinked ? "solid" : "line"}>
                {discordLinked ? "Connected" : "Not connected"}
              </Badge>
            </div>
            <p className="text-[12px] text-fg-muted">
              {discordLinked
                ? `Signed in with Discord${discordUsername ? ` (${discordUsername})` : ""}.`
                : "No Discord identity attached to this merchant account."}
            </p>
          </div>
        </div>

        {/* Google connect / disconnect */}
        <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              {showOfficialGoogleIcon ? (
                <img
                  src="/auth/google.svg"
                  alt=""
                  width={16}
                  height={16}
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0"
                />
              ) : null}
              <span className="text-[13.5px] font-medium text-fg">Google</span>
              <Badge tone={googleLinked ? "solid" : "line"}>
                {googleLinked ? "Connected" : "Not connected"}
              </Badge>
            </div>
            <p className="break-all text-[12px] text-fg-muted">
              {googleLinked
                ? `${googleEmail || "Verified Google account"}${googleLinkedAt ? ` · linked ${formatShortDate(googleLinkedAt)}` : ""}`
                : googleConfigured
                  ? "Connect your Google account for one-click merchant dashboard sign-in."
                  : "Google sign-in is currently disabled by administrator configuration."}
            </p>
            {googleLinked && !canDisconnectGoogle ? (
              <p className="text-[11.5px] text-fg-subtle">
                Google is the only login method on this account, so it cannot be disconnected.
              </p>
            ) : null}
          </div>

          <div className="shrink-0">
            {googleLinked ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busy || !canDisconnectGoogle}
                onClick={handleDisconnectGoogle}
              >
                {busy ? "Disconnecting…" : "Disconnect Google"}
              </Button>
            ) : googleConfigured ? (
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={busy}
                onClick={handleConnectGoogle}
              >
                {busy ? "Checking 2FA…" : "Connect Google"}
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      {stepUpModal}
    </section>
  );
}
