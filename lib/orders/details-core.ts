import type { OrderDocument, OrderLineItem, OrderStatus } from "../models/gateway-types";
import { maskUtrValue } from "../audit/log-core.ts";

/**
 * Pure order detail serialization, line-item math (`Other charges`), timeline
 * construction, and strict secret-free projection helpers.
 */

export interface ComputedOrderLineItem extends OrderLineItem {
  lineTotalPaise: number;
}

export interface OrderTimelineEntry {
  key: "created" | "utrSubmitted" | "paid" | "expired";
  label: string;
  at: string | null;
  done: boolean;
}

export interface SafeOrderDetailView {
  orderId: string;
  externalOrderId: string;
  merchantId: string;
  status: OrderStatus;
  amountPaise: number;
  description: string;
  items: ComputedOrderLineItem[];
  itemsSubtotalPaise: number;
  otherChargesPaise: number;
  utrLast4: string | null;
  timeline: OrderTimelineEntry[];
  createdAt: string;
  expiresAt: string;
  paidAt: string | null;
  utrSubmittedAt: string | null;
  deletedAt: string | null;
}

export const MAX_BULK_DELETE_ORDER_IDS = 100;

/**
 * Shared eligibility rule for both UI and server API:
 * only expired orders without `deletedAt` can ever be soft-deleted.
 */
export function isOrderDeletable(order: {
  status: OrderStatus | string;
  deletedAt?: Date | string | null;
}): boolean {
  return order.status === "expired" && (order.deletedAt === null || order.deletedAt === undefined);
}

/**
 * Shared visibility predicate for merchant & admin order lists, stats, and search:
 * an order is visible only after a customer has submitted a UTR or it is paid.
 * Orders with no submitted UTR stay stored in MongoDB for checkout, status polling,
 * direct order detail lookup, and matching, without cluttering merchant lists.
 */
export const VISIBLE_ORDER_FILTER = {
  $or: [
    { status: "paid" as const },
    { utrSubmissionsCount: { $gt: 0 } },
    { submittedUtr: { $type: "string" as const, $ne: "" } },
    { utr: { $type: "string" as const, $ne: "" } },
  ],
};

export function isOrderVisibleInList(order: {
  status: OrderStatus | string;
  utrSubmissionsCount?: number | null;
  submittedUtr?: string | null;
  utr?: string | null;
}): boolean {
  if (order.status === "paid") return true;
  if ((order.utrSubmissionsCount ?? 0) > 0) return true;
  if (typeof order.submittedUtr === "string" && order.submittedUtr.trim().length > 0) return true;
  if (typeof order.utr === "string" && order.utr.trim().length > 0) return true;
  return false;
}

export interface OrderItemsBreakdown {
  items: ComputedOrderLineItem[];
  itemsSubtotalPaise: number;
  otherChargesPaise: number;
}

export function computeOrderItemsBreakdown(
  items: OrderLineItem[] | undefined | null,
  totalAmountPaise: number,
): OrderItemsBreakdown {
  const safeItems: ComputedOrderLineItem[] = Array.isArray(items)
    ? items.map((item) => ({
        name: String(item.name ?? "").slice(0, 80),
        category: String(item.category ?? "").slice(0, 40),
        quantity: Number.isInteger(item.quantity) ? item.quantity : 1,
        unitAmountPaise: Number.isInteger(item.unitAmountPaise) ? item.unitAmountPaise : 0,
        lineTotalPaise:
          (Number.isInteger(item.quantity) ? item.quantity : 1) *
          (Number.isInteger(item.unitAmountPaise) ? item.unitAmountPaise : 0),
      }))
    : [];

  const itemsSubtotalPaise = safeItems.reduce((acc, item) => acc + item.lineTotalPaise, 0);
  const otherChargesPaise =
    safeItems.length > 0 && itemsSubtotalPaise < totalAmountPaise
      ? totalAmountPaise - itemsSubtotalPaise
      : 0;

  return {
    items: safeItems,
    itemsSubtotalPaise,
    otherChargesPaise,
  };
}

export function buildOrderTimeline(order: Pick<
  OrderDocument,
  "status" | "createdAt" | "utrSubmittedAt" | "paidAt" | "expiresAt"
>): OrderTimelineEntry[] {
  return [
    {
      key: "created",
      label: "Order created",
      at: order.createdAt,
      done: true,
    },
    {
      key: "utrSubmitted",
      label: "Customer UTR submitted",
      at: order.utrSubmittedAt ?? null,
      done: Boolean(order.utrSubmittedAt),
    },
    {
      key: "paid",
      label: "Payment confirmed",
      at: order.paidAt ?? null,
      done: order.status === "paid" && Boolean(order.paidAt),
    },
    {
      key: "expired",
      label: "Order expired",
      at: order.status === "expired" ? order.expiresAt : null,
      done: order.status === "expired",
    },
  ];
}

/**
 * Strips all sensitive fields (never outputs `upiIdSnapshot`, full `utr`,
 * `submittedUtr`, `returnUrl`, API keys, or inbound addresses).
 */
export function toSafeOrderDetailView(
  order: OrderDocument & { _id: { toString(): string } },
): SafeOrderDetailView {
  const breakdown = computeOrderItemsBreakdown(order.items, order.amountPaise);
  const rawUtr = order.utr || order.submittedUtr || null;

  return {
    orderId: order._id.toString(),
    externalOrderId: order.externalOrderId,
    merchantId: order.merchantId,
    status: order.status,
    amountPaise: order.amountPaise,
    description:
      (order.description ?? "").trim() ||
      (order.customerNote ?? "").trim() ||
      `Order ${order.externalOrderId}`,
    items: breakdown.items,
    itemsSubtotalPaise: breakdown.itemsSubtotalPaise,
    otherChargesPaise: breakdown.otherChargesPaise,
    utrLast4: rawUtr ? maskUtrValue(rawUtr) : null,
    timeline: buildOrderTimeline(order),
    createdAt: order.createdAt,
    expiresAt: order.expiresAt,
    paidAt: order.paidAt ?? null,
    utrSubmittedAt: order.utrSubmittedAt ?? null,
    deletedAt: order.deletedAt ? new Date(order.deletedAt).toISOString() : null,
  };
}
