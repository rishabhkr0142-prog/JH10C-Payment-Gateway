import { Button } from "@/components/ui/button";
import { Badge, LiveDot } from "@/components/ui/badge";
import { Reveal } from "@/components/ui/reveal";
import { ArrowRightIcon, CheckIcon } from "@/components/ui/icons";
import { BRAND } from "@/lib/brand";

/**
 * Hero.
 *
 * Pure server component. CSS (`html[data-design="..."]`) adapts both the color
 * atmosphere and layout geometry (centered spotlight vs. asymmetric split).
 */
export function Hero({
  headline,
  subtext,
}: {
  headline: string;
  subtext: string;
}) {
  return (
    <section className="relative overflow-hidden pb-20 pt-14 sm:pb-28 sm:pt-20 lg:pb-32 lg:pt-24">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute inset-0 bg-grid mask-fade opacity-75" />
        <div className="ds-halo-primary absolute left-1/2 top-[-18%] h-[460px] w-[940px] max-w-[140vw] -translate-x-1/2 rounded-full blur-[2px]" />
        <div className="ds-halo-secondary absolute right-[-10%] top-[10%] h-[360px] w-[520px] max-w-[90vw] rounded-full blur-[2px]" />
        <div className="ds-hero-rule absolute left-1/2 top-[42%] h-px w-[min(1100px,92vw)] -translate-x-1/2 bg-gradient-to-r from-transparent via-line-strong to-transparent" />
      </div>

      <div className="mx-auto w-full max-w-6xl px-5 sm:px-6 lg:px-8">
        <div className="ds-hero-grid">
          <div className="ds-hero-content flex flex-col items-center">
            <Reveal>
              <Badge tone="line" className="gap-2">
                <LiveDot />
                {BRAND.name} · Merchant Test Mode Live
              </Badge>
            </Reveal>

            <Reveal delay={80}>
              <h1 className="mt-6 max-w-4xl text-balance text-[2.15rem] font-semibold leading-[1.04] tracking-[-0.04em] sm:text-[3.25rem] lg:text-[4.15rem]">
                {headline}
              </h1>
            </Reveal>

            <Reveal delay={160}>
              <p className="mt-5 max-w-xl text-pretty text-[15px] leading-relaxed text-fg-muted sm:mt-6 sm:text-[17px]">
                {subtext}
              </p>
            </Reveal>

            <Reveal delay={240}>
              <div className="ds-hero-actions mt-9 flex w-full flex-col items-stretch gap-3 sm:w-auto sm:flex-row sm:items-center">
                <Button href="/signup" size="lg" variant="glow" className="w-full sm:w-auto">
                  Create merchant account
                  <ArrowRightIcon className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5" />
                </Button>
                <Button href="/docs" size="lg" variant="secondary" className="w-full sm:w-auto">
                  Read API docs
                </Button>
              </div>
            </Reveal>

            <Reveal delay={320}>
              <ul className="ds-hero-checks mt-10 flex flex-wrap items-center gap-x-5 gap-y-2.5 text-[12.5px] text-fg-subtle sm:gap-x-6">
                {["FamPay email verification (testing)", "Signed webhooks", "Test mode"].map((item) => (
                  <li key={item} className="flex items-center gap-1.5">
                    <CheckIcon className="h-3.5 w-3.5 text-accent-fg" aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </Reveal>
          </div>

          {/* Shown in split-layout designs (Emerald Ledger & Cobalt Swiss) */}
          <div className="ds-hero-preview" aria-hidden="true">
            <div className="card p-6 text-left">
              <div className="flex items-center justify-between border-b border-line pb-4">
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
                    Merchant Sandbox
                  </p>
                  <p className="mt-1 text-[15px] font-semibold text-fg">
                    Gateway Integration Status
                  </p>
                </div>
                <span className="ds-pill inline-flex items-center gap-1.5 bg-accent-soft px-2.5 py-1 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-accent-fg">
                  <span className="h-1.5 w-1.5 rounded-full bg-accent-fg" />
                  Test Mode
                </span>
              </div>

              <div className="mt-5 space-y-3">
                <div className="flex items-center justify-between rounded-lg border border-line bg-surface px-3.5 py-2.5">
                  <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-fg-subtle">
                    API Key Auth
                  </span>
                  <span className="font-mono text-[12px] text-fg">
                    upg_test_••••
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-line bg-surface px-3.5 py-2.5">
                  <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-fg-subtle">
                    Webhook Signing
                  </span>
                  <span className="font-mono text-[12px] text-fg-muted">
                    HMAC-SHA256
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-line bg-surface px-3.5 py-2.5">
                  <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-fg-subtle">
                    FamPay Parser
                  </span>
                  <span className="text-[12.5px] font-medium text-accent-fg">
                    In testing
                  </span>
                </div>
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-line pt-4 font-mono text-[10.5px] uppercase tracking-[0.14em] text-fg-subtle">
                <span>Independent Tool</span>
                <span>Not Official FamPay</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
