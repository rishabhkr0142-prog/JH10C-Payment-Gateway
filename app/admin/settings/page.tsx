import type { Metadata } from "next";
import Link from "next/link";
import { SettingsForm, type SettingsDraft } from "@/components/admin/settings-form";
import { AdminPageHeader } from "@/components/merchant/merchant-required";
import { getSiteSettings } from "@/lib/data";
import { defaultSettings } from "@/lib/defaults";

export const metadata: Metadata = { title: "Site settings" };
export const dynamic = "force-dynamic";

export default async function AdminSettingsPage() {
  const settings = await getSiteSettings();
  const source = settings ?? defaultSettings();

  const initial: SettingsDraft = {
    siteName: source.siteName,
    heroTitle: source.heroTitle,
    heroSubtitle: source.heroSubtitle,
    announcementBar: source.announcementBar,
    whatsappLink: source.whatsappLink,
    discordLink: source.discordLink,
    supportEmail: source.supportEmail,
    upiId: source.upiId,
    features: source.features,
    faqs: source.faqs,
  };

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <AdminPageHeader
          eyebrow="Configuration"
          title="Site settings"
          description={
            settings
              ? "Editing the live document in siteSettings. Every save revalidates the landing page."
              : "No settings document found — this form is pre-filled with honest defaults and will create one on first save."
          }
        />
        {!settings ? (
          <p className="text-[12px] text-fg-subtle">
            Tip: save this form or run <code className="font-mono text-fg-muted">npm run seed</code> to initialize{" "}
            <code className="font-mono text-fg-muted">siteSettings</code>.
          </p>
        ) : (
          <p className="text-[12px] text-fg-subtle">
            Last saved{" "}
            <span className="font-mono">
              {settings.updatedAt ? new Date(settings.updatedAt).toLocaleString("en-IN") : "never"}
            </span>
          </p>
        )}
      </div>

      <SettingsForm initial={initial} />

      <div className="rounded-xl border border-line bg-ink-raised p-4 pb-20">
        <h2 className="text-[13px] font-medium text-fg">Merchant reviews</h2>
        <p className="mt-1 text-[12px] leading-relaxed text-fg-subtle">
          Only verified merchants with at least one paid order can submit a review, and reviews only
          appear on the landing page after you approve them.
        </p>
        <Link
          href="/admin/reviews"
          className="mt-3 inline-flex text-[12px] text-fg-muted underline-offset-4 hover:text-fg hover:underline"
        >
          Moderate merchant reviews →
        </Link>
      </div>
    </div>
  );
}
