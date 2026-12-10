/**
 * Sidebar & console navigation config (pure data — safe for Server Components).
 */

export type ConsoleIconName =
  | "overview"
  | "guide"
  | "orders"
  | "unmatched"
  | "key"
  | "mail"
  | "webhook"
  | "review"
  | "settings"
  | "merchants"
  | "payments"
  | "audit"
  | "compass"
  | "sparkles"
  | "help"
  | "book"
  | "palette"
  | "external";

export interface ConsoleNavItem {
  label: string;
  href?: string;
  icon: ConsoleIconName;
  badge?: string;
  disabled?: boolean;
}

export const MERCHANT_SIDEBAR_ITEMS: readonly ConsoleNavItem[] = [
  { label: "Overview", href: "/dashboard", icon: "overview" },
  { label: "Setup guide", href: "/dashboard/setup", icon: "guide" },
  { label: "Orders", href: "/dashboard/orders", icon: "orders" },
  { label: "Unmatched payments", href: "/dashboard/unmatched", icon: "unmatched" },
  { label: "API key", href: "/dashboard/api-key", icon: "key" },
  { label: "Email forwarding", href: "/dashboard/forwarding", icon: "mail" },
  { label: "Webhook", href: "/dashboard/webhook", icon: "webhook" },
  { label: "Checkout design", href: "/dashboard/checkout-design", icon: "palette" },
  { label: "Leave a review", href: "/dashboard/review", icon: "review" },
  { label: "Audit logs", href: "/dashboard/audit-logs", icon: "audit" },
  { label: "Settings", href: "/dashboard/settings", icon: "settings" },
] as const;

export const MERCHANT_SETTINGS_ITEMS: readonly ConsoleNavItem[] = [
  { label: "Password", href: "/dashboard/settings/password", icon: "key" },
  { label: "UPI ID", href: "/dashboard/settings/upi", icon: "payments" },
] as const;

export const ADMIN_SIDEBAR_ITEMS: readonly ConsoleNavItem[] = [
  { label: "Overview", href: "/admin", icon: "overview" },
  { label: "Merchants", href: "/admin/merchants", icon: "merchants" },
  { label: "Admins", href: "/admin/admins", icon: "audit" },
  { label: "Orders & payments", href: "/admin/payments", icon: "payments" },
  { label: "Site settings", href: "/admin/settings", icon: "settings" },
  { label: "Reviews", href: "/admin/reviews", icon: "review" },
  { label: "Audit logs", href: "/admin/audit-logs", icon: "audit" },
] as const;

export const CONSOLE_WEBSITE_ITEMS: readonly ConsoleNavItem[] = [
  { label: "How it works", href: "/#how-it-works", icon: "compass" },
  { label: "Features", href: "/#features", icon: "sparkles" },
  { label: "FAQ", href: "/#faq", icon: "help" },
  { label: "API Docs", href: "/docs", icon: "book" },
  { label: "Designs", href: "/designs", icon: "palette" },
  { label: "View site", href: "/", icon: "external" },
] as const;
