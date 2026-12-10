/**
 * Pure refresh button timing, cooldown (2-second minimum gap), relative timestamp
 * formatting, error handling, and reduced-motion helpers.
 *
 * Kept free of React / Next imports so Node unit tests verify every invariant.
 */

export const REFRESH_MIN_GAP_MS = 2000;
export const REFRESH_ERROR_MESSAGE = "Could not refresh. Try again.";

export interface RefreshGateState {
  loading: boolean;
  lastTriggeredMs: number | null;
}

export function canStartRefresh(
  state: RefreshGateState,
  nowMs = Date.now(),
): { allowed: true } | { allowed: false; reason: "loading" | "cooldown" } {
  if (state.loading) {
    return { allowed: false, reason: "loading" };
  }
  if (
    state.lastTriggeredMs !== null &&
    nowMs - state.lastTriggeredMs < REFRESH_MIN_GAP_MS
  ) {
    return { allowed: false, reason: "cooldown" };
  }
  return { allowed: true };
}

export function formatRelativeUpdatedLabel(
  updatedAtMs: number | null,
  nowMs = Date.now(),
): string {
  if (updatedAtMs === null || !Number.isFinite(updatedAtMs)) {
    return "";
  }
  const elapsedMs = Math.max(0, nowMs - updatedAtMs);
  if (elapsedMs < 45_000) {
    return "Updated just now";
  }
  if (elapsedMs < 60 * 60_000) {
    const minutes = Math.max(1, Math.floor(elapsedMs / 60_000));
    return `Updated ${minutes}m ago`;
  }
  const hours = Math.max(1, Math.floor(elapsedMs / (60 * 60_000)));
  return `Updated ${hours}h ago`;
}

export function getRefreshMotionProps(
  reducedMotion: boolean,
  loading: boolean,
): { iconClassName: string; buttonLabel: string } {
  if (reducedMotion) {
    return {
      iconClassName: "h-4 w-4 shrink-0",
      buttonLabel: loading ? "Updating…" : "Refresh",
    };
  }
  return {
    iconClassName: loading
      ? "h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none"
      : "h-4 w-4 shrink-0",
    buttonLabel: loading ? "Refreshing…" : "Refresh",
  };
}

export async function runGuardedRefresh(options: {
  state: RefreshGateState;
  nowMs?: number;
  perform: () => Promise<void> | void;
}): Promise<
  | { skipped: true; reason: "loading" | "cooldown" }
  | { skipped: false; ok: true; updatedAtMs: number }
  | { skipped: false; ok: false; error: string }
> {
  const nowMs = options.nowMs ?? Date.now();
  const gate = canStartRefresh(options.state, nowMs);
  if (!gate.allowed) {
    return { skipped: true, reason: gate.reason };
  }

  try {
    await options.perform();
    return { skipped: false, ok: true, updatedAtMs: Date.now() };
  } catch {
    return { skipped: false, ok: false, error: REFRESH_ERROR_MESSAGE };
  }
}
