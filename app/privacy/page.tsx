import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";
import { BRAND } from "@/lib/brand";
import { getSiteSettings } from "@/lib/data";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: `What data ${BRAND.name} collects, why, and how long it is kept.`,
};

export default async function PrivacyPage() {
  const settings = await getSiteSettings();
  const contact = settings?.supportEmail || BRAND.supportEmail;

  return (
    <LegalPage
      title="Privacy Policy"
      updated="December 2026"
      intro="We collect the minimum needed to deliver an order and support you afterwards. No advertising trackers, no data sales."
      sections={[
        {
          heading: "What we collect",
          body: "Your email address, the products and plans you ordered, the UPI transaction reference you submit, and (optionally) your Discord ID if you want delivery there. Server logs record IP addresses for abuse prevention and are rotated automatically.",
        },
        {
          heading: "What we never collect",
          body: "Card numbers, UPI PINs, bank passwords, or OTPs. Payments happen inside your own UPI app; we only see the resulting transaction reference.",
        },
        {
          heading: "Why we hold it",
          body: "To verify payments, deliver purchases, honour replacements, prevent fraud, and answer support requests. Order records are retained for accounting and replacement claims.",
        },
        {
          heading: "Cookies",
          body: "One http-only session cookie if you sign in as an administrator. No analytics or advertising cookies are set by this site.",
        },
        {
          heading: "Third parties",
          body: "MongoDB Atlas hosts the database and Vercel hosts the application. Both process data on our behalf under their own data processing terms. We do not sell or rent data to anyone.",
        },
        {
          heading: "Your rights",
          body: `You can request a copy or deletion of your data at any time by writing to ${contact}. Orders required for accounting may be retained in anonymised form.`,
        },
        {
          heading: "Contact",
          body: `Privacy questions: ${contact}.`,
        },
      ]}
    />
  );
}
