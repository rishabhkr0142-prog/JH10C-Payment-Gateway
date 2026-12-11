/**
 * Lightweight request step timer gated strictly behind `ENABLE_TIMING_LOGS=1`.
 * Off by default; emits only route name and integer millisecond counts (never IDs or secrets).
 */
export function createStepTimer(routeLabel: string) {
  const enabled = process.env.ENABLE_TIMING_LOGS === "1";
  const t0 = enabled ? performance.now() : 0;
  let last = t0;
  const steps: Record<string, number> = {};

  return {
    mark(step: string): void {
      if (!enabled) return;
      const now = performance.now();
      steps[step] = Math.round((now - last) * 10) / 10;
      last = now;
    },
    flush(extra?: Record<string, string | number>): void {
      if (!enabled) return;
      const totalMs = Math.round((performance.now() - t0) * 10) / 10;
      console.info(
        JSON.stringify({
          timing: routeLabel,
          totalMs,
          steps,
          ...(extra ?? {}),
        }),
      );
    },
  };
}
