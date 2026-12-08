import { FeatureGlyph } from "@/components/ui/icons";
import { Reveal } from "@/components/ui/reveal";
import { Section, SectionHeading } from "@/components/ui/section";
import { defaultSettings } from "@/lib/defaults";
import type { Feature } from "@/lib/types";

export const DEFAULT_FEATURES: Feature[] = defaultSettings().features;

export function FeaturesGrid({ features }: { features: Feature[] }) {
  const items = features.length > 0 ? features : DEFAULT_FEATURES;
  if (items.length === 0) return null;

  return (
    <Section id="features" className="scroll-mt-24 border-t border-line">
      <SectionHeading
        id="features"
        eyebrow="Capabilities"
        title="Built around what is real today."
        lead="Every feature listed here corresponds directly to code running in this repository — no inflated claims."
      />

      <ul className="mt-10 grid gap-4 sm:mt-12 sm:grid-cols-2 lg:grid-cols-2">
        {items.map((feature, index) => (
          <Reveal as="li" key={`${feature.title}-${index}`} delay={index * 50} className="h-full">
            <div className="card card-interactive group h-full p-5 sm:p-6">
              <span className="ds-btn inline-grid h-9 w-9 place-items-center border border-line bg-accent-soft text-accent-fg transition-colors duration-300 group-hover:border-line-strong group-hover:bg-accent group-hover:text-on-accent">
                <FeatureGlyph icon={feature.icon} className="h-[18px] w-[18px]" />
              </span>
              <h3 className="mt-4 text-[15.5px] font-semibold tracking-[-0.015em] text-fg">
                {feature.title}
              </h3>
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-fg-muted">
                {feature.description}
              </p>
            </div>
          </Reveal>
        ))}
      </ul>
    </Section>
  );
}
