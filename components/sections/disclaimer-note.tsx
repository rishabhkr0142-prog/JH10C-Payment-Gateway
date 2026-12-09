import Link from "next/link";
import { Section } from "@/components/ui/section";
import { BRAND } from "@/lib/brand";

/**
 * Honest disclosure band.
 */
export function DisclaimerNote() {
  return (
    <Section className="border-t border-line py-10 sm:py-12 lg:py-14">
      <div className="rounded-2xl border border-line bg-ink-raised p-5 sm:p-6">
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-fg-subtle">
          Important disclosure
        </p>

        <div className="mt-3 grid gap-4 text-[12.5px] leading-relaxed text-fg-muted sm:grid-cols-2">
          <p>
            <span className="font-medium text-fg">Independent tool.</span> {BRAND.name} is an
            independent tool and is not an official FamPay product. It is not affiliated with or
            endorsed by FamPay or any bank.
          </p>
          <p>
            <span className="font-medium text-fg">Best-effort email matching.</span> Verification is
            designed around forwarded FamPay receipt emails and DKIM signature checks. Email
            forwarding can be delayed or filtered compared to direct bank webhooks.
          </p>
          <p>
            <span className="font-medium text-fg">Test mode first.</span> New merchant accounts
            start in test mode. Keep your own payment records and reconcile directly against your
            bank or FamPay statement.
          </p>
          <p>
            <span className="font-medium text-fg">Still in testing.</span> The FamPay email parser
            and automated order settlement endpoints are under active development. Treat automated
            verification as experimental until validated in production.
          </p>
        </div>

        <p className="mt-4 text-[12px] text-fg-subtle">
          Questions about how data is handled?{" "}
          <Link
            href="/privacy"
            className="text-fg-muted underline-offset-4 transition-colors hover:text-fg hover:underline"
          >
            Read the privacy policy
          </Link>{" "}
          or see the{" "}
          <Link
            href="/terms"
            className="text-fg-muted underline-offset-4 transition-colors hover:text-fg hover:underline"
          >
            terms
          </Link>
          .
        </p>
      </div>
    </Section>
  );
}
