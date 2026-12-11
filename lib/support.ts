/**
 * Centralized WhatsApp support configuration, sanitizer, and prefilled URL builders.
 *
 * Kept free of `"server-only"` and `@/` runtime aliases so unit tests can import
 * and verify message redaction, length caps, and URL formatting directly in Node.
 */

export const SUPPORT_WHATSAPP_E164 = "18259247058";
export const MAX_SUPPORT_MESSAGE_LENGTH = 300;
export const DEFAULT_SUPPORT_MESSAGE = "Hi JH10CPAY.ONLINE, I need help.";

const SENSITIVE_PATTERNS: readonly RegExp[] = [
  // Merchant bearer API keys (even after punctuation or underscores)
  /(?<![A-Za-z0-9])upg_[A-Za-z0-9_-]+/gi,
  // Email addresses
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
  // 12-digit UPI UTR numbers (not surrounded by other digits)
  /(?<!\d)\d{12}(?!\d)/g,
  // 24-hex MongoDB ObjectIds (even when prefixed like ord_<id>)
  /(?<![a-f0-9])[a-f0-9]{24}(?![a-f0-9])/gi,
  // Generic long token/secret substrings (32+ chars)
  /[A-Za-z0-9+/=_-]{32,}/g,
];

/**
 * Strips control characters, redacts secrets/PII/full ObjectIds/UTRs,
 * normalizes whitespace, and caps output length.
 */
export function sanitizeSupportText(raw: string | null | undefined, maxLen = 120): string {
  if (!raw || typeof raw !== "string") return "";
  let cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  for (const pattern of SENSITIVE_PATTERNS) {
    cleaned = cleaned.replace(pattern, "[redacted]");
  }

  return cleaned.slice(0, maxLen).trim();
}

export function capSupportMessage(message: string): string {
  const sanitized = sanitizeSupportText(message, MAX_SUPPORT_MESSAGE_LENGTH);
  if (!sanitized) return DEFAULT_SUPPORT_MESSAGE;
  if (sanitized.length <= MAX_SUPPORT_MESSAGE_LENGTH) return sanitized;
  return sanitized.slice(0, MAX_SUPPORT_MESSAGE_LENGTH).trim();
}

/** Builds a public `https://wa.me/...` support URL with an encoded, capped message. */
export function buildWhatsAppLink(message: string = DEFAULT_SUPPORT_MESSAGE): string {
  const safeMessage = capSupportMessage(message);
  return `https://wa.me/${SUPPORT_WHATSAPP_E164}?text=${encodeURIComponent(safeMessage)}`;
}

/** Formats integer paise for plain-text WhatsApp messages (e.g. `300` or `1.50`). */
export function formatSupportRsAmount(amountPaise: number): string {
  if (!Number.isFinite(amountPaise) || amountPaise < 0) return "0";
  return (amountPaise / 100).toFixed(2).replace(/\.00$/, "");
}

export function formatShortOrderRef(externalOrderId?: string | null, orderId?: string | null): string {
  const safeExternal = sanitizeSupportText(externalOrderId, 24);
  if (safeExternal && safeExternal !== "[redacted]") {
    return safeExternal;
  }
  const idStr = typeof orderId === "string" ? orderId.trim() : "";
  if (idStr.length >= 6) {
    return idStr.slice(-6).toUpperCase();
  }
  return "ORDER";
}

export function buildDashboardSupportMessage(merchantName?: string | null): string {
  const safeName = sanitizeSupportText(merchantName, 60);
  if (safeName) {
    return capSupportMessage(
      `Hi JH10CPAY.ONLINE, I need help with my merchant dashboard. Merchant: ${safeName}.`,
    );
  }
  return "Hi JH10CPAY.ONLINE, I need help with my merchant dashboard.";
}

export function buildOrderSupportMessage(input: {
  externalOrderId: string;
  amountPaise: number;
  status: string;
}): string {
  const safeOrder = sanitizeSupportText(input.externalOrderId, 48) || "ORDER";
  const safeAmount = formatSupportRsAmount(input.amountPaise);
  const safeStatus = sanitizeSupportText(input.status, 24) || "unknown";
  return capSupportMessage(
    `Hi JH10CPAY.ONLINE, I need help with an order. Order: ${safeOrder}, Amount: Rs ${safeAmount}, Status: ${safeStatus}.`,
  );
}

/** Deliberately omits UTR from unmatched payment messages. */
export function buildUnmatchedPaymentSupportMessage(input: {
  amountPaise: number;
  paymentTime: string;
}): string {
  const safeAmount = formatSupportRsAmount(input.amountPaise);
  const safeTime = sanitizeSupportText(input.paymentTime, 48) || "unknown time";
  return capSupportMessage(
    `Hi JH10CPAY.ONLINE, I have an unmatched payment. Amount: Rs ${safeAmount}, Time: ${safeTime}.`,
  );
}

export function buildForwardingSupportMessage(merchantName?: string | null): string {
  const safeName = sanitizeSupportText(merchantName, 60);
  if (safeName) {
    return capSupportMessage(
      `Hi JH10CPAY.ONLINE, I need help with Gmail forwarding setup. Merchant: ${safeName}.`,
    );
  }
  return "Hi JH10CPAY.ONLINE, I need help with Gmail forwarding setup.";
}

export function buildPageSupportMessage(
  pageName: "API key" | "Setup guide" | "Settings",
  merchantName?: string | null,
): string {
  const safeName = sanitizeSupportText(merchantName, 60);
  if (safeName) {
    return capSupportMessage(
      `Hi JH10CPAY.ONLINE, I need help with my merchant ${pageName}. Merchant: ${safeName}.`,
    );
  }
  return capSupportMessage(`Hi JH10CPAY.ONLINE, I need help with my merchant ${pageName}.`);
}

export function buildCheckoutPayerSupportMessage(input: {
  externalOrderId?: string | null;
  orderId?: string | null;
  amountPaise: number;
}): string {
  const shortRef = formatShortOrderRef(input.externalOrderId, input.orderId);
  const safeAmount = formatSupportRsAmount(input.amountPaise);
  return capSupportMessage(
    `Hi, I need help with my payment. Order: ${shortRef}, Amount: Rs ${safeAmount}.`,
  );
}

export function buildErrorSupportMessage(errorLabel: string): string {
  const safeLabel = sanitizeSupportText(errorLabel, 80) || "Unexpected error";
  return capSupportMessage(`Hi JH10CPAY.ONLINE, I got an error: ${safeLabel}.`);
}
