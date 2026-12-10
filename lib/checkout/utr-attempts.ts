/**
 * Pure customer UTR input helpers shared between server order persistence
 * and checkout UI (`PayCheckout`).
 */

const UTR_DIGITS_RE = /^\d{12}$/;

/** Strips any non-digit characters (handling spaces/dashes from paste) up to 12 digits. */
export function normalizeDigitsOnlyUtr(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, 12);
}

export function isValidUtrDigits(raw: string): boolean {
  return UTR_DIGITS_RE.test(raw);
}

export function formatUtrWarning(): string {
  return "Enter your UTR carefully (12 digits). If you made a mistake, you can enter it again until the timer ends.";
}
