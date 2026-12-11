import { BRAND } from "@/lib/brand";
import type { SiteSettings } from "@/lib/types";

/**
 * Runtime fallback settings.
 *
 * Strictly truthful defaults for the current JH10CPAY.ONLINE build:
 *   - No sample testimonials, baseline numbers, or fake announcement bars
 *   - No fake contact links or placeholder UPI IDs
 *   - Copy reflects what actually works today (test mode, signed webhooks,
 *     Discord OAuth2, and FamPay email parsing in testing)
 */
export function defaultSettings(): Omit<SiteSettings, "updatedAt"> {
  return {
    siteName: BRAND.name,
    heroTitle: BRAND.tagline.charAt(0).toUpperCase() + BRAND.tagline.slice(1) + ".",
    heroSubtitle:
      "Sign in with Discord or Google to get your forwarding inbox, API key, and webhook secret. Explore test mode today while automated FamPay email parsing is in active testing.",
    announcementBar: {
      enabled: false,
      text: "",
      href: "",
    },
    whatsappLink: "",
    discordLink: "",
    supportEmail: "",
    upiId: "",
    features: [
      {
        icon: "verify",
        title: "Payment verification from FamPay email",
        description:
          "Designed to match UPI payments by reading forwarded FamPay receipt emails and checking their DKIM signatures (currently in testing).",
      },
      {
        icon: "shield",
        title: "Signed webhooks",
        description:
          "Each merchant account receives a 32-byte webhook signing secret and an API key that can be rotated from the dashboard.",
      },
      {
        icon: "bolt",
        title: "Test mode",
        description:
          "New merchant accounts start in test mode so you can inspect credentials, forwarding setup, and webhook configuration safely.",
      },
      {
        icon: "discord",
        title: "Discord OAuth2 sign-in",
        description:
          "Buyers and site owners sign in via Discord (`identify` scope only) without storing passwords or email credentials.",
      },
    ],
    faqs: [
      {
        question: `What is ${BRAND.name}?`,
        answer:
          `${BRAND.name} is an independent payment-gateway tool for merchants. It pairs per-merchant forwarding addresses, API keys, and signed webhooks with FamPay receipt email parsing. It is not an official FamPay or bank product.`,
      },
      {
        question: "What works right now in this build?",
        answer:
          "Merchant signup, API key generation and rotation, webhook secret management, Discord OAuth2 sign-in, admin settings/review moderation, and test-mode merchant dashboards are live. Automated FamPay email verification and live order checkout are still in active development.",
      },
      {
        question: "How does test mode work?",
        answer:
          "Every new merchant account starts in test mode. You can inspect your API key prefix, forwarding address, and webhook settings in the dashboard without handling real money.",
      },
      {
        question: `Is ${BRAND.name} affiliated with FamPay or NPCI?`,
        answer:
          `No. ${BRAND.name} is an independent tool and is not an official FamPay product. It is not endorsed by or affiliated with FamPay or any bank.`,
      },
    ],
  };
}
