/**
 * Post-ingestion actions for an accepted FamApp receipt email.
 *
 * Kept pure (injects reconcile & cleanup callbacks) so unit tests can simulate
 * cleanup errors without touching MongoDB or core order-matching internals.
 */

export interface AcceptedPostProcessResult {
  matchOutcome: string;
  verificationCleanup: "cleared" | "failed";
}

export async function runAcceptedPaymentPostProcess(options: {
  merchantId: string;
  utr: string;
  reconcile: (merchantId: string, utr: string) => Promise<{ outcome: string; reason?: string }>;
  clearVerifications: (merchantId: string) => Promise<void>;
  onError?: (stage: "reconcile" | "verification_cleanup", message: string) => void;
}): Promise<AcceptedPostProcessResult> {
  let matchOutcome = "skipped";
  try {
    const matched = await options.reconcile(options.merchantId, options.utr);
    matchOutcome =
      matched.outcome === "no_match" && matched.reason
        ? `no_match:${matched.reason}`
        : matched.outcome;
  } catch (error) {
    matchOutcome = "error";
    options.onError?.(
      "reconcile",
      error instanceof Error ? error.message : "unknown",
    );
  }

  let verificationCleanup: "cleared" | "failed" = "cleared";
  try {
    await options.clearVerifications(options.merchantId);
  } catch (error) {
    verificationCleanup = "failed";
    options.onError?.(
      "verification_cleanup",
      error instanceof Error ? error.message : "unknown",
    );
  }

  return { matchOutcome, verificationCleanup };
}
