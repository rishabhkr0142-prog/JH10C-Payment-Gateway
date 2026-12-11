import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { queryAuditEvents } from "@/lib/audit/log";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RefreshButton } from "@/components/ui/refresh-button";
import { WhatsAppSupportLink } from "@/components/ui/whatsapp-support-link";
import { buildDashboardSupportMessage } from "@/lib/support";
import { hasOfficialWhatsAppSvg } from "@/lib/support-assets";
import { getMerchantSession } from "@/lib/auth/merchant-guard";
import {
  activeForwardingConfirmation,
  ensureMerchantInboxId,
  findMerchantByDiscordId,
  findMerchantById,
  forwardingAddress,
  isSessionVersionValid,
  merchantIdString,
  normalizeInboundStats,
  resolveMerchantStatus,
  syncMerchantPendingUpi,
  toMerchantView,
} from "@/lib/models/merchants";
import { findActiveBan } from "@/lib/models/bans";
import { getAuthSession } from "@/lib/auth/guard";
import { BRAND } from "@/lib/brand";
import { getSiteSettings } from "@/lib/data";
import { MerchantStatusCard } from "@/components/merchant/merchant-status-card";
import { discordAvatarUrl } from "@/lib/auth/token";
import { merchantTotals } from "@/lib/models/orders";
import { listActiveForwardingVerifications } from "@/lib/models/forwarding-verification";
import { countUnmatchedPayments } from "@/lib/models/payments";
import {
  countPaidOrdersForMerchant,
  findReviewByMerchantId,
  resolveMerchantAuthorName,
} from "@/lib/models/reviews";
import { formatPaiseCompact } from "@/lib/money";
import { CredentialsPanel } from "@/components/merchant/credentials-panel";
import { WebhookPanel } from "@/components/merchant/webhook-panel";
import { ForwardingPanel } from "@/components/merchant/forwarding-panel";
import { ReviewPanel } from "@/components/merchant/review-panel";
import { StatTile } from "@/components/merchant/stat-tile";
import { SignupForm } from "@/components/merchant/signup-form";

/**
 * Dashboard overview.
 *
 * Renders the merchant console for gateway merchants, or the Discord account
 * overview for Discord-authenticated users.
 */

export const metadata: Metadata = {
  title: "Dashboard",
};

export default async function DashboardPage() {
  const [merchantSession, discordSession, settings] = await Promise.all([
    getMerchantSession(),
    getAuthSession(),
    getSiteSettings(),
  ]);

  let merchant = null;
  if (merchantSession) {
    const candidate = await findMerchantById(merchantSession.merchantId);
    if (candidate && isSessionVersionValid(candidate, merchantSession.sv)) {
      merchant = candidate;
    }
  }
  if (!merchant && discordSession) {
    merchant = await findMerchantByDiscordId(discordSession.discordId);
  }

  if (merchant) {
    merchant = await syncMerchantPendingUpi(merchant);
  }

  if (!merchant) {
    if (!discordSession) {
      redirect("/login?next=%2Fdashboard");
    }

    const activeBan = await findActiveBan({ discordId: discordSession.discordId });
    if (activeBan) {
      return (
        <MerchantStatusCard
          merchant={{
            status: "banned",
            businessName: "",
            email: "",
            googleEmail: "",
            upiId: "",
            requestedAt: activeBan.bannedAt,
            reviewedAt: activeBan.bannedAt,
            reviewNote: activeBan.reason,
          }}
          banReason={activeBan.reason}
          whatsappLink={settings?.whatsappLink ?? ""}
        />
      );
    }

    const avatarUrl = discordAvatarUrl(discordSession.discordId, discordSession.avatar);

    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={avatarUrl}
              alt={`${discordSession.username} avatar`}
              width={48}
              height={48}
              className="h-12 w-12 rounded-full border border-line-strong object-cover"
            />
            <div>
              <div className="flex items-center gap-2">
                <Badge tone="line">Discord Account</Badge>
                {discordSession.role === "admin" ? <Badge tone="solid">Owner</Badge> : null}
              </div>
              <h1 className="mt-1.5 text-2xl font-semibold tracking-[-0.03em] sm:text-3xl">
                Welcome, {discordSession.username}
              </h1>
              <p className="font-mono text-[11px] text-fg-subtle">
                ID: {discordSession.discordId}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {discordSession.role === "admin" ? (
              <Button href="/admin" variant="primary" size="sm">
                Open Admin Panel
              </Button>
            ) : null}
            <Button href="/docs" variant="secondary" size="sm">
              Read API docs
            </Button>
            <WhatsAppSupportLink
              message={buildDashboardSupportMessage(discordSession.username)}
              variant="secondary"
              showOfficialIcon={hasOfficialWhatsAppSvg()}
            />
            <RefreshButton />
          </div>
        </div>

        <div className="card space-y-4 p-5 sm:p-6">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
              Merchant request
            </p>
            <h2 className="mt-1.5 text-base font-semibold text-fg">
              Apply for merchant access
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-fg-muted">
              Submit your store details and FamPay UPI ID. An administrator will review your request before issuing API keys.
            </p>
          </div>
          <SignupForm discordUsername={discordSession.username} />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="card p-5">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
              Gateway Access
            </p>
            <h2 className="mt-2 text-base font-semibold text-fg">
              Merchant Portal &amp; Test Mode
            </h2>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-fg-muted">
              Create or sign in to a merchant account to get your API key, forwarding inbox, and
              signed webhook secret.
            </p>
          </div>

          <div className="card p-5">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
              Session Security
            </p>
            <h2 className="mt-2 text-base font-semibold text-fg">
              Verified Discord Identity
            </h2>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-fg-muted">
              Signed in via Discord OAuth2 (<code className="font-mono">identify</code> scope only).
              No password or email is stored on your Discord account.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (resolveMerchantStatus(merchant) !== "approved") {
    return (
      <MerchantStatusCard
        merchant={toMerchantView(merchant)}
        whatsappLink={settings?.whatsappLink ?? ""}
      />
    );
  }

  if (!merchant.inboxId) {
    merchant = await ensureMerchantInboxId(merchant);
  }

  const merchantId = merchantIdString(merchant);

  const [totals, unmatched, paidCount, existingReview, forwardingVerifications, recentSecurity] =
    await Promise.all([
      merchantTotals(merchantId),
      countUnmatchedPayments(merchantId),
      countPaidOrdersForMerchant(merchantId),
      findReviewByMerchantId(merchantId),
      listActiveForwardingVerifications(merchantId),
      queryAuditEvents({ merchantId, excludeAdminInternal: true, limit: 5 }).catch(() => ({
        items: [],
        nextCursor: null,
      })),
    ]);

  const isTest = merchant.mode === "test";
  const displayName = resolveMerchantAuthorName(
    merchant.branding?.name,
    discordSession?.username,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Badge tone="line">Overview</Badge>
          <h1 className="mt-3 text-2xl font-semibold tracking-[-0.035em] sm:text-3xl">
            {merchant.branding.name || "Your store"}
          </h1>
          <p className="mt-1.5 max-w-xl text-[13.5px] leading-relaxed text-fg-muted">
            {isTest
              ? "You are in test mode. Automated FamPay email matching is not live yet."
              : "Live mode. FamPay email parsing and verification are in active testing."}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line-strong px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-fg">
            <span
              aria-hidden="true"
              className={isTest ? "h-1.5 w-1.5 rounded-full bg-fg-muted" : "h-1.5 w-1.5 rounded-full bg-accent"}
            />
            {isTest ? "Test mode" : "Live mode"}
          </span>
          <span className="inline-flex h-9 items-center rounded-lg border border-line px-2.5 font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
            Stage 1
          </span>
          <RefreshButton />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Total revenue" value={formatPaiseCompact(totals.revenuePaise)} />
        <StatTile label="Today" value={formatPaiseCompact(totals.todayRevenuePaise)} />
        <StatTile label="Paid orders" value={String(totals.paidCount)} />
        <StatTile label="Pending" value={String(totals.pendingCount)} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="min-w-0">
          <CredentialsPanel
            apiKeyPrefix={merchant.apiKeyPrefix}
            mode={merchant.mode}
            hasInitialKey={Boolean(merchant.initialApiKeySealed)}
          />
        </div>
        <div className="min-w-0">
          <ForwardingPanel
            forwardingAddress={forwardingAddress(merchant.inboxId)}
            verified={Boolean(merchant.forwardingVerified || (merchant.inboundStats?.accepted ?? 0) > 0)}
            confirmation={activeForwardingConfirmation(merchant.forwardingConfirmation)}
            initialVerifications={forwardingVerifications}
            stats={normalizeInboundStats(merchant.inboundStats)}
            canRotate={true}
          />
        </div>
      </div>

      <WebhookPanel webhookUrl={merchant.webhookUrl} webhookSecret={merchant.webhookSecret} />

      <ReviewPanel
        paidCount={paidCount}
        initialReview={existingReview}
        displayName={displayName}
      />

      <section className="card space-y-3 p-5" aria-labelledby="recent-security-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="recent-security-heading" className="text-[14px] font-semibold tracking-[-0.015em] text-fg">
              Recent security activity
            </h2>
            <p className="mt-0.5 text-[12px] text-fg-muted">
              Latest 5 audited events on your merchant account.
            </p>
          </div>
          <Link
            href="/dashboard/audit-logs"
            className="text-[12px] font-medium text-accent-fg underline-offset-4 hover:underline"
          >
            View all logs
          </Link>
        </div>

        {recentSecurity.items.length === 0 ? (
          <p className="text-[12.5px] text-fg-subtle">No recent security events yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {recentSecurity.items.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-[12.5px]"
              >
                <div className="min-w-0">
                  <span className="font-medium text-fg">{item.eventLabel}</span>
                  <span className="ml-2 font-mono text-[10.5px] text-fg-subtle">
                    {item.ipMasked}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {item.outcome === "failure" ? (
                    <span className="rounded-full border border-danger/45 bg-danger/10 px-2 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.12em] text-danger">
                      Failure
                    </span>
                  ) : (
                    <Badge tone="line">Success</Badge>
                  )}
                  <span className="font-mono text-[10.5px] text-fg-subtle">
                    {new Date(item.createdAt).toLocaleDateString("en-IN", {
                      day: "2-digit",
                      month: "short",
                    })}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-4 sm:grid-cols-2">
        <ComingSoon
          title="Orders"
          body="Orders created through the Stage 2 API will appear here with live status, UTR, and timestamps."
          stage="Stage 2"
        />
        <ComingSoon
          title="Unmatched payments"
          body="Payments that arrived with no matching order land here so you can refund or manually settle them."
          stage="Stage 4"
          badge={unmatched > 0 ? `${unmatched} waiting` : undefined}
        />
      </div>

      <div className="flex flex-col gap-3 rounded-xl border border-line bg-ink-raised p-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-[12px] leading-relaxed text-fg-subtle">
          <strong className="font-medium text-fg-muted">Disclaimer:</strong> {BRAND.name} is an
          independent tool and is not an official FamPay product. Payment matching relies on forwarded
          receipt emails and DKIM signatures — a convenience layer, not a bank-grade guarantee.
        </p>
        <WhatsAppSupportLink
          message={buildDashboardSupportMessage(displayName)}
          variant="secondary"
          showOfficialIcon={hasOfficialWhatsAppSvg()}
          className="shrink-0"
        />
      </div>
    </div>
  );
}

function ComingSoon({
  title,
  body,
  stage,
  badge,
}: {
  title: string;
  body: string;
  stage: string;
  badge?: string;
}) {
  return (
    <div className="card p-5">
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-[14px] font-semibold tracking-[-0.015em] text-fg">{title}</h2>
        <span className="shrink-0 rounded-full border border-line px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-fg-subtle">
          {badge ?? stage}
        </span>
      </div>
      <p className="mt-1.5 text-[12.5px] leading-relaxed text-fg-muted">{body}</p>
    </div>
  );
}
