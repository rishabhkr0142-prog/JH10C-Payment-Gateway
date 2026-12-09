import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { CopyButton } from "@/components/merchant/copy-button";
import {
  DashboardPageHeader,
  MerchantAccountRequired,
} from "@/components/merchant/merchant-required";
import { SetupCodeTabs } from "@/components/merchant/setup-guide-snippets";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { loadDashboardContext } from "@/lib/dashboard/merchant-context";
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
  buildVpsDeployPrompt,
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
          description="Apne UPI PAYGATE merchant account ko start se live tak setup karne ke step-by-step instructions."
          stage="Guide"
        />
        <MerchantAccountRequired feature="setup guide" />
      </div>
    );
  }

  const merchantId = merchantIdString(merchant);
  const [totals, reqHeaders] = await Promise.all([merchantTotals(merchantId), headers()]);

  const baseUrl = resolvePublicBaseUrl({
    envSiteUrl: process.env.NEXT_PUBLIC_SITE_URL,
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
  const vpsDeployPrompt = buildVpsDeployPrompt();

  return (
    <div className="space-y-6">
      <DashboardPageHeader
        eyebrow="Onboarding A to Z"
        title="Setup guide"
        description="Account setup se lekar Gmail forwarding, Rs 1 test, aur apni website par live payment integration tak poori guide."
        stage={`${progress.completedChecklistCount}/${progress.totalChecklistCount} Done`}
      />

      {/* Live merchant checklist summary */}
      <section className="card space-y-4 p-5" aria-labelledby="setup-progress-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="setup-progress-heading" className="text-[15px] font-semibold text-fg">
              Aapka current setup status
            </h2>
            <p className="mt-0.5 text-[12.5px] text-fg-muted">
              Neeche diye har step par aapke account ka real database status dikh raha hai.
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
            label="API Key"
            done={progress.hasApiKey}
            href="/dashboard/api-key"
          />
          <CheckLinkTile
            label="2FA Security"
            done={progress.hasTotpEnabled}
            href="/dashboard/settings#two-factor"
          />
          <CheckLinkTile
            label="Inbound Mail"
            done={progress.hasInboxAddress}
            href="/dashboard/forwarding"
          />
          <CheckLinkTile
            label="1+ Paid Order"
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
              Account checks: UPI ID, API Key aur 2FA
            </h2>
          </div>
          <StatusPill done={progress.step1Done} />
        </header>

        <ul className="space-y-2.5 text-[13px] text-fg-muted">
          <li className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3.5 py-2.5">
            <span>
              <strong className="font-medium text-fg">1.1 UPI ID verify karo:</strong> Jis FamPay/UPI ID par paise aayenge wo set honi chahiye.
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
              <strong className="font-medium text-fg">1.2 API Key nikaalo:</strong> Server calls ke liye Bearer key copy karke safe rakho.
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
              <strong className="font-medium text-fg">1.3 Two-factor auth (2FA) on karo:</strong> Sensitive changes (API key rotate, UPI change, webhook) ke liye zaroori hai.
            </span>
            <div className="flex items-center gap-2">
              <StatusPill done={progress.hasTotpEnabled} />
              <Button href="/dashboard/settings#two-factor" variant="secondary" size="sm">
                Setup 2FA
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
              Gmail Email Forwarding setup karo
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
              {inboundAddr || "Inbound address abhi assign nahi hua — Email forwarding page kholke check karein"}
            </code>
            {inboundAddr ? <CopyButton value={inboundAddr} label="Copy address" copiedLabel="Copied" /> : null}
          </div>

          <ol className="space-y-1.5 text-[13px] leading-relaxed text-fg-muted">
            <li>
              1. Apne Gmail mein jao:{" "}
              <strong className="font-medium text-fg">Settings &gt; Forwarding and POP/IMAP &gt; Add a forwarding address</strong> par upar wala inbound address paste karo.
            </li>
            <li>
              2. Google confirmation mail seedhe gateway par aati hai —{" "}
              <Link href="/dashboard/forwarding" className="text-accent-fg underline underline-offset-4">
                Email forwarding page
              </Link>{" "}
              par live verification link/code panel mein dikhega; wahan se link open karke confirm karo.
            </li>
            <li>
              3. Gmail Filter banao: <strong className="font-medium text-fg">From</strong>:{" "}
              <code className="font-mono text-fg">no-reply@famapp.in</code>,{" "}
              <strong className="font-medium text-fg">Subject</strong>:{" "}
              <code className="font-mono text-fg">You received</code>{" "}
              &gt; <strong className="font-medium text-fg">Forward it to</strong>: apna inbound address.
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
              Rs 1 ka test payment karke pipeline check karo
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <StatusPill done={progress.hasPaidOrder} label={progress.hasPaidOrder ? "Paid order found" : "Pending test"} />
            <Button href="/dashboard/orders" variant="secondary" size="sm">
              Open Orders
            </Button>
          </div>
        </header>

        <ol className="space-y-1.5 text-[13px] leading-relaxed text-fg-muted">
          <li>
            1. Apne server se <code className="font-mono text-fg">POST {baseUrl}/api/orders</code> par{" "}
            <code className="font-mono text-fg">amountPaise: 100</code> (Rs 1.00) ke saath order banao.
          </li>
          <li>
            2. Response mein aaye <code className="font-mono text-fg">checkoutUrl</code> ko browser mein kholo aur apni UPI app se exact Rs 1.00 pay karo.
          </li>
          <li>
            3. Checkout page par 12-digit UTR submit karo (ek order par maximum 3 attempts allowed hain, order 15 minute mein expire hota hai).
          </li>
          <li>
            4. Gmail filter FamPay receipt forward karega; UTR + exact paise match hote hi order status{" "}
            <code className="font-mono text-fg">paid</code> ho jayega aur{" "}
            <Link href="/dashboard/orders" className="text-accent-fg underline underline-offset-4">
              Orders page
            </Link>{" "}
            par dikhega.
          </li>
        </ol>
      </section>

      {/* Step 4: Website integration */}
      <section className="card space-y-4 p-5" aria-labelledby="step-4-heading">
        <header>
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">Step 4</p>
          <h2 id="step-4-heading" className="text-[15px] font-semibold text-fg">
            Website Integration Flow &amp; Code Samples
          </h2>
          <p className="mt-1 text-[12.5px] text-fg-muted">
            Sirf real endpoints, real request/response format, aur integer paise logic.
          </p>
        </header>

        <div className="ds-input overflow-x-auto border border-line bg-surface px-3.5 py-3 font-mono text-[11.5px] leading-relaxed text-fg">
          [Customer Pay Button] ──&gt; [Your Server: POST /api/orders (Bearer Key)] ──&gt; [Redirect checkoutUrl (/pay/id)]
          <br />
          &nbsp;&nbsp;──&gt; [User Pays UPI + Submits 12-digit UTR] ──&gt; [Redirect returnUrl] ──&gt; [Your Server: GET /api/orders/id === &quot;paid&quot;]
        </div>

        <div className="grid gap-3 text-[12px] text-fg-muted sm:grid-cols-2">
          <div className="rounded-lg border border-line bg-surface p-3.5 space-y-1.5">
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
              API Rules (Real Contract)
            </p>
            <ul className="space-y-1">
              <li>• Auth: <code className="font-mono text-fg">Authorization: Bearer &lt;API_KEY&gt;</code></li>
              <li>• Amount: integer paise (<code className="font-mono text-fg">100</code> = Rs 1 se <code className="font-mono text-fg">10000000</code> max)</li>
              <li>• Order statuses: <code className="font-mono text-fg">pending</code>, <code className="font-mono text-fg">paid</code>, <code className="font-mono text-fg">expired</code></li>
              <li>• Expiry: <strong className="font-medium text-fg">15 minutes</strong>; max <strong className="font-medium text-fg">3 UTR tries</strong></li>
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

        <SetupCodeTabs snippets={snippets} />
      </section>

      {/* Step 5: Go live checklist */}
      <section className="card space-y-3 p-5" aria-labelledby="step-5-heading">
        <header>
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">Step 5</p>
          <h2 id="step-5-heading" className="text-[15px] font-semibold text-fg">
            Go Live Checklist
          </h2>
        </header>
        <ul className="space-y-1.5 text-[13px] text-fg-muted">
          <li>✓ API key sirf backend <code className="font-mono text-fg">.env</code> mein hai (frontend, NEXT_PUBLIC_*, ya Git mein nahi).</li>
          <li>✓ Product price hamesha backend DB se aata hai, client request se kabhi nahi.</li>
          <li>✓ <code className="font-mono text-fg">returnUrl</code> HTTPS par hai aur user ko order fulfill karne se pehle server <code className="font-mono text-fg">GET /api/orders/{"{orderId}"}</code> se <code className="font-mono text-fg">status === &quot;paid&quot;</code> verify karta hai.</li>
          <li>✓ Duplicate checkout click par same <code className="font-mono text-fg">externalOrderId</code> reuse hota hai (idempotency).</li>
          <li>✓ 2FA enabled hai aur Rs 1 live order test pass ho chuka hai.</li>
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
              Is prompt ko apne AI coding tool (Cursor / Claude / Antigravity) mein paste karo taaki wo aapki website mein safely payment integrate kare.
            </p>
          </div>
          <CopyButton value={aiIntegrationPrompt} label="Copy prompt" copiedLabel="Copied" />
        </header>

        <p role="note" className="ds-input border border-accent/40 bg-accent-soft px-3 py-2 text-[12px] font-medium text-fg">
          API key kisi ko mat bhejo, sirf apne .env mein daalo.
        </p>

        <pre className="ds-input max-h-[380px] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-surface p-3.5 font-mono text-[11.5px] leading-relaxed text-fg">
          <code>{aiIntegrationPrompt}</code>
        </pre>
      </section>

      {/* Copy-paste AI Prompt: Ubuntu VPS Deploy */}
      <section className="card space-y-3 p-5" aria-labelledby="vps-prompt-heading">
        <header className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">Production Server</p>
            <h2 id="vps-prompt-heading" className="text-[15px] font-semibold text-fg">
              Copy-paste AI prompt (VPS deploy)
            </h2>
            <p className="mt-0.5 text-[12.5px] text-fg-muted">
              Apni website ko Ubuntu VPS par Node LTS, PM2, Nginx, Certbot SSL aur UFW firewall ke saath deploy karne ke liye.
            </p>
          </div>
          <CopyButton value={vpsDeployPrompt} label="Copy prompt" copiedLabel="Copied" />
        </header>

        <p role="note" className="ds-input border border-accent/40 bg-accent-soft px-3 py-2 text-[12px] font-medium text-fg">
          API key kisi ko mat bhejo, sirf apne .env mein daalo.
        </p>

        <pre className="ds-input max-h-[340px] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-surface p-3.5 font-mono text-[11.5px] leading-relaxed text-fg">
          <code>{vpsDeployPrompt}</code>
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
          Signed outbound webhook notifications aur automatic retry delivery <strong className="font-medium text-fg">Stage 4b</strong> mein aayengi (jab launch hoga tab ye section expand hoga). Abhi aap{" "}
          <Link href="/dashboard/webhook" className="text-accent-fg underline underline-offset-4">
            Webhook page
          </Link>{" "}
          par endpoint URL save kar sakte hain, aur return page par payment confirm karne ke liye{" "}
          <code className="font-mono text-fg">GET {baseUrl}/api/orders/{"{orderId}"}</code> use karein.
        </p>
      </section>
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
