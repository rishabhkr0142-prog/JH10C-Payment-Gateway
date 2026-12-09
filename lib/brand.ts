/**
 * Central brand configuration for JH10CPAY.ONLINE.
 *
 * Kept pure (no `"server-only"` or DB imports) so Client Components, Server
 * Components, metadata, prompts, and offline unit tests can all import it.
 */
export const BRAND = {
  name: "JH10CPAY.ONLINE",
  shortName: "JH10CPAY",
  domain: "jh10cpay.online",
  productionUrl: "https://jh10cpay.online",
  supportEmail: "support@jh10cpay.online",
  logoPath: "/logo.png",
  logoWidth: 640,
  logoHeight: 242,
  logoAlt: "JH10CPAY.ONLINE logo",
  iconPath: "/icon.png",
  iconSize: 512,
  tagline: "UPI payment gateway built around FamPay receipts",
  description:
    "Independent UPI payment gateway tooling for JH10CPAY.ONLINE with merchant accounts, test mode, signed webhooks, and FamPay receipt verification.",
} as const;

/**
 * Replaces legacy "UPI PAYGATE" prose in stored settings documents while leaving
 * merchant-facing environment variable names untouched.
 */
export function normalizeLegacyBrandText(value: string): string {
  return value.replace(/\bUPI\s+PAYGATE\b/gi, BRAND.name);
}
