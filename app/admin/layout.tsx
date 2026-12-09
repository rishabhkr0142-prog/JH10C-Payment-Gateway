import type { Metadata } from "next";
import { ConsoleShell } from "@/components/layout/console-shell";
import { ADMIN_SIDEBAR_ITEMS } from "@/lib/console-nav";
import { requireAdminSession } from "@/lib/auth/guard";
import { discordAvatarUrl } from "@/lib/auth/token";
import type { Viewer } from "@/lib/auth/client";
import { countPendingMerchants } from "@/lib/models/merchants";
import { BRAND } from "@/lib/brand";
import { getSiteSettings } from "@/lib/data";

/**
 * Admin shell.
 *
 * The server-side guard (`requireAdminSession`) runs here so the admin sidebar
 * and every nested `/admin/*` route are rendered ONLY for `role === "admin"`.
 */

export const metadata: Metadata = {
  title: { default: "Admin", template: `%s · ${BRAND.name} Admin` },
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const [session, settings, pendingMerchants] = await Promise.all([
    requireAdminSession("/admin"),
    getSiteSettings(),
    countPendingMerchants().catch(() => 0),
  ]);

  const items = ADMIN_SIDEBAR_ITEMS.filter(
    (item) => item.href !== "/admin/admins" || session.systemRole === "super_admin",
  ).map((item) =>
    item.href === "/admin/merchants" && pendingMerchants > 0
      ? { ...item, badge: `${pendingMerchants} pending` }
      : item,
  );

  const viewer: Viewer = {
    discordId: session.discordId,
    username: session.username,
    avatar: session.avatar,
    avatarUrl: discordAvatarUrl(session.discordId, session.avatar),
    role: "admin",
    systemRole: session.systemRole,
  };

  return (
    <ConsoleShell
      siteName={settings?.siteName ?? BRAND.name}
      groupLabel="Admin"
      items={items}
      viewer={viewer}
      roleLabel={session.systemRole === "super_admin" ? "Super admin" : "Admin"}
    >
      {children}
    </ConsoleShell>
  );
}
