"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRegisteredRefreshHandler } from "@/components/ui/refresh-context";
import {
  formatRelativeUpdatedLabel,
  getRefreshMotionProps,
  runGuardedRefresh,
} from "@/lib/ui/refresh-state";
import { cn } from "@/lib/utils";

function usePrefersReducedMotion(override?: boolean): boolean {
  const [reduced, setReduced] = useState(Boolean(override));

  useEffect(() => {
    if (override !== undefined) {
      setReduced(override);
      return;
    }
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [override]);

  return reduced;
}

/**
 * Reusable page refresh button for `/dashboard/*` and `/admin/*` headers.
 * Calls custom `onRefresh` (or registered context handler) for client-fetched views,
 * otherwise calls `router.refresh()`. Enforces single-flight locking, 2s minimum gap,
 * relative updated timestamp, keyboard/focus accessibility, and reduced-motion support.
 */
export function RefreshButton({
  onRefresh,
  className,
  reducedMotion: reducedMotionOverride,
}: {
  onRefresh?: () => Promise<void> | void;
  className?: string;
  reducedMotion?: boolean;
}) {
  const router = useRouter();
  const contextHandler = useRegisteredRefreshHandler();
  const reducedMotion = usePrefersReducedMotion(reducedMotionOverride);

  const [loading, setLoading] = useState(false);
  const [lastUpdatedMs, setLastUpdatedMs] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [error, setError] = useState<string | null>(null);

  const loadingRef = useRef(false);
  const lastTriggeredRef = useRef<number | null>(null);

  // Keep relative updated label ("Updated just now" -> "Updated 1m ago") fresh each minute.
  useEffect(() => {
    if (lastUpdatedMs === null) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [lastUpdatedMs]);

  const handleClick = useCallback(async () => {
    const startMs = Date.now();
    const activeCustom = onRefresh ?? contextHandler;

    const outcome = await runGuardedRefresh({
      state: {
        loading: loadingRef.current,
        lastTriggeredMs: lastTriggeredRef.current,
      },
      nowMs: startMs,
      perform: async () => {
        loadingRef.current = true;
        lastTriggeredRef.current = startMs;
        setLoading(true);
        setError(null);

        if (activeCustom) {
          await activeCustom();
        } else {
          router.refresh();
          // Brief settle window so users get visible feedback before resetting idle state.
          await new Promise((resolve) => setTimeout(resolve, 350));
        }
      },
    });

    if (outcome.skipped) {
      return;
    }

    loadingRef.current = false;
    setLoading(false);

    if (outcome.ok) {
      setLastUpdatedMs(outcome.updatedAtMs);
      setNowMs(outcome.updatedAtMs);
      setError(null);
    } else {
      setError(outcome.error);
    }
  }, [onRefresh, contextHandler, router]);

  const motion = getRefreshMotionProps(reducedMotion, loading);
  const relativeLabel = formatRelativeUpdatedLabel(lastUpdatedMs, nowMs);

  return (
    <div className={cn("inline-flex flex-wrap items-center justify-end gap-2", className)}>
      {error ? (
        <span role="alert" className="text-[11.5px] font-medium text-danger">
          {error}
        </span>
      ) : relativeLabel ? (
        <span aria-live="polite" className="font-mono text-[11px] text-fg-muted">
          {relativeLabel}
        </span>
      ) : null}

      <button
        type="button"
        onClick={() => void handleClick()}
        disabled={loading}
        aria-label="Refresh data"
        aria-busy={loading}
        data-refresh-state={loading ? "loading" : error ? "error" : "idle"}
        data-reduced-motion={reducedMotion ? "true" : "false"}
        className="ds-btn inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-surface px-2.5 text-[12.5px] font-medium text-fg transition-colors hover:border-fg-subtle hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-9 sm:px-3"
      >
        <svg
          viewBox="0 0 24 24"
          className={motion.iconClassName}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.85}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
          <path d="M3 3v5h5" />
          <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
          <path d="M21 21v-5h-5" />
        </svg>
        <span className="hidden sm:inline">{motion.buttonLabel}</span>
      </button>
    </div>
  );
}
