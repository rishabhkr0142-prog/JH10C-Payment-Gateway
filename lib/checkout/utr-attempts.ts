/**
 * Pure customer UTR input and submission-limit helpers shared between server
 * order persistence and checkout UI (`PayCheckout`).
 */

export const MAX_UTR_ATTEMPTS = 3;

const UTR_DIGITS_RE = /^\d{12}$/;

/** Strips any non-digit characters (handling spaces/dashes from paste) up to 12 digits. */
export function normalizeDigitsOnlyUtr(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, 12);
}

export function isValidUtrDigits(raw: string): boolean {
  return UTR_DIGITS_RE.test(raw);
}

export function computeAttemptsLeft(usedCount: number | null | undefined): number {
  const used =
    typeof usedCount === "number" && Number.isFinite(usedCount)
      ? Math.max(0, Math.trunc(usedCount))
      : 0;
  return Math.max(0, MAX_UTR_ATTEMPTS - used);
}

export function formatUtrLimitWarning(): string {
  return `Enter your UTR carefully. You can submit a UTR only ${MAX_UTR_ATTEMPTS} times for this order. Copy it from your UPI app, 12 digits. It is used only to verify your payment.`;
}
