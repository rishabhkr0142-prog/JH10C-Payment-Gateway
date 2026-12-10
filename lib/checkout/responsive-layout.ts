/**
 * Pure responsive checkout layout constants and helpers shared across
 * `PayCheckout` and unit tests.
 */

export const DESKTOP_POPUP_MAX_WIDTH_PX = 820;
export const DESKTOP_TWO_COLUMN_MIN_WIDTH_PX = 760;
export const MOBILE_QR_COLLAPSE_BELOW_PX = 640;
export const COMPACT_ITEMS_LIMIT = 3;

export type CheckoutLayoutMode = "two-column" | "single-column";

export function getCheckoutLayoutMode(viewportWidthPx: number): CheckoutLayoutMode {
  return viewportWidthPx >= DESKTOP_TWO_COLUMN_MIN_WIDTH_PX
    ? "two-column"
    : "single-column";
}

export function getDefaultQrExpanded(viewportWidthPx: number): boolean {
  return viewportWidthPx >= MOBILE_QR_COLLAPSE_BELOW_PX;
}

export function sliceCompactOrderItems<T>(
  items: readonly T[],
  expanded: boolean,
): { visibleItems: T[]; hiddenCount: number } {
  if (expanded || items.length <= COMPACT_ITEMS_LIMIT) {
    return { visibleItems: [...items], hiddenCount: 0 };
  }
  return {
    visibleItems: items.slice(0, COMPACT_ITEMS_LIMIT),
    hiddenCount: items.length - COMPACT_ITEMS_LIMIT,
  };
}
