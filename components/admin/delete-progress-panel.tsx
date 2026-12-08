"use client";

export type StepStatus = "pending" | "running" | "done" | "failed";

export interface ProgressStep {
  id: string;
  label: string;
  status: StepStatus;
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Animates through real server step outcomes cleanly (~380ms per step, or near-instant
 * when `prefers-reduced-motion` is enabled).
 */
export async function replayServerSteps(options: {
  stepDefs: ReadonlyArray<{ id: string; label: string }>;
  serverSteps?: ProgressStep[];
  ok: boolean;
  failedStep?: string;
  onUpdate: (steps: ProgressStep[]) => void;
}): Promise<void> {
  const delay = prefersReducedMotion() ? 25 : 380;
  const defs = options.stepDefs;

  const failIndex = options.ok
    ? -1
    : Math.max(
        0,
        defs.findIndex((s) => s.id === options.failedStep),
      );

  for (let i = 0; i < defs.length; i += 1) {
    if (!options.ok && i > failIndex) {
      break;
    }

    // Show step i running
    options.onUpdate(
      defs.map((step, idx) => ({
        id: step.id,
        label: step.label,
        status: idx < i ? "done" : idx === i ? "running" : "pending",
      })),
    );
    await sleep(delay);

    const serverMatch = options.serverSteps?.find((s) => s.id === defs[i].id);
    const failedHere = !options.ok && (i === failIndex || serverMatch?.status === "failed");

    options.onUpdate(
      defs.map((step, idx) => ({
        id: step.id,
        label: step.label,
        status: idx < i ? "done" : idx === i ? (failedHere ? "failed" : "done") : "pending",
      })),
    );

    if (failedHere) break;
  }
}

export function DeleteProgressPanel({
  steps,
  error,
  successMessage,
}: {
  steps: ProgressStep[];
  error: string | null;
  successMessage: string | null;
}) {
  return (
    <div
      aria-live="polite"
      className="w-full space-y-3 rounded-xl border border-line-strong bg-ink-raised p-4"
    >
      <ul className="space-y-2.5">
        {steps.map((step) => (
          <li key={step.id} className="flex items-center gap-3 text-[13px]">
            <StepIcon status={step.status} />
            <span
              className={
                step.status === "failed"
                  ? "font-medium text-danger"
                  : step.status === "done"
                    ? "text-fg"
                    : step.status === "running"
                      ? "font-medium text-fg"
                      : "text-fg-subtle"
              }
            >
              {step.label}
            </span>
          </li>
        ))}
      </ul>

      {error ? (
        <p
          role="alert"
          className="ds-input border border-danger/40 bg-surface-hover px-3 py-2 text-[12.5px] font-medium text-danger"
        >
          {error}
        </p>
      ) : null}

      {successMessage ? (
        <p
          role="status"
          className="ds-input border border-success/40 bg-surface-hover px-3 py-2 text-[13px] font-medium text-success"
        >
          {successMessage}
        </p>
      ) : null}
    </div>
  );
}

function StepIcon({ status }: { status: StepStatus }) {
  if (status === "running") {
    return (
      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center" aria-label="Running">
        <svg
          viewBox="0 0 24 24"
          className="h-4 w-4 animate-spin text-accent-fg motion-reduce:hidden"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.5" />
          <path d="M12 3a9 9 0 0 1 9 9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
        <span className="hidden font-mono text-[11px] text-accent-fg motion-reduce:inline">
          ...
        </span>
      </span>
    );
  }

  if (status === "done") {
    return (
      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center text-success" aria-label="Done">
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="m4.5 10.5 3.5 3.5 7.5-7.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    );
  }

  if (status === "failed") {
    return (
      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center text-danger" aria-label="Failed">
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="m5 5 10 10M15 5 5 15" strokeLinecap="round" />
        </svg>
      </span>
    );
  }

  return (
    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center text-fg-subtle" aria-label="Pending">
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-60" />
    </span>
  );
}
