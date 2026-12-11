import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ConsoleShell } from "@/components/layout/console-shell";
import { MerchantStatusCard } from "@/components/merchant/merchant-status-card";
import { MERCHANT_SIDEBAR_ITEMS } from "@/lib/console-nav";
import { getMerchantSession } from "@/lib/auth/merchant-guard";
import {
  findMerchantByDiscordId,
  findMerchantById,
  isSessionVersionValid,
  merchantIdString,
  resolveMerchantStatus,
  syncMerchantPendingUpi,
  toMerchantView,
} from "@/lib/models/merchants";
import { getAuthSession, getSessionRole } from "@/lib/auth/guard";
import { discordAvatarUrl } from "@/lib/auth/token";
import { isAdminOrSuperRole } from "@/lib/auth/roles";
import type { Viewer } from "@/lib/auth/client";
import { BRAND } from "@/lib/brand";
import { getSiteSettings } from "@/lib/data";
import { findActiveBan } from "@/lib/models/bans";

/**
 * Dashboard layout.
 *
 * Resolves either a merchant cookie (`upg_merchant`) or linked Discord session
 * (`jh10c_session`). Non-approved merchants (`pending`, `rejected`, `suspended`)
 * are restricted strictly to the status card inside the sidebar shell.
 */

export const metadata: Metadata = {
  title: { default: "Dashboard", template: `%s · ${BRAND.name}` },
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const [merchantSession, discordSession, settings] = await Promise.all([
    getMerchantSession(),
    getAuthSession(),
    getSiteSettings(),
  ]);

  let merchant = null;
  if (merchantSession) {
    const candidate = await findMerchantById(merchantSession.merchantId);
    if (candidate && isSessionVersionValid(candidate, merchantSession.sv)) {
      merchant = candidate;
    }
  }
  if (!merchant && discordSession) {
    merchant = await findMerchantByDiscordId(discordSession.discordId);
  }

  if (!merchant && !discordSession) {
    redirect("/login?next=%2Fdashboard");
  }

  const activeBan =
    discordSession && !merchant
      ? await findActiveBan({ discordId: discordSession.discordId })
      : null;

  if (merchant) {
    merchant = await syncMerchantPendingUpi(merchant);
  }

  const merchantStatus = merchant ? resolveMerchantStatus(merchant) : null;
  const systemRole = discordSession ? await getSessionRole(discordSession) : "merchant";
  const isAdmin = isAdminOrSuperRole(systemRole);

  const viewer: Viewer = discordSession
    ? {
        discordId: discordSession.discordId,
        username: discordSession.username,
        avatar: discordSession.avatar,
        avatarUrl: discordAvatarUrl(discordSession.discordId, discordSession.avatar),
        role: isAdmin ? "admin" : "user",
        systemRole,
      }
    : {
        discordId: merchantIdString(merchant!),
        username: merchant!.branding?.name || merchant!.businessName || "Merchant",
        avatar: null,
        avatarUrl: "",
        role: "user",
        systemRole: "merchant",
      };

  const roleLabel = merchant
    ? merchantStatus === "approved"
      ? systemRole === "super_admin"
        ? "Super admin · Merchant"
        : systemRole === "admin"
          ? "Admin · Merchant"
          : "Merchant"
      : `Merchant · ${merchantStatus}`
    : systemRole === "super_admin"
      ? "Super admin"
      : systemRole === "admin"
        ? "Admin"
        : "Discord member";

  return (
    <ConsoleShell
      siteName={settings?.siteName ?? BRAND.name}
      groupLabel="Merchant"
      items={MERCHANT_SIDEBAR_ITEMS}
      viewer={viewer}
      roleLabel={roleLabel}
    >
      {activeBan ? (
        <MerchantStatusCard
          merchant={{
            status: "banned",
            businessName: "",
            email: "",
            googleEmail: "",
            upiId: "",
            requestedAt: activeBan.bannedAt,
            reviewedAt: activeBan.bannedAt,
            reviewNote: activeBan.reason,
          }}
          banReason={activeBan.reason}
          whatsappLink={settings?.whatsappLink ?? ""}
        />
      ) : merchant && merchantStatus !== "approved" ? (
        <MerchantStatusCard
          merchant={toMerchantView(merchant)}
          banReason={merchant.banReason ?? null}
          whatsappLink={settings?.whatsappLink ?? ""}
        />
      ) : (
        children
      )}
    </ConsoleShell>
  );
}
