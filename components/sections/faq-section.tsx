import { Section, SectionHeading } from "@/components/ui/section";
import { FaqAccordion } from "@/components/sections/faq-accordion";
import { WhatsAppSupportLink } from "@/components/ui/whatsapp-support-link";
import { BRAND } from "@/lib/brand";
import { DEFAULT_SUPPORT_MESSAGE } from "@/lib/support";
import { hasOfficialWhatsAppSvg } from "@/lib/support-assets";
import type { Faq } from "@/lib/types";

export function FaqSection({ faqs }: { faqs: Faq[] }) {
  if (faqs.length === 0) return null;
  const showOfficialWhatsAppIcon = hasOfficialWhatsAppSvg();

  return (
    <Section id="faq" className="scroll-mt-24 border-t border-line">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-16">
        <div className="space-y-5">
          <SectionHeading
            id="faq"
            eyebrow="FAQ"
            title={`Common questions about ${BRAND.name}.`}
            lead="Answers describing what works in the current build and what is still in active testing."
          />
          <div>
            <WhatsAppSupportLink
              message={DEFAULT_SUPPORT_MESSAGE}
              variant="secondary"
              showOfficialIcon={showOfficialWhatsAppIcon}
            />
          </div>
        </div>
        <div className="min-w-0">
          <FaqAccordion items={faqs} />
        </div>
      </div>
    </Section>
  );
}
