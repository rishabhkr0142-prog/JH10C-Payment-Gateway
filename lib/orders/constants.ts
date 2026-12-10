/**
 * Shared order lifecycle and UTR submission constants (safe for client, server, and Node tests).
 */

export const ORDER_EXPIRY_SECONDS = 300;
export const ORDER_EXPIRY_MINUTES = ORDER_EXPIRY_SECONDS / 60;
export const ORDER_EXPIRY_MS = ORDER_EXPIRY_SECONDS * 1000;

/** Minimum delay between distinct UTR submissions on the same order. */
export const UTR_COOLDOWN_SECONDS = 3;
export const UTR_COOLDOWN_MS = UTR_COOLDOWN_SECONDS * 1000;

/** Anti-abuse lifetime cap per order while pending within the 5-minute window. */
export const MAX_UTR_SUBMISSIONS_PER_ORDER = 40;

/** Background soft-delete age for hidden expired orders that never received a UTR. */
export const HIDDEN_NO_UTR_CLEANUP_AFTER_MINUTES = 24 * 60;
