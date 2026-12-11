import type { Metadata } from "next";
import { headers } from "next/headers";
import { BRAND } from "@/lib/brand";
import { loadDashboardContext } from "@/lib/dashboard/merchant-context";
import { merchantIdString } from "@/lib/models/merchants";
import {
  expireOrderIfDue,
  listOrdersForMerchant,
  maybeRunThrottledAutoDeleteForMerchant,
  merchantTotals,
} from "@/lib/models/orders";
import { formatPaiseCompact } from "@/lib/money";
import { toSafeOrderDetailView } from "@/lib/orders/details-core";
import { resolvePublicBaseUrl } from "@/lib/setup/guide-content";
import {
  DashboardPageHeader,
  MerchantAccountRequired,
} from "@/components/merchant/merchant-required";
import {
  OrdersTable,
  type DashboardOrderListItem,
} from "@/components/merchant/orders-table";
import { StatTile } from "@/components/merchant/stat-tile";
import { Button } from "@/components/ui/button";
import { WhatsAppSupportLink } from "@/components/ui/whatsapp-support-link";
import { buildDashboardSupportMessage } from "@/lib/support";
import { hasOfficialWhatsAppSvg } from "@/lib/support-assets";

export const metadata: Metadata = {
  title: "Orders",
};

export default async function DashboardOrdersPage() {
  const { merchant } = await loadDashboardContext("/dashboard/orders");

  if (!merchant) {
    return (
      <div className="space-y-6">
        <DashboardPageHeader
          eyebrow="Orders"
          title="Payment orders"
          description="Orders created through POST /api/orders appear here with status, amount, items, and masked UTRs."
        />
        <MerchantAccountRequired feature="payment orders" />
      </div>
    );
  }

  const merchantId = merchantIdString(merchant);
  // Throttled lazy cleanup (at most once every 10 minutes per merchant).
  await maybeRunThrottledAutoDeleteForMerchant({
    merchant,
    source: "orders_page",
  });

  const [rawOrders, totals, reqHeaders] = await Promise.all([
    listOrdersForMerchant({ merchantId, limit: 100 }),
    merchantTotals(merchantId),
    headers(),
  ]);
  const orders = await Promise.all(rawOrders.map(expireOrderIfDue));

  const baseUrl = resolvePublicBaseUrl({
    envSiteUrl:
      process.env.NEXT_PUBLIC_SITE_URL ??
      (process.env.NODE_ENV === "production" ? BRAND.productionUrl : undefined),
    forwardedProto: reqHeaders.get("x-forwarded-proto"),
    host: reqHeaders.get("x-forwarded-host") ?? reqHeaders.get("host"),
  });

  const rows: DashboardOrderListItem[] = orders.map((order) => {
    const safe = toSafeOrderDetailView(order);
    return {
      ...safe,
      checkoutUrl:
        safe.status === "pending"
          ? `${baseUrl}/pay/${encodeURIComponent(safe.orderId)}`
          : null,
    };
  });

  return (
    <div className="space-y-6">
      <DashboardPageHeader
        eyebrow="Orders"
        title="Payment orders"
        description="Orders created through POST /api/orders with item breakdown, live status, and masked UTR submission."
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label="Total revenue" value={formatPaiseCompact(totals.revenuePaise)} />
        <StatTile label="Today" value={formatPaiseCompact(totals.todayRevenuePaise)} />
        <StatTile label="Paid orders" value={String(totals.paidCount)} />
        <StatTile label="Pending" value={String(totals.pendingCount)} />
      </div>

      {rows.length === 0 ? (
        <div className="card space-y-4 p-5 sm:p-6">
          <h2 className="text-base font-semibold text-fg">No orders yet</h2>
          <p className="text-[13.5px] leading-relaxed text-fg-muted">
            Orders appear here after the customer submits a UTR.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button href="/docs" variant="primary" size="sm" className="w-full sm:w-auto">
              Read API docs
            </Button>
            <Button href="/dashboard/api-key" variant="secondary" size="sm" className="w-full sm:w-auto">
              View API key
            </Button>
            <WhatsAppSupportLink
              message={buildDashboardSupportMessage(merchant.branding?.name || merchant.businessName)}
              variant="secondary"
              showOfficialIcon={hasOfficialWhatsAppSvg()}
              className="w-full sm:w-auto"
            />
          </div>
        </div>
      ) : (
        <OrdersTable orders={rows} />
      )}
    </div>
  );
}
