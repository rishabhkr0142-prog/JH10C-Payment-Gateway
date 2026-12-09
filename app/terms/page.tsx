import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";
import { BRAND } from "@/lib/brand";
import { getSiteSettings } from "@/lib/data";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: `The terms that apply when using ${BRAND.name}.`,
};

export default async function TermsPage() {
  const settings = await getSiteSettings();
  const contact = settings?.supportEmail || BRAND.supportEmail;

  return (
    <LegalPage
      title="Terms of Service"
      updated="December 2026"
      intro="Plain-language terms for buying digital products from this store. If anything here is unclear, ask support before you pay."
      sections={[
        {
          heading: "What you are buying",
          body: "A digital license or access link for the duration shown at checkout. Nothing physical ships. Delivery happens on the order page and, where enabled, in your Discord DMs.",
        },
        {
          heading: "Pricing and payment",
          body: "All prices are in Indian Rupees and include applicable taxes. Payment is collected over UPI directly between your bank app and our UPI ID. We never receive or store your card number, UPI PIN, or banking credentials.",
        },
        {
          heading: "Delivery",
          body: "Orders are delivered automatically once your UPI reference is verified. Typical delivery is under one minute; bank-side delays can push this to fifteen minutes. If verification fails, submit the UTR shown in your bank app and the order is checked again.",
        },
        {
          heading: "Replacement policy",
          body: "If a delivered key or link does not work, we replace it free of charge within the purchased duration. Replacement requires the original order reference. Replacement is not a cash refund.",
        },
        {
          heading: "Refunds",
          body: "Digital keys cannot be returned once revealed, so completed deliveries are final. Undelivered orders that cannot be fulfilled are refunded in full to the originating UPI ID.",
        },
        {
          heading: "Acceptable use",
          body: "Products are for personal use unless a reseller tier was purchased. Reselling below your tier, sharing private profiles, or attempting to charge back a delivered order results in termination without refund.",
        },
        {
          heading: "Liability",
          body: "We are not affiliated with the brands whose products we resell. Service availability depends on those third parties. Our liability is limited to the amount you paid for the affected order.",
        },
        {
          heading: "Contact",
          body: `Questions about these terms: ${contact}. We answer within one business day.`,
        },
      ]}
    />
  );
}
