import Link from "next/link";
import { Logo } from "@/components/ui/logo";
import { DiscordIcon, WhatsAppIcon } from "@/components/ui/icons";
import { ACCOUNT_LINKS, LEGAL_LINKS, NAV_LINKS } from "@/lib/nav";
import { safeHref } from "@/lib/utils";

/**
 * Marketing footer. Server component — no interactivity needed.
 * Link groups come from `lib/nav.ts` so the header and footer never drift.
 */

export function SiteFooter({
  siteName,
  supportEmail,
  whatsappLink,
  discordLink,
}: {
  siteName: string;
  supportEmail: string;
  whatsappLink: string;
  discordLink: string;
}) {
  const year = new Date().getFullYear();

  return (
    <footer className="relative border-t border-line bg-ink" aria-labelledby="footer-heading">
      <h2 id="footer-heading" className="sr-only">
        Site footer
      </h2>

      <div className="mx-auto w-full max-w-6xl px-5 py-14 sm:px-6 sm:py-16 lg:px-8">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr_1fr]">
          <div className="flex flex-col gap-4">
            <Logo siteName={siteName} />
            <p className="max-w-xs text-[13.5px] leading-relaxed text-fg-subtle">
              Accept UPI payments on your website. Payments are confirmed automatically from your payment receipt emails.
            </p>
            <div className="flex items-center gap-2">
              {whatsappLink ? (
                <a
                  href={safeHref(whatsappLink)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Chat on WhatsApp"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line text-fg-subtle transition-colors hover:border-line-strong hover:text-fg"
                >
                  <WhatsAppIcon className="h-4 w-4" />
                </a>
              ) : null}
              {discordLink ? (
                <a
                  href={safeHref(discordLink)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Join the Discord server"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line text-fg-subtle transition-colors hover:border-line-strong hover:text-fg"
                >
                  <DiscordIcon className="h-4 w-4" />
                </a>
              ) : null}
              {supportEmail ? (
                <a
                  href={`mailto:${supportEmail}`}
                  className="inline-flex h-9 items-center rounded-lg border border-line px-3 font-mono text-[11px] text-fg-subtle transition-colors hover:border-line-strong hover:text-fg"
                >
                  {supportEmail}
                </a>
              ) : null}
            </div>
          </div>

          <FooterColumn
            title="Product"
            links={NAV_LINKS.filter((l) => l.href !== "/designs").map((l) => ({ ...l }))}
          />
          <FooterColumn title="Account" links={ACCOUNT_LINKS.map((l) => ({ ...l }))} />
          <FooterColumn title="Legal" links={LEGAL_LINKS.map((l) => ({ ...l }))} />
        </div>

        <div className="mt-12 flex flex-col gap-3 border-t border-line pt-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[12.5px] text-fg-subtle">
            © <span suppressHydrationWarning>{year}</span> {siteName}. All rights reserved.
          </p>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-fg-subtle">
            {siteName}
          </p>
        </div>
      </div>
    </footer>
  );
}

function FooterColumn({
  title,
  links,
}: {
  title: string;
  links: Array<{ label: string; href: string }>;
}) {
  return (
    <nav aria-label={title}>
      <h3 className="font-mono text-[10.5px] uppercase tracking-[0.18em] text-fg-subtle">{title}</h3>
      <ul className="mt-3.5 space-y-2.5">
        {links.map((link) => (
          <li key={`${title}-${link.href}`}>
            <Link
              href={link.href}
              className="text-[13.5px] text-fg-muted transition-colors duration-200 hover:text-fg"
            >
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
