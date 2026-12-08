/**
 * Money helpers. Everything is integer paise (1 rupee = 100 paise).
 *
 * Two rules enforced here:
 *   1. Never use floating point for parsing an amount from text. `0.1 + 0.2`
 *      problems become real money problems. `parseRupeesToPaise` works on the
 *      string with integer arithmetic only.
 *   2. Formatting always derives from paise, so a stored value can never drift.
 */

export const PAISE_PER_RUPEE = 100;

/** 149900 → "₹1,499.00" */
export function formatPaise(paise: number): string {
  const safe = Number.isFinite(paise) ? Math.round(paise) : 0;
  const negative = safe < 0;
  const absolute = Math.abs(safe);

  const rupees = Math.floor(absolute / PAISE_PER_RUPEE);
  const fraction = absolute % PAISE_PER_RUPEE;

  const grouped = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(rupees);
  const decimals = String(fraction).padStart(2, "0");

  return `${negative ? "-" : ""}₹${grouped}.${decimals}`;
}

/** Compact form for stat tiles: 149900 → "₹1,499" (no decimals when .00). */
export function formatPaiseCompact(paise: number): string {
  const safe = Number.isFinite(paise) ? Math.round(paise) : 0;
  if (safe % PAISE_PER_RUPEE === 0) {
    return `₹${new Intl.NumberFormat("en-IN").format(safe / PAISE_PER_RUPEE)}`;
  }
  return formatPaise(safe);
}

/**
 * Parses a human/email amount string into integer paise.
 *
 * Accepts: "1,000.00", "₹1,000", "Rs 1000", "1000.5", "1000"
 * Rejects: empty, negative, more than 2 decimals, letters.
 *
 * Implemented with string splitting — no `parseFloat` anywhere.
 */
export function parseRupeesToPaise(input: string): { ok: true; paise: number } | { ok: false } {
  const cleaned = String(input ?? "")
    .replace(/[₹,\s]/g, "")
    .replace(/^(rs\.?|inr)/i, "")
    .trim();

  if (!cleaned) return { ok: false };
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return { ok: false };

  const [whole, fraction = ""] = cleaned.split(".");
  const paiseWhole = Number.parseInt(whole, 10);
  if (!Number.isSafeInteger(paiseWhole)) return { ok: false };

  const paiseFraction = Number.parseInt(fraction.padEnd(2, "0"), 10);
  const total = paiseWhole * PAISE_PER_RUPEE + paiseFraction;

  if (!Number.isSafeInteger(total) || total <= 0) return { ok: false };
  return { ok: true, paise: total };
}

/** Client-side amount input (rupees) → paise. Accepts a JS number safely. */
export function rupeesToPaise(rupees: number): number {
  // `Math.round` guards against 149.99 * 100 = 14998.999999999998.
  return Math.round(rupees * PAISE_PER_RUPEE);
}

export function paiseToRupees(paise: number): number {
  return Math.round(paise) / PAISE_PER_RUPEE;
}

/** 14995 -> "149.95" using integer math only (for UPI `am` query parameter). */
export function paiseToUpiAmount(paise: number): string {
  const safe = Number.isFinite(paise) ? Math.max(0, Math.round(paise)) : 0;
  const rupees = Math.floor(safe / PAISE_PER_RUPEE);
  const decimals = safe % PAISE_PER_RUPEE;
  return `${rupees}.${String(decimals).padStart(2, "0")}`;
}
