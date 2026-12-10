"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  buildActionProgressSteps,
  type ActionProgressPhase,
  type ProgressStepId,
} from "@/lib/ui/action-progress-state";
import { cn } from "@/lib/utils";

export interface ActionProgressController {
  phase: ActionProgressPhase;
  needed2fa: boolean;
  failedAtPhase?: ProgressStepId;
  message: string | null;
  start: (initialMessage?: string | null) => void;
  setPhase: (next: "checking" | "verifying_2fa" | "working" | "refreshing") => void;
  succeed: (doneMessage: string) => void;
  fail: (errorMessage: string, atPhase?: ProgressStepId) => void;
  reset: () => void;
}

export function useActionProgress(autoClearDoneMs = 2000): ActionProgressController {
  const [phase, setPhaseState] = useState<ActionProgressPhase>("idle");
  const [needed2fa, setNeeded2fa] = useState(false);
  const [failedAtPhase, setFailedAtPhase] = useState<ProgressStepId | undefined>(undefined);
  const [message, setMessage] = useState<string | null>(null);
  const lastActiveRef = useRef<ProgressStepId>("checking");
  const doneTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearDoneTimer = useCallback(() => {
    if (doneTimerRef.current) {
      clearTimeout(doneTimerRef.current);
      doneTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearDoneTimer, [clearDoneTimer]);

  const start = useCallback(
    (initialMessage?: string | null) => {
      clearDoneTimer();
      lastActiveRef.current = "checking";
      setNeeded2fa(false);
      setFailedAtPhase(undefined);
      setMessage(initialMessage ?? null);
      setPhaseState("checking");
    },
    [clearDoneTimer],
  );

  const setPhase = useCallback(
    (next: "checking" | "verifying_2fa" | "working" | "refreshing") => {
      clearDoneTimer();
      lastActiveRef.current = next;
      if (next === "verifying_2fa") {
        setNeeded2fa(true);
      }
      setPhaseState(next);
    },
    [clearDoneTimer],
  );

  const succeed = useCallback(
    (doneMessage: string) => {
      clearDoneTimer();
      setFailedAtPhase(undefined);
      setMessage(doneMessage);
      setPhaseState("done");
      if (autoClearDoneMs > 0) {
        doneTimerRef.current = setTimeout(() => {
          setPhaseState("idle");
          setMessage(null);
          setNeeded2fa(false);
        }, autoClearDoneMs);
      }
    },
    [autoClearDoneMs, clearDoneTimer],
  );

  const fail = useCallback(
    (errorMessage: string, atPhase?: ProgressStepId) => {
      clearDoneTimer();
      setFailedAtPhase(atPhase ?? lastActiveRef.current);
      setMessage(errorMessage);
      setPhaseState("failed");
    },
    [clearDoneTimer],
  );

  const reset = useCallback(() => {
    clearDoneTimer();
    setPhaseState("idle");
    setNeeded2fa(false);
    setFailedAtPhase(undefined);
    setMessage(null);
  }, [clearDoneTimer]);

  return {
    phase,
    needed2fa,
    failedAtPhase,
    message,
    start,
    setPhase,
    succeed,
    fail,
    reset,
  };
}

export function ActionProgress({
  progress,
  refreshLabel = "Refreshing list",
  onRetry,
  className,
}: {
  progress: ActionProgressController;
  refreshLabel?: string;
  onRetry?: () => void;
  className?: string;
}) {
  if (progress.phase === "idle") return null;

  const steps = buildActionProgressSteps({
    phase: progress.phase,
    needed2fa: progress.needed2fa,
    failedAtPhase: progress.failedAtPhase,
    refreshLabel,
  });

  const isFailed = progress.phase === "failed";
  const isDone = progress.phase === "done";

  return (
    <div
      role={isFailed ? "alert" : "status"}
      aria-live="polite"
      className={cn(
        "rounded-xl border p-3.5 text-[12.5px] transition-colors motion-reduce:transition-none",
        isFailed
          ? "border-danger/50 bg-surface"
          : isDone
            ? "border-success/50 bg-surface"
            : "border-line-strong bg-surface",
        className,
      )}
    >
      <ol className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {steps.map((step, index) => (
          <li key={step.id} className="inline-flex items-center gap-1.5">
            <StepIcon status={step.status} />
            <span
              className={cn(
                "text-[12px]",
                step.status === "active"
                  ? "font-semibold text-fg"
                  : step.status === "done"
                    ? "font-medium text-fg-muted"
                    : step.status === "failed"
                      ? "font-semibold text-danger"
                      : "text-fg-subtle",
              )}
            >
              {step.label}
            </span>
            {index < steps.length - 1 ? (
              <span aria-hidden="true" className="ml-1 text-fg-subtle">
                →
              </span>
            ) : null}
          </li>
        ))}
      </ol>

      {progress.message ? (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5">
          <p
            className={cn(
              "text-[12.5px] font-medium",
              isFailed ? "text-danger" : isDone ? "text-success" : "text-fg-muted",
            )}
          >
            {progress.message}
          </p>
          {isFailed && onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex min-h-9 items-center justify-center rounded-lg border border-line-strong bg-ink-raised px-3 text-[12px] font-medium text-fg transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              Try again
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function StepIcon({ status }: { status: "pending" | "active" | "done" | "failed" }) {
  if (status === "active") {
    return (
      <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center" aria-hidden="true">
        <svg
          viewBox="0 0 24 24"
          className="h-3.5 w-3.5 animate-spin text-accent-fg motion-reduce:hidden"
          fill="none"
        >
          <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.5" />
          <path d="M12 3a9 9 0 0 1 9 9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
        <span className="hidden h-2 w-2 rounded-full bg-accent-fg motion-reduce:inline-block" />
      </span>
    );
  }

  if (status === "done") {
    return (
      <span
        aria-hidden="true"
        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-success/15 text-success"
      >
        <svg viewBox="0 0 20 20" className="h-3 w-3" fill="currentColor">
          <path
            fillRule="evenodd"
            d="M16.704 5.29a1 1 0 0 1 .006 1.414l-7.25 7.3a1 1 0 0 1-1.42 0l-3.75-3.75a1 1 0 1 1 1.414-1.414L8.75 11.88l6.543-6.584a1 1 0 0 1 1.41-.006Z"
            clipRule="evenodd"
          />
        </svg>
      </span>
    );
  }

  if (status === "failed") {
    return (
      <span
        aria-hidden="true"
        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-danger/15 text-danger"
      >
        <svg viewBox="0 0 20 20" className="h-3 w-3" fill="currentColor">
          <path
            fillRule="evenodd"
            d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z"
            clipRule="evenodd"
          />
        </svg>
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-line-strong"
    />
  );
}
