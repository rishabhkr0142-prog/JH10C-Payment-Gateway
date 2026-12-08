import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ConsoleShell } from "@/components/layout/console-shell";
import { MERCHANT_SIDEBAR_ITEMS } from "@/lib/console-nav";
import { getMerchantSession } from "@/lib/auth/merchant-guard";
import { findMerchantById, merchantIdString } from "@/lib/models/merchants";
import { getAuthSession } from "@/lib/auth/guard";
import { discordAvatarUrl } from "@/lib/auth/token";
import type { Viewer } from "@/lib/auth/client";
import { getSiteSettings } from "@/lib/data";

/**
 * Dashboard layout.
 *
 * Serves both merchant-authenticated sessions (`upg_merchant`) and Discord
 * sessions (`jh10c_session`) behind one shared left-sidebar console chrome.
 */

export const metadata: Metadata = {
  title: { default: "Dashboard", template: "%s · UPI PAYGATE" },
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const [merchantSession, discordSession, settings] = await Promise.all([
    getMerchantSession(),
    getAuthSession(),
    getSiteSettings(),
  ]);

  const merchant = merchantSession ? await findMerchantById(merchantSession.merchantId) : null;

  if (!merchant && !discordSession) {
    redirect("/login?next=%2Fdashboard");
  }

  const viewer: Viewer = discordSession
    ? {
        discordId: discordSession.discordId,
        username: discordSession.username,
        avatar: discordSession.avatar,
        avatarUrl: discordAvatarUrl(discordSession.discordId, discordSession.avatar),
        role: discordSession.role,
      }
    : {
        discordId: merchantIdString(merchant!),
        username: merchant!.branding?.name || "Merchant",
        avatar: null,
        avatarUrl: "",
        role: "user",
      };

  const roleLabel = merchant
    ? discordSession?.role === "admin"
      ? "Owner · Merchant"
      : "Merchant"
    : discordSession?.role === "admin"
      ? "Owner · Admin"
      : "Discord member";

  return (
    <ConsoleShell
      siteName={settings?.siteName ?? "UPI PAYGATE"}
      groupLabel="Merchant"
      items={MERCHANT_SIDEBAR_ITEMS}
      viewer={viewer}
      roleLabel={roleLabel}
    >
      {children}
    </ConsoleShell>
  );
}
