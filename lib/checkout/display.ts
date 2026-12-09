/**
 * Pure payer-checkout display and postMessage payload helpers.
 */

export type CheckoutMessageType = "success" | "closed" | "expired" | "failed";

export interface CheckoutPostMessage {
  source: "jh10cpay";
  type: CheckoutMessageType;
  orderId: string;
}

const DISALLOWED_STORE_NAMES = new Set(["owner", "owner account", "admin"]);

/**
 * Resolves a clean store name for `/pay/[orderId]` without ever exposing `"OWNER"`
 * or falling back to raw internal identifiers.
 */
export function sanitizeCheckoutStoreName(
  candidates: Array<string | null | undefined>,
  fallback = "Verified Store",
): string {
  for (const raw of candidates) {
    if (!raw) continue;
    const cleaned = raw.replace(/\s+/g, " ").trim().slice(0, 60);
    if (!cleaned) continue;
    if (DISALLOWED_STORE_NAMES.has(cleaned.toLowerCase())) continue;
    return cleaned;
  }
  return fallback;
}

/**
 * Formats a concise payer-safe description line ("Order <short ref>") and omits
 * internal technical tokens or raw URLs from `customerNote`.
 */
export function formatCheckoutDescription(
  externalOrderId: string,
  customerNote?: string | null,
): string {
  const cleanRef = externalOrderId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
  const base = cleanRef ? `Order ${cleanRef}` : "Payment order";

  const note = (customerNote ?? "").replace(/\s+/g, " ").trim();
  if (
    note &&
    note.length <= 64 &&
    !/https?:\/\/|[{}`<>]/i.test(note) &&
    !/^(merchant_|ord_|pay_|upg_)/i.test(note) &&
    note.toLowerCase() !== cleanRef.toLowerCase()
  ) {
    return `${base} — ${note}`;
  }

  return base;
}

/** Builds a strictly minimal postMessage payload containing zero sensitive fields. */
export function buildCheckoutPostMessage(
  type: CheckoutMessageType,
  orderId: string,
): CheckoutPostMessage {
  return {
    source: "jh10cpay",
    type,
    orderId,
  };
}
