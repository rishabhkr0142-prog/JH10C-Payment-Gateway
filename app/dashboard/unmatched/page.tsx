import type { Metadata } from "next";
import { loadDashboardContext } from "@/lib/dashboard/merchant-context";
import { merchantIdString } from "@/lib/models/merchants";
import { listUnmatchedPayments } from "@/lib/models/payments";
import { formatPaise } from "@/lib/money";
import {
  DashboardPageHeader,
  MerchantAccountRequired,
} from "@/components/merchant/merchant-required";
import { StatTile } from "@/components/merchant/stat-tile";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { WhatsAppSupportLink } from "@/components/ui/whatsapp-support-link";
import {
  buildDashboardSupportMessage,
  buildUnmatchedPaymentSupportMessage,
} from "@/lib/support";
import { hasOfficialWhatsAppSvg } from "@/lib/support-assets";

export const metadata: Metadata = {
  title: "Unmatched payments",
};

function formatPaymentTime(iso: string | undefined): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return iso;
  }
}

export default async function DashboardUnmatchedPage() {
  const { merchant } = await loadDashboardContext("/dashboard/unmatched");

  if (!merchant) {
    return (
      <div className="space-y-6">
        <DashboardPageHeader
          eyebrow="Reconciliation"
          title="Unmatched payments"
          description="DKIM-verified FamApp credit receipts saved for your store that could not be matched to an order."
        />
        <MerchantAccountRequired feature="unmatched payments" />
      </div>
    );
  }

  const merchantId = merchantIdString(merchant);
  const storeLabel = merchant.branding?.name || merchant.businessName;
  const showOfficialWhatsAppIcon = hasOfficialWhatsAppSvg();
  const payments = await listUnmatchedPayments(merchantId, 50);

  return (
    <div className="space-y-6">
      <DashboardPageHeader
        eyebrow="Reconciliation"
        title="Unmatched payments"
        description="Unmatched payments are DKIM-verified FamApp receipts that could not be matched to an order."
      />

      <div className="space-y-2">
        <div className="grid grid-cols-2 gap-3 sm:max-w-md">
          <StatTile label="Unmatched receipts" value={String(payments.length)} />
          <StatTile label="Account mode" value={merchant.mode === "test" ? "Test" : "Live"} />
        </div>
        <p className="text-[12px] text-fg-muted">
          Account mode reflects your merchant profile setting ({merchant.mode}); matching runs automatically against forwarded FamApp credit emails.
        </p>
      </div>

      {payments.length === 0 ? (
        <div className="card space-y-4 p-5 sm:p-6">
          <h2 className="text-base font-semibold text-fg">No unmatched payments yet</h2>
          <p className="text-[13.5px] leading-relaxed text-fg-muted">
            Once FamApp credit receipts are forwarded to your inbound address and pass DKIM checks, any receipt not matched to an order appears here.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button href="/dashboard/forwarding" variant="secondary" size="sm" className="w-full sm:w-auto">
              View forwarding setup
            </Button>
            <Button href="/dashboard" variant="ghost" size="sm" className="w-full sm:w-auto">
              Back to overview
            </Button>
            <WhatsAppSupportLink
              message={buildDashboardSupportMessage(storeLabel)}
              variant="secondary"
              showOfficialIcon={showOfficialWhatsAppIcon}
              className="w-full sm:w-auto"
            />
          </div>
        </div>
      ) : (
        <>
          {/* Desktop table */}
          <div className="card hidden overflow-x-auto md:block">
            <table className="w-full text-left text-[12.5px]">
              <thead className="border-b border-line font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
                <tr>
                  <th className="px-4 py-3">UTR</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Payment time</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Support</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {payments.map((payment) => {
                  const id = payment._id.toString();
                  const timestamp =
                    payment.paymentTimeUtc ?? payment.paidAt ?? payment.receivedAt ?? payment.createdAt;
                  const formattedTime = formatPaymentTime(timestamp);
                  return (
                    <tr key={id} className="hover:bg-surface-hover/50">
                      <td className="px-4 py-3 font-mono text-fg">{payment.utr}</td>
                      <td className="px-4 py-3 font-medium tabular-nums text-fg">
                        {formatPaise(payment.amountPaise)}
                      </td>
                      <td className="px-4 py-3 text-fg-muted">
                        <span>{formattedTime}</span>
                        {payment.timeMismatch ? (
                          <span className="ml-2 inline-flex rounded border border-line px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-fg-subtle">
                            Time mismatch
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone="line">{payment.status}</Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <WhatsAppSupportLink
                          message={buildUnmatchedPaymentSupportMessage({
                            amountPaise: payment.amountPaise,
                            paymentTime: formattedTime,
                          })}
                          variant="ghost"
                          showOfficialIcon={showOfficialWhatsAppIcon}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile card list (<768px) */}
          <ul className="space-y-3 md:hidden">
            {payments.map((payment) => {
              const id = payment._id.toString();
              const timestamp =
                payment.paymentTimeUtc ?? payment.paidAt ?? payment.receivedAt ?? payment.createdAt;
              const formattedTime = formatPaymentTime(timestamp);
              return (
                <li key={id} className="card space-y-2.5 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-mono text-[13px] font-medium text-fg">{payment.utr}</span>
                    <Badge tone="line">{payment.status}</Badge>
                  </div>
                  <dl className="space-y-1 text-[12px]">
                    <div className="flex justify-between gap-2">
                      <dt className="text-fg-subtle">Amount</dt>
                      <dd className="font-medium tabular-nums text-fg">
                        {formatPaise(payment.amountPaise)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-fg-subtle">Payment time</dt>
                      <dd className="text-right text-fg-muted">{formattedTime}</dd>
                    </div>
                    {payment.timeMismatch ? (
                      <div className="flex justify-between gap-2">
                        <dt className="text-fg-subtle">Clock check</dt>
                        <dd className="font-mono text-[11px] text-fg-subtle">Time mismatch (&gt;3m)</dd>
                      </div>
                    ) : null}
                  </dl>
                  <div className="pt-1">
                    <WhatsAppSupportLink
                      message={buildUnmatchedPaymentSupportMessage({
                        amountPaise: payment.amountPaise,
                        paymentTime: formattedTime,
                      })}
                      variant="ghost"
                      showOfficialIcon={showOfficialWhatsAppIcon}
                      className="w-full"
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
