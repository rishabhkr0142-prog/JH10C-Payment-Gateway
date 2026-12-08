import type { Metadata } from "next";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { PayCheckout } from "@/components/checkout/pay-checkout";
import { findMerchantById } from "@/lib/models/merchants";
import { expireOrderIfDue, findOrderById } from "@/lib/models/orders";
import { paiseToUpiAmount } from "@/lib/money";
import { validateSafeReturnUrl } from "@/lib/validation-gateway";

/**
 * /pay/[orderId] — Hosted UPI checkout page (Stage 2).
 *
 * Uses `upiIdSnapshot` captured at order creation time, generates the UPI QR
 * server-side with `qrcode`, and delegates live countdown, UTR submission, and
 * visibility-aware 4s polling to `PayCheckout`.
 */

export const metadata: Metadata = {
  title: "UPI Checkout",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function PayPage({
  params,
}: {
  params: Promise<{ orderId: string }>;
}) {
  const { orderId } = await params;

  const existing = await findOrderById(orderId);
  if (!existing) {
    notFound();
  }

  const order = await expireOrderIfDue(existing);

  const merchant = order.merchantNameSnapshot
    ? null
    : await findMerchantById(order.merchantId);

  const businessName =
    order.merchantNameSnapshot ||
    merchant?.businessName ||
    merchant?.branding?.name ||
    "Merchant";

  const upiId = order.upiIdSnapshot || merchant?.upiId || "";
  const amountFormatted = paiseToUpiAmount(order.amountPaise);
  const upiLink = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(
    businessName,
  )}&am=${amountFormatted}&cu=INR&tn=${encodeURIComponent(order.externalOrderId)}`;

  const qrDataUrl =
    order.status === "pending" && upiId
      ? await QRCode.toDataURL(upiLink, {
          width: 240,
          margin: 2,
          color: { dark: "#000000", light: "#ffffff" },
          errorCorrectionLevel: "M",
        })
      : "";

  const initialSecondsLeft =
    order.status === "pending"
      ? Math.max(0, Math.floor((new Date(order.expiresAt).getTime() - Date.now()) / 1000))
      : 0;

  const safeReturnUrlCheck = validateSafeReturnUrl(order.returnUrl);
  const safeReturnUrl = safeReturnUrlCheck.ok ? safeReturnUrlCheck.value : null;

  return (
    <PayCheckout
      orderId={order._id.toString()}
      externalOrderId={order.externalOrderId}
      businessName={businessName}
      amountPaise={order.amountPaise}
      initialStatus={order.status}
      expiresAt={order.expiresAt}
      initialSecondsLeft={initialSecondsLeft}
      upiLink={upiLink}
      qrDataUrl={qrDataUrl}
      initialHasUtr={Boolean(order.submittedUtr)}
      customerNote={order.customerNote ?? ""}
      returnUrl={safeReturnUrl}
    />
  );
}
