import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BRAND } from "@/lib/brand";
import { WhatsAppSupportLink } from "@/components/ui/whatsapp-support-link";
import { DEFAULT_SUPPORT_MESSAGE } from "@/lib/support";
import { hasOfficialWhatsAppSvg } from "@/lib/support-assets";
import { ORDER_EXPIRY_MINUTES, ORDER_EXPIRY_SECONDS } from "@/lib/orders/constants";

export const metadata: Metadata = {
  title: "API Docs",
  description: `API documentation for ${BRAND.name} Stage 1 & Stage 2 endpoints.`,
};

const CREATE_ORDER_CURL = `curl -X POST ${BRAND.productionUrl}/api/orders \\
  -H "Authorization: Bearer YOUR_MERCHANT_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "amountPaise": 30000,
    "externalOrderId": "order_1001",
    "description": "Pro Plan subscription",
    "items": [
      {
        "name": "Pro Plan",
        "category": "Subscription",
        "quantity": 1,
        "unitAmountPaise": 30000
      }
    ],
    "returnUrl": "https://your-store.com/thank-you",
    "customerNote": "Pro Plan"
  }'`;

const CREATE_ORDER_RESPONSE = `{
  "orderId": "67a9f10b4c12ab0012345678",
  "externalOrderId": "order_1001",
  "amountPaise": 49900,
  "status": "pending",
  "expiresAt": "2026-12-08T13:15:00.000Z",
  "checkoutUrl": "${BRAND.productionUrl}/pay/67a9f10b4c12ab0012345678"
}`;

const GET_ORDER_CURL = `curl ${BRAND.productionUrl}/api/orders/67a9f10b4c12ab0012345678 \\
  -H "Authorization: Bearer YOUR_MERCHANT_API_KEY"`;

const GET_ORDER_RESPONSE = `{
  "orderId": "67a9f10b4c12ab0012345678",
  "externalOrderId": "order_1001",
  "amountPaise": 49900,
  "status": "pending",
  "expiresAt": "2026-12-08T13:15:00.000Z",
  "paidAt": null
}`;

export default function DocsPage() {
  return (
    <div className="mx-auto w-full max-w-4xl space-y-10 px-5 py-14 sm:px-6 sm:py-20 lg:px-8">
      <div>
        <Badge tone="line">API Reference · Stage 2</Badge>
        <h1 className="mt-4 text-balance text-3xl font-semibold tracking-[-0.035em] sm:text-4xl">
          {BRAND.name} API Documentation
        </h1>
        <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-fg-muted">
          Authenticate server-to-server requests with{" "}
          <code className="font-mono text-fg">Authorization: Bearer YOUR_MERCHANT_API_KEY</code>.
          All monetary values use integer paise (<code className="font-mono text-fg">100</code> = ₹1.00).
        </p>
      </div>

      {/* Stage 2 Live Endpoints */}
      <section className="space-y-5" aria-labelledby="orders-api-heading">
        <h2 id="orders-api-heading" className="text-xl font-semibold tracking-[-0.02em] text-fg">
          Orders API (Stage 2)
        </h2>

        <div className="card space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-mono text-[13.5px] font-semibold text-fg">POST /api/orders</h3>
            <Badge tone="solid">Approved merchants</Badge>
          </div>
          <p className="text-[13px] leading-relaxed text-fg-muted">
            Creates a {ORDER_EXPIRY_MINUTES}-minute ({ORDER_EXPIRY_SECONDS}s) pending checkout
            order with a frozen snapshot of your active UPI ID. Re-sending the same{" "}
            <code className="font-mono text-fg">externalOrderId</code> with the same amount returns{" "}
            <code className="font-mono text-fg">200</code> idempotently; changing the amount returns{" "}
            <code className="font-mono text-fg">409</code>. Once expired, start a new order.
          </p>
          <ul className="space-y-1 text-[12.5px] text-fg-muted">
            <li>• <code className="font-mono text-fg">amountPaise</code>: integer <code className="font-mono">100</code> to <code className="font-mono">10000000</code> (required)</li>
            <li>• <code className="font-mono text-fg">externalOrderId</code>: 1–64 chars <code className="font-mono">[A-Za-z0-9_-]</code> (required)</li>
            <li>• <code className="font-mono text-fg">description</code>: optional plain text summary up to 140 chars</li>
            <li>• <code className="font-mono text-fg">items</code>: optional display-only array (max 20) of <code className="font-mono">{"{ name, category, quantity, unitAmountPaise }"}</code> whose total must not exceed <code className="font-mono">amountPaise</code></li>
            <li>• <code className="font-mono text-fg">returnUrl</code>: optional <code className="font-mono">https://</code> URL (<code className="font-mono">http://</code> allowed only on localhost)</li>
            <li>• <code className="font-mono text-fg">customerNote</code>: optional note up to 100 chars</li>
          </ul>
          <pre className="ds-input overflow-x-auto border border-line bg-ink-soft p-3.5 font-mono text-[11.5px] leading-relaxed text-fg">
            {CREATE_ORDER_CURL}
          </pre>
          <pre className="ds-input overflow-x-auto border border-line bg-ink-soft p-3.5 font-mono text-[11.5px] leading-relaxed text-fg-muted">
            {CREATE_ORDER_RESPONSE}
          </pre>
        </div>

        <div className="card space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-mono text-[13.5px] font-semibold text-fg">
              GET /api/orders/[orderId]
            </h3>
            <Badge tone="solid">Approved merchants</Badge>
          </div>
          <p className="text-[13px] leading-relaxed text-fg-muted">
            Fetches an order belonging to your merchant account (returns <code className="font-mono">404</code> for
            missing or other merchants&apos; orders). Automatically expires overdue pending orders
            after {ORDER_EXPIRY_MINUTES} minutes. Includes <code className="font-mono text-fg">utr</code> only
            when status is <code className="font-mono text-fg">paid</code>. Customers can re-enter
            their 12-digit UTR on checkout as many times as needed before expiry.
          </p>
          <pre className="ds-input overflow-x-auto border border-line bg-ink-soft p-3.5 font-mono text-[11.5px] leading-relaxed text-fg">
            {GET_ORDER_CURL}
          </pre>
          <pre className="ds-input overflow-x-auto border border-line bg-ink-soft p-3.5 font-mono text-[11.5px] leading-relaxed text-fg-muted">
            {GET_ORDER_RESPONSE}
          </pre>
        </div>
      </section>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="card p-5">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-accent-fg">
            Live now · Stages 1–2
          </p>
          <h2 className="mt-2 text-base font-semibold text-fg">Merchant console &amp; popup checkout</h2>
          <ul className="mt-3 space-y-2 text-[13px] leading-relaxed text-fg-muted">
            <li>• <code className="font-mono text-fg">POST /api/merchant/signup</code> — request merchant access (admin approved)</li>
            <li>• <code className="font-mono text-fg">POST /api/merchant/api-key</code> — rotate Bearer API key</li>
            <li>• <code className="font-mono text-fg">PATCH /api/merchant/settings</code> — configure webhook URL, store name &amp; allowed embed domains</li>
            <li>• Popup checkout via <code className="font-mono text-fg">{BRAND.productionUrl}/checkout.js</code> (<code className="font-mono text-fg">JH10CPay.open</code>) or hosted <code className="font-mono text-fg">/pay/[orderId]</code></li>
          </ul>
        </div>

        <div className="card p-5">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
            Coming next · Stages 3–4
          </p>
          <h2 className="mt-2 text-base font-semibold text-fg">Verification &amp; webhooks</h2>
          <ul className="mt-3 space-y-2 text-[13px] leading-relaxed text-fg-muted">
            <li>• Inbound FamPay receipt email parser with DKIM validation (Stage 3)</li>
            <li>• Automated UTR &amp; amount matching via <code className="font-mono text-fg">POST /api/orders/[orderId]/verify</code> (Stage 4)</li>
            <li>• Signed HMAC-SHA256 webhook delivery with retry backoff (Stage 4)</li>
          </ul>
        </div>
      </div>

      <div className="rounded-xl border border-line bg-ink-raised p-5">
        <p className="text-[13px] leading-relaxed text-fg-muted">
          <strong className="font-medium text-fg">Independent tool notice:</strong> {BRAND.name} is an
          independent tool and is not an official FamPay product.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Button href="/login" variant="primary" size="sm">
            Get started
          </Button>
          <WhatsAppSupportLink
            message={DEFAULT_SUPPORT_MESSAGE}
            variant="secondary"
            showOfficialIcon={hasOfficialWhatsAppSvg()}
          />
          <Button href="/" variant="secondary" size="sm">
            Back to home
          </Button>
        </div>
      </div>
    </div>
  );
}
