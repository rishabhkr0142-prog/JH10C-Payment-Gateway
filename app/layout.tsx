import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import {
  DM_Sans,
  IBM_Plex_Mono,
  JetBrains_Mono,
  Manrope,
  Outfit,
  Playfair_Display,
  Plus_Jakarta_Sans,
  Public_Sans,
  Space_Grotesk,
} from "next/font/google";
import "./globals.css";
import { SiteChrome } from "@/components/layout/site-chrome";
import { SiteFooter } from "@/components/layout/site-footer";
import { SkipLink } from "@/components/ui/skip-link";
import { DesignSwitcher } from "@/components/design/design-switcher";
import { getSiteSettings } from "@/lib/data";
import { BRAND } from "@/lib/brand";
import { hasOfficialWhatsAppSvg } from "@/lib/support-assets";
import { absoluteUrl } from "@/lib/utils";
import { DEFAULT_DESIGN_ID, DESIGN_COOKIE_KEY, DESIGN_STORAGE_KEY } from "@/lib/designs";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-jakarta",
  display: "swap",
});
const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space",
  display: "swap",
});
const publicSans = Public_Sans({
  subsets: ["latin"],
  variable: "--font-public",
  display: "swap",
});
const outfit = Outfit({
  subsets: ["latin"],
  variable: "--font-outfit",
  display: "swap",
});
const dmSans = DM_Sans({
  subsets: ["latin"],
  variable: "--font-dm",
  display: "swap",
});
const playfairDisplay = Playfair_Display({
  subsets: ["latin"],
  variable: "--font-playfair",
  display: "swap",
});
const manrope = Manrope({
  subsets: ["latin"],
  variable: "--font-manrope",
  display: "swap",
});
const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
  display: "swap",
});
const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-ibm-mono",
  display: "swap",
});

/**
 * Root layout.
 *
 * Page-level chrome (navbar, footer) lives here so `/`, `/login`, `/dashboard`
 * and the admin area all share it. The admin area opts out of the marketing
 * footer via its own nested layout.
 */

export const revalidate = 60;

const siteName = BRAND.name;

export const metadata: Metadata = {
  metadataBase: new URL(absoluteUrl("/")),
  title: {
    default: `${siteName} — ${BRAND.tagline}`,
    template: `%s · ${siteName}`,
  },
  description: BRAND.description,
  applicationName: siteName,
  keywords: [
    BRAND.name,
    BRAND.shortName,
    BRAND.domain,
    "UPI payment gateway",
    "FamPay receipt verification",
    "merchant webhooks",
    "test mode",
  ],
  authors: [{ name: siteName }],
  creator: siteName,
  icons: {
    icon: [{ url: BRAND.iconPath, type: "image/png" }],
    shortcut: BRAND.iconPath,
    apple: BRAND.iconPath,
  },
  openGraph: {
    type: "website",
    locale: "en_IN",
    url: absoluteUrl("/"),
    siteName,
    title: `${siteName} — UPI payment gateway`,
    description: BRAND.description,
    images: [
      {
        url: BRAND.logoPath,
        width: BRAND.logoWidth,
        height: BRAND.logoHeight,
        alt: BRAND.logoAlt,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: `${siteName} — UPI payment gateway`,
    description: BRAND.description,
    images: [BRAND.logoPath],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  alternates: { canonical: "/" },
  category: "technology",
};

export const viewport: Viewport = {
  themeColor: "#000000",
  colorScheme: "dark light",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

const DESIGN_BOOTSTRAP = `
(function(){
  try {
    var d = document.documentElement;
    d.classList.add('js');
    var valid = {'noir-mono':'dark','emerald-ledger':'light','cobalt-swiss':'light','violet-aurora':'dark','amber-obsidian':'dark'};
    var q = new URLSearchParams(window.location.search).get('design');
    var s = null;
    try { s = localStorage.getItem(${JSON.stringify(DESIGN_STORAGE_KEY)}); } catch(e) {}
    var c = null;
    try {
      var ck = ${JSON.stringify(DESIGN_COOKIE_KEY + "=")};
      var parts = document.cookie ? document.cookie.split(';') : [];
      for (var i = 0; i < parts.length; i++) {
        var part = parts[i].trim();
        if (part.indexOf(ck) === 0) {
          c = decodeURIComponent(part.slice(ck.length));
          break;
        }
      }
    } catch(e) {}
    var chosen = (q && valid[q]) ? q : ((s && valid[s]) ? s : ((c && valid[c]) ? c : ${JSON.stringify(DEFAULT_DESIGN_ID)}));
    d.dataset.design = chosen;
    d.style.colorScheme = valid[chosen] || 'dark';
    if (q && valid[q]) {
      try { localStorage.setItem(${JSON.stringify(DESIGN_STORAGE_KEY)}, q); } catch(e) {}
    }
    if ((q && valid[q]) || (s && valid[s] && s !== c)) {
      try {
        var sec = window.location.protocol === 'https:' ? '; Secure' : '';
        document.cookie = ${JSON.stringify(DESIGN_COOKIE_KEY)} + '=' + encodeURIComponent(chosen) + '; path=/; max-age=31536000; SameSite=Lax' + sec;
      } catch(e) {}
    } else if (!s && c && valid[c]) {
      try { localStorage.setItem(${JSON.stringify(DESIGN_STORAGE_KEY)}, c); } catch(e) {}
    }
  } catch(e) {}
})();
`;

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const settings = await getSiteSettings();

  const fontVars = [
    GeistSans.variable,
    GeistMono.variable,
    plusJakarta.variable,
    spaceGrotesk.variable,
    publicSans.variable,
    outfit.variable,
    dmSans.variable,
    playfairDisplay.variable,
    manrope.variable,
    jetbrainsMono.variable,
    ibmPlexMono.variable,
  ].join(" ");

  return (
    <html
      lang="en"
      data-design={DEFAULT_DESIGN_ID}
      className={fontVars}
      suppressHydrationWarning
    >
      <head>
        {/* Flag JS and apply saved/?design= theme before first paint to prevent FOUC. */}
        <script dangerouslySetInnerHTML={{ __html: DESIGN_BOOTSTRAP }} />
      </head>
      <body className="min-h-dvh bg-ink text-fg antialiased">
        <SkipLink />
        <SiteChrome
          siteName={settings?.siteName ?? BRAND.name}
          announcement={settings?.announcementBar ?? null}
          footer={
            <SiteFooter
              siteName={settings?.siteName ?? BRAND.name}
              supportEmail={settings?.supportEmail ?? ""}
              whatsappLink={settings?.whatsappLink ?? ""}
              discordLink={settings?.discordLink ?? ""}
              showOfficialWhatsAppIcon={hasOfficialWhatsAppSvg()}
            />
          }
        >
          {children}
        </SiteChrome>
        <DesignSwitcher />
      </body>
    </html>
  );
}
