"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { OtpFusion, type OtpSubmitResult } from "@/components/ui/otp-fusion";

export function TwoFactorSetupNotice({ visible }: { visible: boolean }) {
  if (!visible) return null;

  return (
    <div
      role="alert"
      className="ds-input space-y-2 border border-accent/40 bg-accent-soft p-3 text-[12px] text-fg"
    >
      <p className="font-medium">Two-factor authentication required</p>
      <p className="text-fg-muted">
        Enable 2FA first in merchant settings before performing this sensitive action.
      </p>
      <Link
        href="/dashboard/settings#two-factor"
        className="inline-flex min-h-9 items-center rounded-md border border-line-strong bg-surface px-3 py-1.5 text-[12px] font-medium text-fg hover:bg-surface-hover"
      >
        Enable 2FA first
      </Link>
    </div>
  );
}

export function useStepUpAction() {
  const [needs2faSetup, setNeeds2faSetup] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const resolverRef = useRef<((verified: boolean) => void) | null>(null);

  const closeWithResult = useCallback((verified: boolean) => {
    setModalOpen(false);
    const resolve = resolverRef.current;
    resolverRef.current = null;
    if (resolve) resolve(verified);
  }, []);

  useEffect(() => {
    if (!modalOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        closeWithResult(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modalOpen, closeWithResult]);

  const executeWithStepUp = useCallback(
    async (
      doFetch: () => Promise<Response>,
      options?: { onPhase?: (phase: "checking" | "verifying_2fa" | "working") => void },
    ): Promise<Response> => {
      setNeeds2faSetup(false);
      options?.onPhase?.("checking");
      const first = await doFetch();
      if (first.status !== 403) return first;

      const data = (await first
        .clone()
        .json()
        .catch(() => ({}))) as { error?: string };

      if (data.error === "2FA_REQUIRED_SETUP") {
        setNeeds2faSetup(true);
        return first;
      }

      if (data.error === "STEP_UP_REQUIRED") {
        options?.onPhase?.("verifying_2fa");
        const verified = await new Promise<boolean>((resolve) => {
          resolverRef.current = resolve;
          setModalOpen(true);
        });
        if (verified) {
          options?.onPhase?.("working");
          return await doFetch();
        }
      }

      return first;
    },
    [],
  );

  async function submitVerificationCode(submittedCode: string): Promise<OtpSubmitResult> {
    setVerifying(true);
    try {
      const response = await fetch("/api/dashboard/2fa/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: submittedCode.trim() }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        retryAfterSeconds?: number;
      };

      if (!response.ok) {
        if (data.error === "2FA_REQUIRED_SETUP") {
          setNeeds2faSetup(true);
          closeWithResult(false);
          return { ok: false, error: "Enable 2FA first in settings." };
        }
        let lockedUntil: string | undefined;
        if (response.status === 429) {
          const headerRetry = Number(response.headers.get("Retry-After") ?? "0");
          const secs =
            typeof data.retryAfterSeconds === "number" && data.retryAfterSeconds > 0
              ? data.retryAfterSeconds
              : Number.isFinite(headerRetry) && headerRetry > 0
                ? headerRetry
                : 15 * 60;
          lockedUntil = new Date(Date.now() + secs * 1000).toISOString();
        }
        return {
          ok: false,
          error: data.error ?? "Invalid verification code.",
          lockedUntil,
        };
      }

      return { ok: true };
    } catch {
      return { ok: false, error: "Network error. Please try again." };
    } finally {
      setVerifying(false);
    }
  }

  const stepUpModal = modalOpen ? (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stepup-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) closeWithResult(false);
      }}
    >
      <div className="card w-full max-w-sm space-y-4 p-5 shadow-2xl">
        <div className="space-y-1">
          <h3 id="stepup-modal-title" className="text-base font-semibold text-fg">
            Two-factor verification required
          </h3>
          <p className="text-[12.5px] leading-relaxed text-fg-muted">
            Enter a 6-digit code from your authenticator app or switch to a backup code to continue.
          </p>
        </div>

        <OtpFusion
          onSubmit={submitVerificationCode}
          onSuccess={() => closeWithResult(true)}
          disabled={verifying}
          allowBackupCode
        />

        <div className="flex justify-end pt-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => closeWithResult(false)}
            disabled={verifying}
          >
            Cancel
          </Button>
        </div>
      </div>
    </div>
  ) : null;

  return {
    needs2faSetup,
    clear2faSetupNotice: () => setNeeds2faSetup(false),
    executeWithStepUp,
    stepUpModal,
  };
}
