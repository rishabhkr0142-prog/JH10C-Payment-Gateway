import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";
import { BRAND } from "@/lib/brand";
import { getSiteSettings } from "@/lib/data";

export const metadata: Metadata = {
  title: "Refund Policy",
  description: `When ${BRAND.name} refunds an order and when it replaces it instead.`,
};

export default async function RefundsPage() {
  const settings = await getSiteSettings();
  const contact = settings?.supportEmail || BRAND.supportEmail;

  return (
    <LegalPage
      title="Refund Policy"
      updated="December 2026"
      intro="Digital goods cannot be un-delivered. Here is exactly how we handle failures, in plain terms."
      sections={[
        {
          heading: "Delivered and working",
          body: "Sales are final. Once a key or link is revealed, it cannot be returned. This mirrors how every legitimate digital store operates and is why we ask you to confirm the product before paying.",
        },
        {
          heading: "Delivered but not working",
          body: `Free replacement, no time limit within the purchased duration. Send the order reference and a screenshot of the error to ${contact}. Replacements are usually issued within minutes.`,
        },
        {
          heading: "Paid but never delivered",
          body: "If a payment is verified and cannot be fulfilled — for example the product went out of stock mid-order — you are refunded in full to the originating UPI ID, typically within 24 hours and never more than 3 business days.",
        },
        {
          heading: "Paid twice by mistake",
          body: "Duplicate payments for the same order are refunded in full once identified. Submit both UTRs so the duplicate can be matched.",
        },
        {
          heading: "Payment sent to the wrong UPI ID",
          body: "We cannot recover funds sent to an address that is not ours. Always copy the UPI ID from the checkout page rather than typing it manually.",
        },
        {
          heading: "Chargebacks",
          body: "Raising a chargeback on a delivered digital order results in permanent account termination and forfeits any remaining duration on other orders.",
        },
        {
          heading: "How to request",
          body: `Message support with your order reference and the UTR from your bank app: ${contact}. Refund decisions are confirmed in writing before any transfer.`,
        },
      ]}
    />
  );
}
