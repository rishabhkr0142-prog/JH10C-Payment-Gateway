"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { inputClass } from "@/components/admin/form-controls";
import { Button } from "@/components/ui/button";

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
  const [code, setCode] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const resolverRef = useRef<((verified: boolean) => void) | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const closeWithResult = useCallback((verified: boolean) => {
    setModalOpen(false);
    setCode("");
    setModalError(null);
    const resolve = resolverRef.current;
    resolverRef.current = null;
    if (resolve) resolve(verified);
  }, []);

  useEffect(() => {
    if (!modalOpen) return;
    inputRef.current?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        closeWithResult(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modalOpen, closeWithResult]);

  const executeWithStepUp = useCallback(
    async (doFetch: () => Promise<Response>): Promise<Response> => {
      setNeeds2faSetup(false);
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
        const verified = await new Promise<boolean>((resolve) => {
          resolverRef.current = resolve;
          setModalError(null);
          setCode("");
          setModalOpen(true);
        });
        if (verified) {
          return await doFetch();
        }
      }

      return first;
    },
    [],
  );

  async function submitVerification(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = code.trim();
    if (!trimmed) {
      setModalError("Enter your 6-digit authenticator code or a backup code.");
      return;
    }

    setVerifying(true);
    setModalError(null);
    try {
      const response = await fetch("/api/dashboard/2fa/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: trimmed }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        if (data.error === "2FA_REQUIRED_SETUP") {
          setNeeds2faSetup(true);
          closeWithResult(false);
          return;
        }
        setModalError(data.error ?? "Invalid verification code.");
        return;
      }
      closeWithResult(true);
    } catch {
      setModalError("Network error. Please try again.");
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
            Enter a 6-digit code from your authenticator app or an 8-character backup code to continue.
          </p>
        </div>

        <form onSubmit={submitVerification} className="space-y-3" noValidate>
          <div>
            <label htmlFor="stepup-code-input" className="mb-1.5 block text-[12px] font-medium text-fg-muted">
              Authenticator or backup code
            </label>
            <input
              ref={inputRef}
              id="stepup-code-input"
              type="text"
              inputMode="text"
              autoComplete="one-time-code"
              spellCheck={false}
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="123456 or ABCD-EFGH"
              className={inputClass}
              disabled={verifying}
            />
          </div>

          {modalError ? (
            <p role="alert" className="text-[12px] text-danger">
              {modalError}
            </p>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => closeWithResult(false)}
              disabled={verifying}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={verifying}>
              {verifying ? "Verifying…" : "Verify & continue"}
            </Button>
          </div>
        </form>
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
