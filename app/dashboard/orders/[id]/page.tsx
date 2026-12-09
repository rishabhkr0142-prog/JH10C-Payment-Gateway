import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { listAuditEventsForOrder } from "@/lib/audit/log";
import { BRAND } from "@/lib/brand";
import { loadDashboardContext } from "@/lib/dashboard/merchant-context";
import { merchantIdString } from "@/lib/models/merchants";
import { expireOrderIfDue, findOrderById } from "@/lib/models/orders";
import { toSafeOrderDetailView } from "@/lib/orders/details-core";
import { resolvePublicBaseUrl } from "@/lib/setup/guide-content";
import {
  DashboardPageHeader,
  MerchantAccountRequired,
} from "@/components/merchant/merchant-required";
import { OrderDetailView } from "@/components/merchant/order-detail-view";

export const metadata: Metadata = {
  title: "Order details",
};

export default async function DashboardOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const [{ id }, { merchant }] = await Promise.all([
    params,
    loadDashboardContext("/dashboard/orders"),
  ]);

  if (!merchant) {
    return (
      <div className="space-y-6">
        <DashboardPageHeader
          eyebrow="Orders"
          title="Order details"
          description="Sign in to a merchant store profile to view order items, timeline, and audit trail."
        />
        <MerchantAccountRequired feature="order details" />
      </div>
    );
  }

  const merchantId = merchantIdString(merchant);
  const existing = await findOrderById(id);
  if (!existing || existing.merchantId !== merchantId || existing.deletedAt) {
    notFound();
  }

  const order = await expireOrderIfDue(existing);
  const orderId = order._id.toString();

  const [auditEvents, reqHeaders] = await Promise.all([
    listAuditEventsForOrder({
      orderId,
      merchantId,
      excludeAdminInternal: true,
    }),
    headers(),
  ]);

  const baseUrl = resolvePublicBaseUrl({
    envSiteUrl:
      process.env.NEXT_PUBLIC_SITE_URL ??
      (process.env.NODE_ENV === "production" ? BRAND.productionUrl : undefined),
    forwardedProto: reqHeaders.get("x-forwarded-proto"),
    host: reqHeaders.get("x-forwarded-host") ?? reqHeaders.get("host"),
  });

  const safeOrder = toSafeOrderDetailView(order);
  const pendingCheckoutUrl =
    safeOrder.status === "pending"
      ? `${baseUrl}/pay/${encodeURIComponent(safeOrder.orderId)}`
      : null;

  return (
    <OrderDetailView
      order={safeOrder}
      auditEvents={auditEvents}
      pendingCheckoutUrl={pendingCheckoutUrl}
    />
  );
}
