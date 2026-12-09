import type { Metadata } from "next";
import { Hero } from "@/components/sections/hero";
import { StatsStrip } from "@/components/sections/stats-strip";
import { HowItWorks } from "@/components/sections/how-it-works";
import { DisclaimerNote } from "@/components/sections/disclaimer-note";
import { FeaturesGrid } from "@/components/sections/features-grid";
import { TestimonialsSection } from "@/components/sections/testimonials";
import { FaqSection } from "@/components/sections/faq-section";
import { SupportSection } from "@/components/sections/support-section";
import { getApprovedReviews, getSiteSettings, getSiteStats } from "@/lib/data";
import { BRAND } from "@/lib/brand";
import { defaultSettings } from "@/lib/defaults";
import { absoluteUrl } from "@/lib/utils";
import { SITE_URL } from "@/lib/site";

/**
 * Landing page.
 *
 * Rendering strategy:
 *   - Static-rendered at build, then revalidated every 60s (ISR).
 *   - `revalidatePath("/")` is called by admin APIs after every save/moderation.
 *   - When `siteSettings` has not been created yet, degrades to honest defaults.
 */

export const revalidate = 60;

export async function generateMetadata(): Promise<Metadata> {
  const settings = (await getSiteSettings()) ?? defaultSettings();

  return {
    title: `${settings.siteName} — ${BRAND.tagline}`,
    description: settings.heroSubtitle.slice(0, 158),
    alternates: { canonical: "/" },
    openGraph: {
      title: settings.heroTitle,
      description: settings.heroSubtitle.slice(0, 200),
      url: absoluteUrl("/"),
      type: "website",
      images: [
        {
          url: BRAND.logoPath,
          width: BRAND.logoWidth,
          height: BRAND.logoHeight,
          alt: BRAND.logoAlt,
        },
      ],
    },
  };
}

export default async function HomePage() {
  const [settingsResult, stats, reviews] = await Promise.all([
    getSiteSettings(),
    getSiteStats(),
    getApprovedReviews(),
  ]);

  const settings = settingsResult ?? { ...defaultSettings(), updatedAt: undefined };
  const structuredData = buildStructuredData(settings);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />

      <Hero headline={settings.heroTitle} subtext={settings.heroSubtitle} />

      <StatsStrip stats={stats} />

      <HowItWorks />

      <DisclaimerNote />

      <FeaturesGrid features={settings.features} />

      <TestimonialsSection reviews={reviews} />

      <FaqSection faqs={settings.faqs} />

      <SupportSection
        whatsappLink={settings.whatsappLink}
        discordLink={settings.discordLink}
        supportEmail={settings.supportEmail}
      />
    </>
  );
}

/**
 * Schema.org markup: Organization + WebSite.
 */
function buildStructuredData(settings: {
  siteName: string;
  heroSubtitle: string;
  whatsappLink: string;
  supportEmail: string;
}) {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${SITE_URL}/#organization`,
        name: settings.siteName,
        url: SITE_URL,
        logo: absoluteUrl(BRAND.logoPath),
        email: settings.supportEmail || undefined,
        sameAs: settings.whatsappLink ? [settings.whatsappLink] : undefined,
      },
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        url: SITE_URL,
        name: settings.siteName,
        description: settings.heroSubtitle,
        publisher: { "@id": `${SITE_URL}/#organization` },
        inLanguage: "en-IN",
      },
    ],
  };
}
