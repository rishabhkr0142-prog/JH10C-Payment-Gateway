/** Small, dependency-free helpers shared by server and client code. */

/** Join conditional class names. */
export function cn(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(" ");
}

const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

/** 1999 → "₹1,999" */
export function formatPrice(value: number): string {
  return inrFormatter.format(Number.isFinite(value) ? value : 0);
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-IN").format(value);
}

/** 0 → "Lifetime", 365 → "1 year", 30 → "30 days" */
export function formatDuration(days: number): string {
  if (days === 0) return "Lifetime";
  if (days === 365) return "1 year";
  if (days === 180) return "6 months";
  if (days === 90) return "3 months";
  if (days === 30) return "30 days";
  if (days === 7) return "7 days";
  return `${days} days`;
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

/** Only allow http(s) or site-relative links. Blocks `javascript:` payloads. */
export function safeHref(value: string): string {
  const href = value.trim();
  if (!href) return "#";
  if (href.startsWith("#") || href.startsWith("/")) return href;
  try {
    const url = new URL(href);
    if (url.protocol === "http:" || url.protocol === "https:") return url.toString();
  } catch {
    /* fall through */
  }
  return "#";
}

export function absoluteUrl(pathname: string): string {
  const base = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, "");
  return `${base}${pathname.startsWith("/") ? pathname : `/${pathname}`}`;
}
