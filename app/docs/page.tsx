import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "API Docs",
  description: "Current build status and planned API surface for UPI PAYGATE.",
};

export default function DocsPage() {
  return (
    <div className="mx-auto w-full max-w-4xl px-5 py-14 sm:px-6 sm:py-20 lg:px-8">
      <Badge tone="line">API Reference · Stage 1</Badge>
      <h1 className="mt-4 text-balance text-3xl font-semibold tracking-[-0.035em] sm:text-4xl">
        UPI PAYGATE API Documentation
      </h1>
      <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-fg-muted">
        Full merchant API reference is coming soon alongside Stage 2 order creation. Below is
        what is live in the current build and what is still under development.
      </p>

      <div className="mt-10 grid gap-4 sm:grid-cols-2">
        <div className="card p-5">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-accent-fg">
            Live now · Stage 1
          </p>
          <h2 className="mt-2 text-base font-semibold text-fg">Merchant onboarding &amp; keys</h2>
          <ul className="mt-3 space-y-2 text-[13px] leading-relaxed text-fg-muted">
            <li>• <code className="font-mono text-fg">POST /api/merchant/signup</code> — creates merchant, returns one-time API key &amp; webhook secret</li>
            <li>• <code className="font-mono text-fg">POST /api/merchant/api-key</code> — rotates your Bearer API key</li>
            <li>• <code className="font-mono text-fg">PATCH /api/merchant/settings</code> — saves HTTPS webhook URL</li>
            <li>• <code className="font-mono text-fg">GET /api/auth/discord</code> — Discord OAuth2 sign-in (<code className="font-mono">identify</code> scope)</li>
          </ul>
        </div>

        <div className="card p-5">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
            Coming soon · Stages 2–4
          </p>
          <h2 className="mt-2 text-base font-semibold text-fg">Orders &amp; FamPay verification</h2>
          <ul className="mt-3 space-y-2 text-[13px] leading-relaxed text-fg-muted">
            <li>• <code className="font-mono text-fg">POST /api/orders</code> — create UPI checkout order with unique amount lock</li>
            <li>• <code className="font-mono text-fg">GET /api/orders/[orderId]/verify</code> — check settlement status</li>
            <li>• Inbound FamPay receipt email parser with DKIM validation (currently in testing)</li>
            <li>• Signed webhook delivery retries</li>
          </ul>
        </div>
      </div>

      <div className="mt-8 rounded-xl border border-line bg-ink-raised p-5">
        <p className="text-[13px] leading-relaxed text-fg-muted">
          <strong className="font-medium text-fg">Independent tool notice:</strong> UPI PAYGATE is an
          independent tool and is not an official FamPay product. Every new merchant account starts
          in test mode.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Button href="/signup" variant="primary" size="sm">
            Create merchant account
          </Button>
          <Button href="/" variant="secondary" size="sm">
            Back to home
          </Button>
        </div>
      </div>
    </div>
  );
}
