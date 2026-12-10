/**
 * Pure state-machine builder for real step-by-step dashboard action progress.
 *
 * Drives real phases without fake timers or percentages:
 *   "Checking" -> "Verifying 2FA" (only if step-up needed) -> "Working" -> "Refreshing list" -> done/failed
 */

export type ActionProgressPhase =
  | "idle"
  | "checking"
  | "verifying_2fa"
  | "working"
  | "refreshing"
  | "done"
  | "failed";

export type ProgressStepStatus = "pending" | "active" | "done" | "failed";

export type ProgressStepId = "checking" | "verifying_2fa" | "working" | "refreshing";

export interface ProgressStepItem {
  id: ProgressStepId;
  label: string;
  status: ProgressStepStatus;
}

export function buildActionProgressSteps(options: {
  phase: ActionProgressPhase;
  needed2fa: boolean;
  failedAtPhase?: ProgressStepId;
  refreshLabel?: string;
}): ProgressStepItem[] {
  const { phase, needed2fa, failedAtPhase, refreshLabel = "Refreshing list" } = options;

  if (phase === "idle") return [];

  const order: Array<{ id: ProgressStepId; label: string }> = [
    { id: "checking", label: "Checking" },
    ...(needed2fa ? [{ id: "verifying_2fa" as const, label: "Verifying 2FA" }] : []),
    { id: "working", label: "Working" },
    { id: "refreshing", label: refreshLabel },
  ];

  const rank = (id: ProgressStepId): number => order.findIndex((item) => item.id === id);

  if (phase === "done") {
    return order.map((item) => ({ ...item, status: "done" }));
  }

  if (phase === "failed") {
    const failedIdx = failedAtPhase ? rank(failedAtPhase) : rank("working");
    const safeIdx = failedIdx >= 0 ? failedIdx : 0;
    return order.map((item, idx) => ({
      ...item,
      status: idx < safeIdx ? "done" : idx === safeIdx ? "failed" : "pending",
    }));
  }

  const activeIdx = rank(phase);
  return order.map((item, idx) => ({
    ...item,
    status: idx < activeIdx ? "done" : idx === activeIdx ? "active" : "pending",
  }));
}
