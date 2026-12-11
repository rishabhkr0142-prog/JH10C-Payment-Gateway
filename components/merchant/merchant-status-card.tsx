import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { WhatsAppSupportLink } from "@/components/ui/whatsapp-support-link";
import { isSyntheticOAuthEmail } from "@/lib/auth/google";
import type { MerchantView } from "@/lib/models/gateway-types";
import { buildErrorSupportMessage } from "@/lib/support";

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

/**
 * Status card displayed to non-approved merchants (`pending`, `rejected`,
 * `suspended`) across `/dashboard/*` and `/signup`. Never exposes API keys or
 * forwarding credentials.
 */
export function MerchantStatusCard({
  merchant,
  whatsappLink: _whatsappLink = "",
  showDashboardLink = false,
  banReason = null,
}: {
  merchant: Pick<
    MerchantView,
    "status" | "businessName" | "email" | "googleEmail" | "upiId" | "requestedAt" | "reviewedAt" | "reviewNote"
  > & { banReason?: string | null };
  whatsappLink?: string;
  showDashboardLink?: boolean;
  banReason?: string | null;
}) {
  const effectiveBanReason = banReason ?? merchant.banReason ?? null;

  const copy = {
    pending: {
      badge: "Pending approval",
      title: "Waiting for admin approval",
      body: "Your merchant request has been received. Your API key and forwarding address will be generated automatically once an administrator approves your account.",
    },
    rejected: {
      badge: "Rejected",
      title: "Your merchant request was not approved",
      body: "This merchant application was declined by an administrator. If you believe this was a mistake or want to clarify details, contact support below.",
    },
    suspended: {
      badge: "Suspended",
      title: "Your merchant account is suspended",
      body: "Access to the merchant dashboard, API key actions, and API order creation is disabled while this account is suspended.",
    },
    banned: {
      badge: "Banned",
      title: "Your account is banned",
      body: "This account has been banned by an administrator. Sign-in, dashboard access, API requests, and inbound payments are disabled.",
    },
    deleted: {
      badge: "Deleted",
      title: "Your merchant account has been deleted",
      body: "This merchant account is permanently deactivated and cannot log in or create orders. Contact support if you need help.",
    },
    approved: {
      badge: "Approved",
      title: "Your merchant account is active",
      body: "Your merchant account is approved and ready to use.",
    },
  }[merchant.status];

  return (
    <section className="card space-y-5 p-5 sm:p-6" aria-labelledby="merchant-status-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge tone={merchant.status === "approved" ? "solid" : "line"}>{copy.badge}</Badge>
        <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-fg-subtle">
          Requested {formatDate(merchant.requestedAt)}
        </span>
      </div>

      <div>
        <h1 id="merchant-status-heading" className="text-xl font-semibold tracking-[-0.02em] text-fg sm:text-2xl">
          {copy.title}
        </h1>
        <p className="mt-2 text-[13.5px] leading-relaxed text-fg-muted">{copy.body}</p>
      </div>

      {effectiveBanReason || merchant.reviewNote ? (
        <div className="ds-input border border-line-strong bg-surface-hover px-3.5 py-3">
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
            {merchant.status === "banned" ? "Ban reason" : "Administrator note"}
          </p>
          <p className="mt-1 whitespace-pre-line text-[13px] leading-relaxed text-fg">
            {merchant.status === "banned" ? effectiveBanReason || merchant.reviewNote : merchant.reviewNote}
          </p>
        </div>
      ) : null}

      <dl className="divide-y divide-line rounded-xl border border-line bg-surface">
        {merchant.businessName ? (
          <StatusRow label="Business name" value={merchant.businessName} />
        ) : null}
        <StatusRow label="UPI ID" value={merchant.upiId || "Not set yet"} mono />
        <StatusRow
          label={isSyntheticOAuthEmail(merchant.email) ? "Google account" : "Request email"}
          value={
            isSyntheticOAuthEmail(merchant.email)
              ? merchant.googleEmail || "Verified Google account"
              : merchant.email
          }
        />
        {merchant.reviewedAt ? (
          <StatusRow label="Reviewed on" value={formatDate(merchant.reviewedAt)} />
        ) : null}
      </dl>

      <div className="flex flex-col gap-2 sm:flex-row">
        {showDashboardLink ? (
          <Button href="/dashboard" variant="primary" size="sm" className="w-full sm:w-auto">
            Open status dashboard
          </Button>
        ) : null}
        <WhatsAppSupportLink
          message={buildErrorSupportMessage(`Merchant account ${merchant.status}`)}
          variant={showDashboardLink ? "secondary" : "primary"}
          className="w-full sm:w-auto"
        />
        <Button href="/" variant="ghost" size="sm" className="w-full sm:w-auto">
          Back to home
        </Button>
      </div>
    </section>
  );
}

function StatusRow({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
      <dt className="font-mono text-[10px] uppercase tracking-[0.15em] text-fg-subtle">{label}</dt>
      <dd
        className={
          mono
            ? "break-all font-mono text-[12px] text-fg"
            : "break-all text-[12.5px] text-fg-muted"
        }
      >
        {value}
      </dd>
    </div>
  );
}
