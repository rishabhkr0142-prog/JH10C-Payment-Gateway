import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { LiquidCopy } from "@/components/ui/liquid-copy";
import { WhatsAppSupportLink } from "@/components/ui/whatsapp-support-link";
import { buildPageSupportMessage } from "@/lib/support";
import { hasOfficialWhatsAppSvg } from "@/lib/support-assets";
import {
  DashboardPageHeader,
  MerchantAccountRequired,
} from "@/components/merchant/merchant-required";
import { SetupCodeTabs } from "@/components/merchant/setup-guide-snippets";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { loadDashboardContext } from "@/lib/dashboard/merchant-context";
import { BRAND } from "@/lib/brand";
import { ORDER_EXPIRY_MINUTES } from "@/lib/orders/constants";
import {
  forwardingAddress,
  isTotpEnabled,
  merchantIdString,
  resolveMerchantStatus,
} from "@/lib/models/merchants";
import { merchantTotals } from "@/lib/models/orders";
import {
  buildAiIntegrationPrompt,
  buildIntegrationSnippets,
  computeSetupProgress,
  resolvePublicBaseUrl,
} from "@/lib/setup/guide-content";

export const metadata: Metadata = {
  title: "Setup guide",
};

function StatusPill({ done, label }: { done: boolean; label?: string }) {
  return (
    <Badge tone={done ? "solid" : "line"}>
      {done ? `✓ ${label ?? "Done"}` : `○ ${label ?? "Pending"}`}
    </Badge>
  );
}

export default async function DashboardSetupPage() {
  const { merchant } = await loadDashboardContext("/dashboard/setup");

  if (!merchant || resolveMerchantStatus(merchant) !== "approved") {
    return (
      <div className="space-y-6">
        <DashboardPageHeader
          eyebrow="Onboarding A to Z"
          title="Setup guide"
          description={`Follow these step-by-step instructions to take your ${BRAND.name} merchant account from initial setup to live payments.`}
          stage="Guide"
        />
        <MerchantAccountRequired feature="setup guide" />
      </div>
    );
  }

  const merchantId = merchantIdString(merchant);
  const [totals, reqHeaders] = await Promise.all([merchantTotals(merchantId), headers()]);

  const baseUrl = resolvePublicBaseUrl({
    envSiteUrl:
      process.env.NEXT_PUBLIC_SITE_URL ??
      (process.env.NODE_ENV === "production" ? BRAND.productionUrl : undefined),
    forwardedProto: reqHeaders.get("x-forwarded-proto"),
    host: reqHeaders.get("x-forwarded-host") ?? reqHeaders.get("host"),
  });

  const progress = computeSetupProgress({
    upiId: merchant.upiId,
    hasApiKey: Boolean(merchant.apiKeyHash || merchant.apiKeyPrefix),
    inboxId: merchant.inboxId,
    totpEnabled: isTotpEnabled(merchant),
    paidOrdersCount: totals.paidCount,
  });

  const inboundAddr = forwardingAddress(merchant.inboxId);
  const snippets = buildIntegrationSnippets(baseUrl);
  const aiIntegrationPrompt = buildAiIntegrationPrompt(baseUrl);

  return (
    <div className="space-y-6">
      <DashboardPageHeader
        eyebrow="Onboarding A to Z"
        title="Setup guide"
        description="Complete walkthrough from account security and Gmail forwarding to a Rs 1 test payment and website integration."
        stage={`${progress.completedChecklistCount}/${progress.totalChecklistCount} Done`}
      />

      {/* Live merchant checklist summary */}
      <section className="card space-y-4 p-5" aria-labelledby="setup-progress-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="setup-progress-heading" className="text-[15px] font-semibold text-fg">
              Your current setup status
            </h2>
            <p className="mt-0.5 text-[12.5px] text-fg-muted">
              Live checklist loaded directly from your merchant account in the database.
            </p>
          </div>
          <Badge tone={progress.completedChecklistCount === progress.totalChecklistCount ? "solid" : "line"}>
            {progress.completedChecklistCount} / {progress.totalChecklistCount} ready
          </Badge>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          <CheckLinkTile
            label="UPI ID"
            done={progress.hasUpiId}
            href="/dashboard/settings/upi"
          />
          <CheckLinkTile
            label="API key"
            done={progress.hasApiKey}
            href="/dashboard/api-key"
          />
          <CheckLinkTile
            label="2FA security"
            done={progress.hasTotpEnabled}
            href="/dashboard/settings#two-factor"
          />
          <CheckLinkTile
            label="Inbound mail"
            done={progress.hasInboxAddress}
            href="/dashboard/forwarding"
          />
          <CheckLinkTile
            label="1+ Paid order"
            done={progress.hasPaidOrder}
            href="/dashboard/orders"
          />
        </div>
      </section>

      {/* Step 1: Account */}
      <section className="card space-y-4 p-5" aria-labelledby="step-1-heading">
        <header className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">Step 1</p>
            <h2 id="step-1-heading" className="text-[15px] font-semibold text-fg">
              Account checks: UPI ID, API key, and 2FA
            </h2>
            <p className="mt-0.5 text-[12.5px] text-fg-muted">
              Sign in with Discord or Google and manage linked sign-in providers in Settings.
            </p>
          </div>
          <StatusPill done={progress.step1Done} />
        </header>

        <ul className="space-y-2.5 text-[13px] text-fg-muted">
          <li className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3.5 py-2.5">
            <span>
              <strong className="font-medium text-fg">1.1 Verify payout UPI ID:</strong> Confirm the FamPay/UPI ID that will receive customer payments.
            </span>
            <div className="flex items-center gap-2">
              <StatusPill done={progress.hasUpiId} />
              <Button href="/dashboard/settings/upi" variant="secondary" size="sm">
                Open UPI ID
              </Button>
            </div>
          </li>

          <li className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3.5 py-2.5">
            <span>
              <strong className="font-medium text-fg">1.2 Reveal or rotate API key:</strong> Keep your Bearer API key safely in your server environment variables only.
            </span>
            <div className="flex items-center gap-2">
              <StatusPill done={progress.hasApiKey} />
              <Button href="/dashboard/api-key" variant="secondary" size="sm">
                Open API key
              </Button>
            </div>
          </li>

          <li className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3.5 py-2.5">
            <span>
              <strong className="font-medium text-fg">1.3 Enable two-factor authentication (2FA):</strong> Required step-up protection before sensitive changes.
            </span>
            <div className="flex items-center gap-2">
              <StatusPill done={progress.hasTotpEnabled} />
              <Button href="/dashboard/settings#two-factor" variant="secondary" size="sm">
                Set up 2FA
              </Button>
            </div>
          </li>
        </ul>
      </section>

      {/* Step 2: Email forwarding */}
      <section className="card space-y-4 p-5" aria-labelledby="step-2-heading">
        <header className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">Step 2</p>
            <h2 id="step-2-heading" className="text-[15px] font-semibold text-fg">
              Set up Gmail email forwarding
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <StatusPill done={progress.step2Done} />
            <Button href="/dashboard/forwarding" variant="secondary" size="sm">
              Open Email forwarding
            </Button>
          </div>
        </header>

        <div className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
            <code className="ds-input flex min-h-11 min-w-0 flex-1 items-center break-all border border-line bg-surface px-3 py-2 font-mono text-[12px] text-fg">
              {inboundAddr || "No inbound address assigned yet — open the Email forwarding page to generate one."}
            </code>
            {inboundAddr ? <LiquidCopy value={inboundAddr} label="Copy address" copiedLabel="Copied" /> : null}
          </div>

          <ol className="space-y-1.5 text-[13px] leading-relaxed text-fg-muted">
            <li>
              1. Open <strong className="font-medium text-fg">Gmail &gt; Settings &gt; Forwarding and POP/IMAP &gt; Add a forwarding address</strong> and paste your inbound address above.
            </li>
            <li>
              2. Google sends its confirmation email to the gateway inbox. Open the{" "}
              <Link href="/dashboard/forwarding" className="text-accent-fg underline underline-offset-4">
                Email forwarding page
              </Link>{" "}
              and click the confirmation link (or copy the code) in the live verification panel.
            </li>
            <li>
              3. Create a Gmail filter matching <strong className="font-medium text-fg">From:</strong>{" "}
              <code className="font-mono text-fg">no-reply@famapp.in</code> and{" "}
              <strong className="font-medium text-fg">Subject:</strong>{" "}
              <code className="font-mono text-fg">You received</code>, and set it to{" "}
              <strong className="font-medium text-fg">Forward it to</strong> your inbound address.
            </li>
          </ol>
        </div>
      </section>

      {/* Step 3: Test transaction */}
      <section className="card space-y-4 p-5" aria-labelledby="step-3-heading">
        <header className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">Step 3</p>
            <h2 id="step-3-heading" className="text-[15px] font-semibold text-fg">
              Run a Rs 1 test payment
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <StatusPill
              done={progress.hasPaidOrder}
              label={progress.hasPaidOrder ? "Paid order found" : "Pending test"}
            />
            <Button href="/dashboard/orders" variant="secondary" size="sm">
              Open Orders
            </Button>
          </div>
        </header>

        <ol className="space-y-1.5 text-[13px] leading-relaxed text-fg-muted">
          <li>
            1. Call <code className="font-mono text-fg">POST {baseUrl}/api/orders</code> from your server with{" "}
            <code className="font-mono text-fg">amountPaise: 100</code> (Rs 1.00).
          </li>
          <li>
            2. Open the returned <code className="font-mono text-fg">checkoutUrl</code> in a browser and pay the exact Rs 1.00 amount using a UPI app.
          </li>
          <li>
            3. Enter your 12-digit UTR on the checkout page (you can re-enter it as many times as
            needed before the {ORDER_EXPIRY_MINUTES}-minute timer ends; expired orders cannot accept
            new UTRs).
          </li>
          <li>
            4. Your order appears on the{" "}
            <Link href="/dashboard/orders" className="text-accent-fg underline underline-offset-4">
              Orders page
            </Link>{" "}
            after the customer submits a UTR, and its status changes to{" "}
            <code className="font-mono text-fg">paid</code> once Gmail forwards the matching FamPay credit receipt.
          </li>
        </ol>
      </section>

      {/* Step 4: Website integration */}
      <section className="card space-y-4 p-5" aria-labelledby="step-4-heading">
        <header>
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">Step 4</p>
          <h2 id="step-4-heading" className="text-[15px] font-semibold text-fg">
            Website integration flow and code samples
          </h2>
          <p className="mt-1 text-[12.5px] text-fg-muted">
            Verified endpoints, request/response formats, and integer paise rules matching the live backend.
          </p>
        </header>

        <div className="ds-input overflow-x-auto border border-line bg-surface px-3.5 py-3 font-mono text-[11.5px] leading-relaxed text-fg">
          [Customer Clicks Pay] ──&gt; [Your Server: POST /api/orders (amountPaise)] ──&gt; [Browser: JH10CPay.open({"{ checkoutUrl }"})]
          <br />
          &nbsp;&nbsp;──&gt; [Desktop Modal / Mobile UPI App + returnUrl] ──&gt; [onSuccess -&gt; Your Server: GET /api/orders/id === &quot;paid&quot; &amp; exact amountPaise]
        </div>

        <div className="rounded-lg border border-accent/40 bg-accent-soft p-3.5 text-[12.5px] leading-relaxed text-fg">
          <strong className="font-semibold">Required before using popup checkout:</strong> Add your website&apos;s exact origin (for example <code className="font-mono">https://your-store.com</code> or <code className="font-mono">http://localhost:3000</code> for dev) under{" "}
          <Link href="/dashboard/settings" className="text-accent-fg underline underline-offset-4">
            Settings &gt; Allowed website domains
          </Link>
          . Otherwise, browsers block the embedded checkout frame automatically.
        </div>

        <div className="grid gap-3 text-[12px] text-fg-muted sm:grid-cols-2">
          <div className="rounded-lg border border-line bg-surface p-3.5 space-y-1.5">
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
              API Contract &amp; Amount Rules
            </p>
            <ul className="space-y-1">
              <li>• Auth header: <code className="font-mono text-fg">Authorization: Bearer &lt;API_KEY&gt;</code></li>
              <li>• Amount unit: integer paise only (<code className="font-mono text-fg">Rs 1 = 100</code>, <code className="font-mono text-fg">Rs 300 = 30000</code>; range <code className="font-mono text-fg">100..10000000</code>)</li>
              <li>• Matching rule: UTR + exact amount + time window (different amounts stay unmatched)</li>
              <li>
                • Statuses: <code className="font-mono text-fg">pending</code>,{" "}
                <code className="font-mono text-fg">paid</code>,{" "}
                <code className="font-mono text-fg">expired</code> ({ORDER_EXPIRY_MINUTES}-min TTL; unlimited UTR updates while pending; start a new order if expired)
              </li>
            </ul>
          </div>

          <div className="rounded-lg border border-line bg-surface p-3.5 space-y-1.5">
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
              Existing Endpoints
            </p>
            <ul className="space-y-1 font-mono text-[11.5px]">
              <li>• POST {baseUrl}/api/orders</li>
              <li>• GET {baseUrl}/api/orders/{"{orderId}"}</li>
              <li>• POST {baseUrl}/api/orders/{"{orderId}"}/verify</li>
              <li>• Checkout: {baseUrl}/pay/{"{orderId}"}</li>
            </ul>
          </div>
        </div>

        <div className="rounded-lg border border-line bg-surface p-3.5 text-[12.5px] leading-relaxed text-fg-muted space-y-1.5">
          <p className="font-medium text-fg">Storefront checkout UI &amp; consent rules</p>
          <p>
            Show buyers a clean order summary (item name, quantity, price, and total) without exposing internal field names such as{" "}
            <code className="font-mono text-fg">amountPaise</code> or debug strings. Keep two unticked checkboxes below your{" "}
            <strong className="font-medium text-fg">Pay Now</strong> button (Terms &amp; Privacy Policy + Exact-amount notice), keep the button disabled until both are checked, verify both flags on your server with a saved consent timestamp, and attach <code className="font-mono text-fg">description</code> plus <code className="font-mono text-fg">items</code> (with <code className="font-mono text-fg">category</code>) when calling <code className="font-mono text-fg">POST /api/orders</code>.
          </p>
        </div>

        <SetupCodeTabs snippets={snippets} />
      </section>

      {/* Step 5: Go live checklist */}
      <section className="card space-y-3 p-5" aria-labelledby="step-5-heading">
        <header>
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">Step 5</p>
          <h2 id="step-5-heading" className="text-[15px] font-semibold text-fg">
            Go live checklist
          </h2>
        </header>
        <ul className="space-y-1.5 text-[13px] text-fg-muted">
          <li>✓ Exact store origins are listed under <Link href="/dashboard/settings" className="text-accent-fg underline underline-offset-4">Settings &gt; Allowed website domains</Link> before enabling desktop popup checkout.</li>
          <li>✓ API key stays strictly inside server environment variables (never exposed to browser code or git).</li>
          <li>✓ Product prices are loaded on the server from your database or catalog (never from client input).</li>
          <li>✓ Browser <code className="font-mono text-fg">onSuccess</code> only triggers a server check; your server calls <code className="font-mono text-fg">GET /api/orders/{"{orderId}"}</code> and checks both <code className="font-mono text-fg">status === &quot;paid&quot;</code> and matching <code className="font-mono text-fg">amountPaise</code> before fulfilling.</li>
          <li>✓ Every checkout reuses a stored <code className="font-mono text-fg">externalOrderId</code> for idempotency so double-clicks never create duplicate orders.</li>
          <li>✓ Optional: customize your checkout store name, logo, colors, mode, and support line under <Link href="/dashboard/checkout-design" className="text-accent-fg underline underline-offset-4">Checkout design</Link> (limited to once every 72 hours).</li>
          <li>✓ Two-factor authentication (2FA) is enabled and both Rs 1 and Rs 300 test checkouts succeeded.</li>
        </ul>
      </section>

      {/* Copy-paste AI Prompt: Website integration */}
      <section className="card space-y-3 p-5" aria-labelledby="ai-prompt-heading">
        <header className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">AI Assistant</p>
            <h2 id="ai-prompt-heading" className="text-[15px] font-semibold text-fg">
              Copy-paste AI prompt (website integration)
            </h2>
            <p className="mt-0.5 text-[12.5px] text-fg-muted">
              Paste this prompt into your AI coding assistant to safely integrate {BRAND.name} into your website.
            </p>
          </div>
          <LiquidCopy value={aiIntegrationPrompt} label="Copy prompt" copiedLabel="Copied" />
        </header>

        <p role="note" className="ds-input border border-accent/40 bg-accent-soft px-3 py-2 text-[12px] font-medium text-fg">
          Security notice: Never send your API key to anyone or paste it into public chats. Add it only to your server&apos;s .env file.
        </p>

        <pre className="ds-input max-h-[380px] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-surface p-3.5 font-mono text-[11.5px] leading-relaxed text-fg">
          <code>{aiIntegrationPrompt}</code>
        </pre>
      </section>

      {/* Webhook (Coming soon) */}
      <section className="card space-y-2.5 p-5" aria-labelledby="webhook-soon-heading">
        <header className="flex items-center justify-between gap-2">
          <h2 id="webhook-soon-heading" className="text-[15px] font-semibold text-fg">
            Webhook
          </h2>
          <Badge tone="line">Coming soon</Badge>
        </header>
        <p className="text-[13px] leading-relaxed text-fg-muted">
          Signed outbound webhooks and automatic delivery retries are scheduled for <strong className="font-medium text-fg">Stage 4b</strong>. You can already store your HTTPS webhook URL on the{" "}
          <Link href="/dashboard/webhook" className="text-accent-fg underline underline-offset-4">
            Webhook page
          </Link>
          , and verify payments server-side via{" "}
          <code className="font-mono text-fg">GET {baseUrl}/api/orders/{"{orderId}"}</code> in the meantime.
        </p>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-ink-raised px-4 py-3">
        <p className="text-[12.5px] text-fg-muted">
          Questions about integrating {BRAND.name} into your website?
        </p>
        <WhatsAppSupportLink
          message={buildPageSupportMessage(
            "Setup guide",
            merchant.branding?.name || merchant.businessName,
          )}
          variant="secondary"
          showOfficialIcon={hasOfficialWhatsAppSvg()}
        />
      </div>
    </div>
  );
}

function CheckLinkTile({ label, done, href }: { label: string; done: boolean; href: string }) {
  return (
    <Link
      href={href}
      className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2.5 transition-colors hover:border-line-strong hover:bg-surface-hover"
    >
      <span className="text-[12.5px] font-medium text-fg">{label}</span>
      <span
        className={
          done
            ? "font-mono text-[11px] font-semibold text-fg"
            : "font-mono text-[11px] text-fg-subtle"
        }
      >
        {done ? "✓ Done" : "○ Pending"}
      </span>
    </Link>
  );
}
