import fs from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { PayCheckout, type CheckoutUpiAppBadge } from "@/components/checkout/pay-checkout";
import { WhatsAppSupportLink } from "@/components/ui/whatsapp-support-link";
import {
  formatCheckoutDescription,
  sanitizeCheckoutStoreName,
} from "@/lib/checkout/display";
import { resolveMerchantCheckoutBranding } from "@/lib/checkout/branding";
import { buildCheckoutFramingPolicy } from "@/lib/checkout/embed-policy";
import { getSiteSettings } from "@/lib/data";
import { findMerchantById } from "@/lib/models/merchants";
import { expireOrderIfDue, findOrderById } from "@/lib/models/orders";
import { hasRecentUnclaimedPaymentWithDifferentUtr } from "@/lib/models/payments";
import { paiseToUpiAmount } from "@/lib/money";
import { ORDER_EXPIRY_SECONDS } from "@/lib/orders/constants";
import { computeOrderItemsBreakdown } from "@/lib/orders/details-core";
import { buildErrorSupportMessage } from "@/lib/support";
import { hasOfficialWhatsAppSvg } from "@/lib/support-assets";
import { validateSafeReturnUrl } from "@/lib/validation-gateway";

/**
 * /pay/[orderId] — Clean payer-only UPI checkout page (hosted + `?embed=1`).
 *
 * Uses `upiIdSnapshot` captured at order creation time, strips all marketing chrome,
 * never displays "OWNER", and refuses iframe embedding unless the merchant explicitly
 * authorized the parent origin in `allowedOrigins`.
 */

export const metadata: Metadata = {
  title: "UPI Checkout",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function PayPage({
  params,
  searchParams,
}: {
  params: Promise<{ orderId: string }>;
  searchParams: Promise<{ embed?: string; origin?: string }>;
}) {
  const [{ orderId }, sp, reqHeaders] = await Promise.all([
    params,
    searchParams,
    headers(),
  ]);

  const existing = await findOrderById(orderId);
  if (!existing) {
    notFound();
  }

  const order = await expireOrderIfDue(existing);
  const [merchant, siteSettings] = await Promise.all([
    findMerchantById(order.merchantId),
    getSiteSettings(),
  ]);

  const isEmbed = sp.embed === "1";
  const host = reqHeaders.get("x-forwarded-host") ?? reqHeaders.get("host");
  const proto =
    reqHeaders.get("x-forwarded-proto") ??
    (host && (host.startsWith("localhost") || host.startsWith("127.0.0.1")) ? "http" : "https");
  const selfOrigin =
    process.env.NEXT_PUBLIC_SITE_URL || (host ? `${proto}://${host}` : null);

  const framing = buildCheckoutFramingPolicy({
    isEmbed,
    allowedOrigins: merchant?.allowedOrigins ?? [],
    requestedParentOrigin: typeof sp.origin === "string" ? sp.origin : null,
    refererHeader: reqHeaders.get("referer"),
    selfOrigin,
  });

  // Never render embeddable checkout content when embed is refused.
  if (isEmbed && !framing.embedAllowed) {
    return (
      <main className="flex min-h-[260px] items-center justify-center bg-ink p-6 text-center text-fg">
        <div className="max-w-sm space-y-3 rounded-xl border border-line bg-ink-raised p-5">
          <p className="text-[14px] font-semibold text-fg">Embedding unavailable</p>
          <p className="text-[12.5px] leading-relaxed text-fg-muted">
            This merchant has not enabled popup checkout embedding for this website origin.
          </p>
          <div className="pt-1">
            <WhatsAppSupportLink
              message={buildErrorSupportMessage("Checkout embedding unavailable")}
              variant="secondary"
              showOfficialIcon={hasOfficialWhatsAppSvg()}
            />
          </div>
        </div>
      </main>
    );
  }

  const checkoutBranding = resolveMerchantCheckoutBranding(
    merchant,
    order.merchantNameSnapshot,
  );
  const storeName = checkoutBranding.storeName;
  const rawDescription = (order.description ?? "").trim();
  const description = rawDescription
    ? rawDescription
    : formatCheckoutDescription(order.externalOrderId, order.customerNote);

  const breakdown = computeOrderItemsBreakdown(order.items, order.amountPaise);

  const upiAppDir = path.join(process.cwd(), "public", "upi-apps");
  const resolveAppBadge = (id: string, name: string): CheckoutUpiAppBadge => {
    const file = `${id}.png`;
    const exists = fs.existsSync(path.join(upiAppDir, file));
    return {
      id,
      name,
      src: exists ? `/upi-apps/${file}` : null,
    };
  };
  const upiApps: CheckoutUpiAppBadge[] = [
    resolveAppBadge("gpay", "GPay"),
    resolveAppBadge("phonepe", "PhonePe"),
    resolveAppBadge("paytm", "Paytm"),
  ];

  const upiId = order.upiIdSnapshot || merchant?.upiId || "";
  const amountFormatted = paiseToUpiAmount(order.amountPaise);
  const upiLink = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(
    storeName,
  )}&am=${amountFormatted}&cu=INR&tn=${encodeURIComponent(order.externalOrderId)}`;

  const qrDataUrl =
    order.status === "pending" && upiId
      ? await QRCode.toDataURL(upiLink, {
          width: 220,
          margin: 2,
          color: { dark: "#000000", light: "#ffffff" },
          errorCorrectionLevel: "M",
        })
      : "";

  const expiresMs = new Date(order.expiresAt).getTime();
  const initialSecondsLeft =
    order.status === "pending"
      ? Math.max(
          0,
          Number.isFinite(expiresMs)
            ? Math.floor((expiresMs - Date.now()) / 1000)
            : ORDER_EXPIRY_SECONDS,
        )
      : 0;

  const safeReturnUrlCheck = validateSafeReturnUrl(order.returnUrl);
  const safeReturnUrl = safeReturnUrlCheck.ok ? safeReturnUrlCheck.value : null;

  let initialAmountSeenWithDifferentUtr = false;
  if (order.status === "pending" && order.submittedUtr) {
    try {
      initialAmountSeenWithDifferentUtr = await hasRecentUnclaimedPaymentWithDifferentUtr({
        merchantId: order.merchantId,
        amountPaise: order.amountPaise,
        submittedUtr: order.submittedUtr,
        createdAt: order.createdAt,
        expiresAt: order.expiresAt,
      });
    } catch {
      initialAmountSeenWithDifferentUtr = false;
    }
  }

  return (
    <PayCheckout
      orderId={order._id.toString()}
      externalOrderId={order.externalOrderId}
      storeName={storeName}
      description={description}
      items={breakdown.items}
      otherChargesPaise={breakdown.otherChargesPaise}
      upiApps={upiApps}
      amountPaise={order.amountPaise}
      initialStatus={order.status}
      expiresAt={order.expiresAt}
      initialSecondsLeft={initialSecondsLeft}
      upiLink={upiLink}
      qrDataUrl={qrDataUrl}
      initialHasUtr={Boolean(order.submittedUtr)}
      initialUtrSubmittedAt={order.utrSubmittedAt ?? null}
      initialAmountSeenWithDifferentUtr={initialAmountSeenWithDifferentUtr}
      branding={checkoutBranding}
      returnUrl={safeReturnUrl}
      isEmbed={isEmbed}
      validatedParentOrigin={framing.validatedParentOrigin}
      supportEmail={siteSettings?.supportEmail ?? ""}
      showOfficialWhatsAppIcon={hasOfficialWhatsAppSvg()}
    />
  );
}
