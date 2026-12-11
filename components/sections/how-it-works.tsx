import { Reveal } from "@/components/ui/reveal";
import { Section, SectionHeading } from "@/components/ui/section";

/**
 * Three-step gateway overview. Honest copy describing the actual merchant flow
 * and current build status.
 */
const STEPS = [
  {
    title: "Sign in & request access",
    description:
      "Sign in with Discord or Google to submit your merchant request for your API key, webhook signing secret, and forwarding address.",
    detail: "Live now · starts in test mode",
  },
  {
    title: "Forward FamPay receipts",
    description:
      "Configure email forwarding to your dedicated inbox. Incoming receipt emails are checked with DKIM validation.",
    detail: "Email parser in active testing",
  },
  {
    title: "Verify & trigger webhooks",
    description:
      "Matched payments settle orders and notify your HTTPS webhook URL signed with your merchant secret.",
    detail: "Order API & retries in Stage 2–4",
  },
] as const;

export function HowItWorks() {
  return (
    <Section id="how-it-works" className="scroll-mt-24 border-t border-line">
      <SectionHeading
        id="how-it-works"
        eyebrow="Architecture"
        title="Three stages. Built in the open."
        lead="Every merchant starts in test mode so you can inspect credentials and webhook configuration before automated receipt matching goes live."
      />

      <ol className="mt-10 grid gap-4 sm:mt-12 md:grid-cols-3">
        {STEPS.map((step, index) => (
          <Reveal as="li" key={step.title} delay={index * 80} className="h-full">
            <div className="card card-interactive flex h-full flex-col p-5 sm:p-6">
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className="ds-btn grid h-8 w-8 shrink-0 place-items-center border border-line-strong bg-accent-soft font-mono text-[12px] font-semibold text-accent-fg"
                >
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="h-px flex-1 bg-gradient-to-r from-line-strong to-transparent" />
              </div>

              <h3 className="mt-5 text-[16px] font-semibold tracking-[-0.02em] text-fg">
                {step.title}
              </h3>
              <p className="mt-2 text-[13.5px] leading-relaxed text-fg-muted">{step.description}</p>

              <p className="mt-auto pt-5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-fg-subtle">
                {step.detail}
              </p>
            </div>
          </Reveal>
        ))}
      </ol>
    </Section>
  );
}
