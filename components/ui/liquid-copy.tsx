"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  LIQUID_COPY_RESET_MS,
  executeLiquidCopyAction,
  getCopyAnnouncementText,
  getCopyMotionClasses,
  type CopyPhase,
} from "@/lib/ui/liquid-copy-state";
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
 * Liquid-glass copy button with rising liquid fill overlay on click,
 * fallback textarea copy support, error reporting, and secret-safe aria-live output.
 */
export function LiquidCopy({
  value,
  label = "Copy",
  copiedLabel = "Copied",
  errorLabel = "Copy failed",
  size = "sm",
  variant = "secondary",
  className,
  reducedMotion: reducedMotionOverride,
}: {
  value: string;
  label?: string;
  copiedLabel?: string;
  errorLabel?: string;
  size?: "sm" | "md";
  variant?: "secondary" | "ghost" | "solid";
  className?: string;
  reducedMotion?: boolean;
}) {
  const reducedMotion = usePrefersReducedMotion(reducedMotionOverride);
  const [phase, setPhase] = useState<CopyPhase>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const copy = useCallback(async () => {
    await executeLiquidCopyAction({
      value,
      write: writeClipboard,
      onPhase: setPhase,
      resetMs: LIQUID_COPY_RESET_MS,
      scheduleReset: (cb, ms) => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(cb, ms);
      },
    });
  }, [value]);

  const variantClasses = {
    secondary:
      "border border-line-strong bg-surface text-fg-muted hover:border-fg-subtle hover:text-fg",
    ghost: "border border-transparent text-fg-subtle hover:bg-surface-hover hover:text-fg",
    solid: "bg-accent text-on-accent hover:bg-accent-hover",
  }[variant];

  const sizeClasses = {
    sm: "h-11 px-3 text-[12px] sm:h-9",
    md: "h-11 px-3.5 text-[12.5px] sm:h-10",
  }[size];

  const motion = getCopyMotionClasses(reducedMotion);
  const statusAnnouncement = getCopyAnnouncementText({ phase, copiedLabel, errorLabel });
  const activeText =
    phase === "copied" ? copiedLabel : phase === "error" ? errorLabel : label;

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={phase === "copied" ? copiedLabel : phase === "error" ? errorLabel : label}
      data-copy-phase={phase}
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center gap-1.5 overflow-hidden whitespace-nowrap rounded-lg font-medium transition-colors",
        sizeClasses,
        variantClasses,
        phase === "copied" && "border-success/50 text-fg",
        phase === "error" && "border-danger/60 text-danger",
        className,
      )}
    >
      {/* Rising liquid fill layer */}
      <span
        aria-hidden="true"
        data-active={phase === "copied" ? "true" : "false"}
        className={cn(
          "pointer-events-none absolute inset-0",
          motion.liquidLayerClass,
          phase === "copied"
            ? "bg-success/20 opacity-100"
            : "bg-accent-soft opacity-0",
        )}
      />

      <span aria-hidden="true" className="relative z-10 grid h-3.5 w-3.5 place-items-center">
        {phase === "copied" ? <CheckGlyph /> : phase === "error" ? <ErrorGlyph /> : <CopyGlyph />}
      </span>

      <span className="relative z-10">{activeText}</span>
      <span className="sr-only" aria-live="polite">
        {statusAnnouncement}
      </span>
    </button>
  );
}

function CopyGlyph() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} className="h-3.5 w-3.5">
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M6 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

function CheckGlyph() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.1} className="h-3.5 w-3.5 text-success">
      <path d="m5 12.5 4.5 4.5L19 6.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ErrorGlyph() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-3.5 w-3.5 text-danger">
      <path d="M12 8v4m0 4h.01" strokeLinecap="round" />
      <circle cx="12" cy="12" r="9" />
    </svg>
  );
}

async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* Fall through to textarea + execCommand fallback */
  }

  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}
