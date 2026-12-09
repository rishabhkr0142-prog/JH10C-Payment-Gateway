export type OtpPhase = "idle" | "filling" | "verifying" | "success" | "error" | "locked";

export interface OtpSubmitResult {
  ok: boolean;
  error?: string;
  lockedUntil?: string;
}

export function createEmptyOtpDigits(length = 6): string[] {
  return Array.from({ length }, () => "");
}

export function applyOtpChange(
  digits: readonly string[],
  index: number,
  rawInput: string,
  length = 6,
): { nextDigits: string[]; focusIndex: number; completedCode: string | null } {
  const clean = rawInput.replace(/\D/g, "");
  const nextDigits = Array.from({ length }, (_, idx) => digits[idx] ?? "");

  if (!clean) {
    nextDigits[index] = "";
    return { nextDigits, focusIndex: index, completedCode: null };
  }

  if (clean.length >= length) {
    for (let i = 0; i < length; i += 1) {
      nextDigits[i] = clean[i] ?? "";
    }
    const completed = nextDigits.join("");
    return {
      nextDigits,
      focusIndex: length - 1,
      completedCode: completed.length === length ? completed : null,
    };
  }

  if (clean.length === 1) {
    nextDigits[index] = clean;
    const allFilled = nextDigits.every((d) => /^\d$/.test(d));
    const focusIndex = allFilled ? Math.min(index + 1, length - 1) : Math.min(index + 1, length - 1);
    return {
      nextDigits,
      focusIndex,
      completedCode: allFilled ? nextDigits.join("") : null,
    };
  }

  let cursor = index;
  for (let i = 0; i < clean.length && cursor < length; i += 1) {
    nextDigits[cursor] = clean[i] ?? "";
    cursor += 1;
  }
  const allFilled = nextDigits.every((d) => /^\d$/.test(d));
  return {
    nextDigits,
    focusIndex: Math.min(cursor, length - 1),
    completedCode: allFilled ? nextDigits.join("") : null,
  };
}

export function applyOtpPaste(
  digits: readonly string[],
  startIndex: number,
  pastedText: string,
  length = 6,
): { nextDigits: string[]; focusIndex: number; completedCode: string | null } {
  const clean = pastedText.replace(/\D/g, "");
  const targetStart = clean.length >= length ? 0 : startIndex;
  return applyOtpChange(digits, targetStart, clean, length);
}

export function applyOtpKeyDown(
  digits: readonly string[],
  index: number,
  key: string,
  length = 6,
): { nextDigits: string[]; focusIndex: number; handled: boolean } {
  const nextDigits = Array.from({ length }, (_, idx) => digits[idx] ?? "");

  if (key === "Backspace") {
    if (nextDigits[index]) {
      nextDigits[index] = "";
      return { nextDigits, focusIndex: index, handled: true };
    }
    if (index > 0) {
      nextDigits[index - 1] = "";
      return { nextDigits, focusIndex: index - 1, handled: true };
    }
    return { nextDigits, focusIndex: 0, handled: true };
  }

  if (key === "Delete") {
    nextDigits[index] = "";
    return { nextDigits, focusIndex: index, handled: true };
  }

  if (key === "ArrowLeft") {
    return { nextDigits, focusIndex: Math.max(0, index - 1), handled: true };
  }

  if (key === "ArrowRight") {
    return { nextDigits, focusIndex: Math.min(length - 1, index + 1), handled: true };
  }

  if (key === "Home") {
    return { nextDigits, focusIndex: 0, handled: true };
  }

  if (key === "End") {
    return { nextDigits, focusIndex: length - 1, handled: true };
  }

  return { nextDigits, focusIndex: index, handled: false };
}

export function computeLockSecondsRemaining(
  lockedUntil: string | null | undefined,
  nowMs = Date.now(),
): number {
  if (!lockedUntil) return 0;
  const targetMs = new Date(lockedUntil).getTime();
  if (!Number.isFinite(targetMs) || targetMs <= nowMs) return 0;
  return Math.ceil((targetMs - nowMs) / 1000);
}

export function formatLockCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins > 0) return `${mins}m ${String(secs).padStart(2, "0")}s`;
  return `${secs}s`;
}

export function resolveOtpOutcomeTransition(
  result: OtpSubmitResult,
  nowMs = Date.now(),
): {
  phase: OtpPhase;
  clearTiles: boolean;
  focusFirstTile: boolean;
  error: string | null;
  lockedUntil: string | null;
} {
  if (result.ok) {
    return {
      phase: "success",
      clearTiles: false,
      focusFirstTile: false,
      error: null,
      lockedUntil: null,
    };
  }

  const lockSecs = computeLockSecondsRemaining(result.lockedUntil, nowMs);
  if (lockSecs > 0) {
    return {
      phase: "locked",
      clearTiles: true,
      focusFirstTile: false,
      error: result.error ?? "Too many failed attempts. Please wait before trying again.",
      lockedUntil: result.lockedUntil ?? null,
    };
  }

  return {
    phase: "error",
    clearTiles: true,
    focusFirstTile: true,
    error: result.error ?? "Invalid verification code.",
    lockedUntil: null,
  };
}

export function getOtpMotionClasses(phase: OtpPhase, reducedMotion: boolean): {
  containerClass: string;
  tileClass: string;
  bubbleClass: string;
  useGooFilter: boolean;
} {
  if (reducedMotion) {
    return {
      containerClass: "",
      tileClass: "",
      bubbleClass: "",
      useGooFilter: false,
    };
  }

  return {
    containerClass: phase === "error" ? "lg-otp-error-shake" : "",
    tileClass: phase === "verifying" ? "lg-otp-verifying" : "",
    bubbleClass: phase === "success" ? "lg-bubble" : "",
    useGooFilter: true,
  };
}
