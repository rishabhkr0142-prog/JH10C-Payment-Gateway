"use client";

import { usePathname } from "next/navigation";
import { SiteHeader, SiteHeaderSpacer, type Announcement } from "@/components/layout/site-header";

export function isConsolePath(pathname: string | null): boolean {
  if (!pathname) return false;
  return (
    pathname === "/dashboard" ||
    pathname.startsWith("/dashboard/") ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/")
  );
}

export function isChromelessPath(pathname: string | null): boolean {
  if (!pathname) return false;
  return isConsolePath(pathname) || pathname === "/pay" || pathname.startsWith("/pay/");
}

/**
 * Renders the public marketing header/footer on public routes, and steps out
 * cleanly on `/dashboard/*`, `/admin/*`, and payer `/pay/*` routes.
 */
export function SiteChrome({
  siteName,
  announcement,
  footer,
  children,
}: {
  siteName: string;
  announcement: Announcement | null;
  footer: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();

  if (isChromelessPath(pathname)) {
    return <>{children}</>;
  }

  return (
    <>
      <SiteHeader siteName={siteName} announcement={announcement} />
      <SiteHeaderSpacer announcement={announcement} />
      <main id="main" className="relative">
        {children}
      </main>
      {footer}
    </>
  );
}
