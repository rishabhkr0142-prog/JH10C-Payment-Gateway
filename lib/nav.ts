/**
 * Navigation config.
 *
 * Deliberately NOT inside a `"use client"` module: importing a plain array from
 * a client component into a server component yields a module reference, not the
 * value, which breaks at render time.
 */

export interface NavLink {
  label: string;
  href: string;
}

export const NAV_LINKS: readonly NavLink[] = [
  { label: "How it works", href: "/#how-it-works" },
  { label: "Features", href: "/#features" },
  { label: "FAQ", href: "/#faq" },
  { label: "API Docs", href: "/docs" },
  { label: "Designs", href: "/designs" },
] as const;

export const ACCOUNT_LINKS: readonly NavLink[] = [
  { label: "Merchant dashboard", href: "/dashboard" },
  { label: "Merchant sign in", href: "/merchant-login" },
  { label: "Create merchant account", href: "/signup" },
  { label: "Admin", href: "/admin" },
] as const;

export const LEGAL_LINKS: readonly NavLink[] = [
  { label: "Terms of Service", href: "/terms" },
  { label: "Privacy Policy", href: "/privacy" },
  { label: "Refund Policy", href: "/refunds" },
] as const;
