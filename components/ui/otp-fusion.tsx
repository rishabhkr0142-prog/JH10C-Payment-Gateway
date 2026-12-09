"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";
import { inputClass } from "@/components/admin/form-controls";
import { Button } from "@/components/ui/button";
import {
  applyOtpChange,
  applyOtpKeyDown,
  applyOtpPaste,
  computeLockSecondsRemaining,
  createEmptyOtpDigits,
  formatLockCountdown,
  getOtpMotionClasses,
  resolveOtpOutcomeTransition,
  type OtpPhase,
  type OtpSubmitResult,
} from "@/lib/ui/otp-fusion-state";
import { cn } from "@/lib/utils";

export type { OtpPhase, OtpSubmitResult } from "@/lib/ui/otp-fusion-state";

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
 * Liquid-glass 6-digit TOTP input with SVG gooey fusion on verified success,
 * shake/clear recovery on failure, lockout countdown, and backup-code toggle.
 */
export function OtpFusion({
  onSubmit,
  length = 6,
  disabled = false,
  onSuccess,
  allowBackupCode = true,
  initialLockedUntil = null,
  reducedMotion: reducedMotionOverride,
}: {
  onSubmit: (code: string) => Promise<OtpSubmitResult>;
  length?: number;
  disabled?: boolean;
  onSuccess?: () => void;
  allowBackupCode?: boolean;
  initialLockedUntil?: string | null;
  reducedMotion?: boolean;
}) {
  const reducedMotion = usePrefersReducedMotion(reducedMotionOverride);
  const gooId = useId().replace(/:/g, "");

  const [digits, setDigits] = useState<string[]>(() => createEmptyOtpDigits(length));
  const [phase, setPhase] = useState<OtpPhase>(() =>
    computeLockSecondsRemaining(initialLockedUntil) > 0 ? "locked" : "idle",
  );
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lockedUntil, setLockedUntil] = useState<string | null>(initialLockedUntil);
  const [lockSecondsLeft, setLockSecondsLeft] = useState<number>(() =>
    computeLockSecondsRemaining(initialLockedUntil),
  );

  const [backupMode, setBackupMode] = useState(false);
  const [backupInput, setBackupInput] = useState("");

  const tileRefs = useRef<Array<HTMLInputElement | null>>([]);
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const submittingRef = useRef(false);
  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (successTimerRef.current) clearTimeout(successTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!lockedUntil) {
      setLockSecondsLeft(0);
      return;
    }
    const update = () => {
      const remaining = computeLockSecondsRemaining(lockedUntil);
      setLockSecondsLeft(remaining);
      if (remaining <= 0) {
        setLockedUntil(null);
        setPhase("idle");
        setErrorMessage(null);
      }
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [lockedUntil]);

  const isLocked = phase === "locked" && lockSecondsLeft > 0;
  const inputsDisabled =
    disabled || phase === "verifying" || phase === "success" || isLocked;

  async function submitCode(rawCode: string) {
    if (submittingRef.current || inputsDisabled) return;
    submittingRef.current = true;
    setPhase("verifying");
    setErrorMessage(null);

    try {
      const result = await onSubmit(rawCode);
      const next = resolveOtpOutcomeTransition(result);
      setPhase(next.phase);
      setErrorMessage(next.error);
      setLockedUntil(next.lockedUntil);

      if (next.phase === "success") {
        if (successTimerRef.current) clearTimeout(successTimerRef.current);
        successTimerRef.current = setTimeout(() => {
          onSuccess?.();
        }, 900);
        return;
      }

      if (next.clearTiles) {
        if (backupMode) {
          setBackupInput("");
          requestAnimationFrame(() => backupInputRef.current?.focus());
        } else {
          setDigits(createEmptyOtpDigits(length));
          if (next.focusFirstTile) {
            requestAnimationFrame(() => tileRefs.current[0]?.focus());
          }
        }
      }
    } catch {
      setPhase("error");
      setErrorMessage("Verification failed. Please try again.");
      if (backupMode) {
        setBackupInput("");
        requestAnimationFrame(() => backupInputRef.current?.focus());
      } else {
        setDigits(createEmptyOtpDigits(length));
        requestAnimationFrame(() => tileRefs.current[0]?.focus());
      }
    } finally {
      submittingRef.current = false;
    }
  }

  function onTileChange(index: number, raw: string) {
    if (inputsDisabled) return;
    const { nextDigits, focusIndex, completedCode } = applyOtpChange(digits, index, raw, length);
    setDigits(nextDigits);
    setErrorMessage(null);
    setPhase(nextDigits.some(Boolean) ? "filling" : "idle");
    if (focusIndex !== index) {
      requestAnimationFrame(() => tileRefs.current[focusIndex]?.focus());
    }
    if (completedCode) {
      void submitCode(completedCode);
    }
  }

  function onTileKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (inputsDisabled) return;
    const { nextDigits, focusIndex, handled } = applyOtpKeyDown(digits, index, event.key, length);
    if (!handled) return;
    event.preventDefault();
    setDigits(nextDigits);
    if (phase === "error") setErrorMessage(null);
    setPhase(nextDigits.some(Boolean) ? "filling" : "idle");
    if (focusIndex !== index) {
      tileRefs.current[focusIndex]?.focus();
    }
  }

  function onTilePaste(index: number, event: ClipboardEvent<HTMLInputElement>) {
    if (inputsDisabled) return;
    const pasted = event.clipboardData.getData("text");
    if (!pasted) return;
    event.preventDefault();
    const { nextDigits, focusIndex, completedCode } = applyOtpPaste(
      digits,
      index,
      pasted,
      length,
    );
    setDigits(nextDigits);
    setErrorMessage(null);
    setPhase(nextDigits.some(Boolean) ? "filling" : "idle");
    requestAnimationFrame(() => tileRefs.current[focusIndex]?.focus());
    if (completedCode) {
      void submitCode(completedCode);
    }
  }

  const motion = getOtpMotionClasses(phase, reducedMotion);

  return (
    <div className="space-y-3">
      {motion.useGooFilter ? (
        <svg className="sr-only" aria-hidden="true" focusable="false">
          <defs>
            <filter id={gooId}>
              <feGaussianBlur in="SourceGraphic" stdDeviation="6" result="blur" />
              <feColorMatrix
                in="blur"
                mode="matrix"
                values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 18 -7"
                result="goo"
              />
              <feBlend in="SourceGraphic" in2="goo" />
            </filter>
          </defs>
        </svg>
      ) : null}

      {phase === "success" ? (
        <div
          role="status"
          aria-live="polite"
          className="relative flex min-h-14 items-center justify-center overflow-hidden rounded-full border border-success/50 bg-success/15 px-5 py-2.5 text-success transition-all duration-300"
          style={motion.useGooFilter ? { filter: `url(#${gooId})` } : undefined}
        >
          <span className="relative z-10 inline-flex items-center gap-2 text-[13.5px] font-semibold">
            <svg viewBox="0 0 24 24" className="h-4.5 w-4.5" fill="none" stroke="currentColor" strokeWidth={2.4} aria-hidden="true">
              <path d="m5 13 4 4L19 7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Verified
          </span>
          {!reducedMotion ? (
            <>
              <span
                aria-hidden="true"
                className={cn(
                  "pointer-events-none absolute left-1/4 bottom-2 h-2 w-2 rounded-full bg-success/55",
                  motion.bubbleClass,
                )}
              />
              <span
                aria-hidden="true"
                className={cn(
                  "pointer-events-none absolute right-1/3 bottom-1.5 h-1.5 w-1.5 rounded-full bg-success/70",
                  motion.bubbleClass,
                )}
                style={{ animationDelay: "120ms" }}
              />
              <span
                aria-hidden="true"
                className={cn(
                  "pointer-events-none absolute right-1/4 bottom-2.5 h-2 w-2 rounded-full bg-success/45",
                  motion.bubbleClass,
                )}
                style={{ animationDelay: "220ms" }}
              />
            </>
          ) : null}
        </div>
      ) : backupMode ? (
        <div className="space-y-2.5">
          <label htmlFor="otp-fusion-backup" className="block text-[12px] font-medium text-fg-muted">
            Backup code
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              ref={backupInputRef}
              id="otp-fusion-backup"
              type="text"
              autoComplete="one-time-code"
              spellCheck={false}
              value={backupInput}
              disabled={inputsDisabled}
              onChange={(event) => {
                setBackupInput(event.target.value);
                if (phase === "error") {
                  setPhase("filling");
                  setErrorMessage(null);
                }
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  const cleaned = backupInput.trim();
                  if (cleaned) void submitCode(cleaned);
                }
              }}
              placeholder="ABCD-EFGH"
              className={cn(inputClass, "lg-glass-tile flex-1 font-mono uppercase")}
            />
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={inputsDisabled || !backupInput.trim()}
              onClick={() => void submitCode(backupInput.trim())}
            >
              {phase === "verifying" ? "Verifying…" : "Verify"}
            </Button>
          </div>
        </div>
      ) : (
        <div
          className={cn("grid grid-cols-6 gap-2 sm:gap-2.5", motion.containerClass)}
          role="group"
          aria-label="6-digit verification code"
        >
          {digits.map((digit, index) => {
            const isFocused = focusedIndex === index && !inputsDisabled;
            const isError = phase === "error";
            return (
              <input
                key={index}
                ref={(el) => {
                  tileRefs.current[index] = el;
                }}
                type="text"
                inputMode="numeric"
                autoComplete={index === 0 ? "one-time-code" : "off"}
                maxLength={length}
                value={digit}
                disabled={inputsDisabled}
                aria-label={`Digit ${index + 1} of ${length}`}
                aria-invalid={isError}
                onFocus={() => setFocusedIndex(index)}
                onBlur={() => setFocusedIndex((cur) => (cur === index ? null : cur))}
                onChange={(event) => onTileChange(index, event.target.value)}
                onKeyDown={(event) => onTileKeyDown(index, event)}
                onPaste={(event) => onTilePaste(index, event)}
                className={cn(
                  "lg-glass-tile h-12 w-full rounded-xl border text-center font-mono text-lg font-semibold text-fg transition-[border-color,box-shadow,opacity,transform] duration-200 focus:outline-none sm:h-13 sm:text-xl",
                  isError
                    ? "border-danger text-danger"
                    : isFocused
                      ? "border-accent lg-otp-focus"
                      : "border-line-strong",
                  inputsDisabled && "cursor-not-allowed opacity-60",
                  motion.tileClass,
                )}
              />
            );
          })}
        </div>
      )}

      {phase === "verifying" ? (
        <p role="status" aria-live="polite" className="text-[11.5px] text-fg-muted">
          Verifying code…
        </p>
      ) : null}

      {isLocked ? (
        <p role="alert" className="text-[12px] font-medium text-danger">
          {errorMessage ? `${errorMessage} ` : "Too many failed attempts. "}
          Locked for {formatLockCountdown(lockSecondsLeft)}.
        </p>
      ) : errorMessage ? (
        <p role="alert" className="text-[12px] font-medium text-danger">
          {errorMessage}
        </p>
      ) : null}

      {allowBackupCode && phase !== "success" ? (
        <div>
          <button
            type="button"
            disabled={phase === "verifying" || isLocked}
            onClick={() => {
              setBackupMode((prev) => !prev);
              setDigits(createEmptyOtpDigits(length));
              setBackupInput("");
              setErrorMessage(null);
              if (phase === "error") setPhase("idle");
            }}
            className="text-[12px] font-medium text-fg-muted underline-offset-4 transition-colors hover:text-fg hover:underline disabled:cursor-not-allowed disabled:opacity-50"
          >
            {backupMode ? "Use 6-digit authenticator code instead" : "Use a backup code instead"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
