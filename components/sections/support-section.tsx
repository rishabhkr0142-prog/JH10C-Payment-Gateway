import { Button } from "@/components/ui/button";
import { Reveal } from "@/components/ui/reveal";
import { DiscordIcon } from "@/components/ui/icons";
import { WhatsAppSupportLink } from "@/components/ui/whatsapp-support-link";
import { DEFAULT_SUPPORT_MESSAGE } from "@/lib/support";
import { hasOfficialWhatsAppSvg } from "@/lib/support-assets";
import { safeHref } from "@/lib/utils";

/**
 * Contact & support banner.
 * Always renders the centralized WhatsApp support link alongside any configured Discord/email channels.
 */
export function SupportSection({
  discordLink,
  supportEmail,
}: {
  whatsappLink?: string;
  discordLink: string;
  supportEmail?: string;
}) {
  const hasDiscord = Boolean(discordLink.trim());
  const hasEmail = Boolean(supportEmail?.trim());
  const showOfficialWhatsAppIcon = hasOfficialWhatsAppSvg();

  return (
    <section
      id="support"
      aria-labelledby="support-heading"
      className="relative scroll-mt-24 overflow-hidden border-t border-line py-16 sm:py-24 lg:py-28"
    >
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute inset-0 bg-dots mask-fade-center opacity-45" />
        <div className="ds-halo-primary absolute left-1/2 top-1/2 h-[380px] w-[760px] max-w-[130vw] -translate-x-1/2 -translate-y-1/2 rounded-full" />
      </div>

      <div className="mx-auto w-full max-w-6xl px-5 sm:px-6 lg:px-8">
        <Reveal>
          <div className="card relative overflow-hidden px-6 py-10 text-center sm:px-10 sm:py-14">
            <p className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-fg-subtle">
              Contact
            </p>
            <h2
              id="support-heading"
              className="mx-auto mt-4 max-w-2xl text-balance text-[1.75rem] font-semibold leading-[1.1] tracking-[-0.04em] sm:text-4xl"
            >
              Need help setting up your gateway?
            </h2>
            <p className="mx-auto mt-3.5 max-w-lg text-pretty text-[14.5px] leading-relaxed text-fg-muted">
              Reach out using one of the configured channels below if you have questions about test
              mode, webhooks, or FamPay email forwarding.
            </p>

            <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
              <WhatsAppSupportLink
                message={DEFAULT_SUPPORT_MESSAGE}
                variant="primary"
                showOfficialIcon={showOfficialWhatsAppIcon}
                className="min-h-12 w-full sm:w-auto"
              />
              {hasDiscord ? (
                <Button
                  href={safeHref(discordLink)}
                  variant="secondary"
                  size="lg"
                  className="w-full sm:w-auto"
                >
                  <DiscordIcon className="h-4 w-4" />
                  Join Discord
                </Button>
              ) : null}
              {hasEmail ? (
                <Button
                  href={`mailto:${supportEmail}`}
                  variant="secondary"
                  size="lg"
                  className="w-full sm:w-auto"
                >
                  {supportEmail}
                </Button>
              ) : null}
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
