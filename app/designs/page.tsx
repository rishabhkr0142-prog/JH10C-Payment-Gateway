import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { DesignsGallery } from "@/components/design/designs-gallery";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = {
  title: "Design Studio · 5 Themes",
  description:
    `Explore the original Monochrome theme alongside 4 new color, typography, and layout designs for ${BRAND.name}.`,
};

export default function DesignsPage() {
  return (
    <section className="relative overflow-hidden py-12 sm:py-16 lg:py-20">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute inset-0 bg-grid mask-fade opacity-65" />
        <div className="ds-halo-primary absolute left-1/2 top-[-15%] h-[380px] w-[820px] max-w-[130vw] -translate-x-1/2 rounded-full" />
      </div>

      <div className="mx-auto w-full max-w-6xl px-5 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <Badge tone="line">Design Studio · 5 Systems</Badge>
          <h1 className="mt-4 text-balance text-3xl font-semibold tracking-[-0.035em] sm:text-4xl lg:text-5xl">
            Five distinct visual identities. One gateway.
          </h1>
          <p className="mt-3 text-pretty text-[15px] leading-relaxed text-fg-muted sm:text-base">
            Compare the baseline monochrome architecture with 4 new color, font, and layout systems —
            or switch any design live across the entire storefront, checkout, and dashboard.
          </p>
        </div>

        <div className="mt-10">
          <DesignsGallery />
        </div>
      </div>
    </section>
  );
}
