import Link from "next/link";
import { WhatsAppSupportLink } from "@/components/ui/whatsapp-support-link";
import { DEFAULT_SUPPORT_MESSAGE } from "@/lib/support";
import { hasOfficialWhatsAppSvg } from "@/lib/support-assets";

/**
 * Shared shell for /terms, /privacy and /refunds.
 * Static content, no client JS — cheap to render and easy to read.
 */
export function LegalPage({
  title,
  updated,
  intro,
  sections,
}: {
  title: string;
  updated: string;
  intro: string;
  sections: Array<{ heading: string; body: string }>;
}) {
  return (
    <article className="mx-auto w-full max-w-3xl px-5 py-14 sm:px-6 sm:py-20">
      <p className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-fg-subtle">Legal</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-[-0.04em] sm:text-4xl">{title}</h1>
      <p className="mt-2 font-mono text-[11px] text-fg-subtle">Last updated · {updated}</p>
      <p className="mt-5 text-[14.5px] leading-relaxed text-fg-muted">{intro}</p>

      <div className="mt-10 space-y-8">
        {sections.map((section, index) => (
          <section key={section.heading}>
            <h2 className="flex items-baseline gap-2.5 text-[16px] font-semibold tracking-[-0.02em] text-fg">
              <span aria-hidden="true" className="font-mono text-[11px] text-fg-subtle">
                {String(index + 1).padStart(2, "0")}
              </span>
              {section.heading}
            </h2>
            <p className="mt-2 pl-7 text-[13.5px] leading-relaxed text-fg-muted">{section.body}</p>
          </section>
        ))}
      </div>

      <div className="mt-12 space-y-3 border-t border-line pt-6">
        <div className="flex flex-wrap items-center gap-3">
          <WhatsAppSupportLink
            message={DEFAULT_SUPPORT_MESSAGE}
            variant="secondary"
            showOfficialIcon={hasOfficialWhatsAppSvg()}
          />
          <p className="text-[12.5px] text-fg-subtle">
            <Link href="/#support" className="text-fg-muted underline-offset-4 hover:text-fg hover:underline">
              All contact channels
            </Link>{" "}
            or{" "}
            <Link href="/" className="text-fg-muted underline-offset-4 hover:text-fg hover:underline">
              return to the store
            </Link>
            .
          </p>
        </div>
      </div>
    </article>
  );
}
