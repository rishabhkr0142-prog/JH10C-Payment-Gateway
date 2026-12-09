export type CopyPhase = "idle" | "copied" | "error";

export const LIQUID_COPY_RESET_MS = 1800;

/**
 * Returns ONLY status text for `aria-live` announcements — never echoes secrets or raw copied values.
 */
export function getCopyAnnouncementText(options: {
  phase: CopyPhase;
  copiedLabel?: string;
  errorLabel?: string;
}): string {
  if (options.phase === "copied") {
    return options.copiedLabel || "Copied";
  }
  if (options.phase === "error") {
    return options.errorLabel || "Copy failed";
  }
  return "";
}

export function getCopyMotionClasses(reducedMotion: boolean): {
  liquidLayerClass: string;
} {
  return {
    liquidLayerClass: reducedMotion ? "" : "lg-copy-liquid",
  };
}

/**
 * Shared copy-action helper: invokes clipboard writer and triggers copied/error
 * state + automatic reset timer so UI behavior stays deterministic and testable.
 */
export async function executeLiquidCopyAction(options: {
  value: string;
  write: (text: string) => Promise<boolean>;
  onPhase: (phase: CopyPhase) => void;
  scheduleReset: (cb: () => void, ms: number) => void;
  resetMs?: number;
}): Promise<boolean> {
  let ok = false;
  try {
    ok = await options.write(options.value);
  } catch {
    ok = false;
  }
  options.onPhase(ok ? "copied" : "error");
  options.scheduleReset(() => options.onPhase("idle"), options.resetMs ?? LIQUID_COPY_RESET_MS);
  return ok;
}
