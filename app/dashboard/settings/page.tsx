import type { Metadata } from "next";
import { isGoogleOAuthConfigured } from "@/lib/auth/google";
import { hasOfficialGoogleSvg } from "@/lib/auth/google-assets";
import { loadDashboardContext } from "@/lib/dashboard/merchant-context";
import {
  forwardingAddress,
  hasUsablePasswordLogin,
  isTotpEnabled,
} from "@/lib/models/merchants";
import { isTotpEncryptionConfigured } from "@/lib/security/totp";
import { AllowedDomainsPanel } from "@/components/merchant/allowed-domains-panel";
import { ConnectedAccountsCard } from "@/components/merchant/connected-accounts-card";
import {
  DashboardPageHeader,
  MerchantAccountRequired,
} from "@/components/merchant/merchant-required";
import { TwoFactorSettingsCard } from "@/components/merchant/totp-settings-card";
import { Button } from "@/components/ui/button";
import { WhatsAppSupportLink } from "@/components/ui/whatsapp-support-link";
import { buildPageSupportMessage } from "@/lib/support";
import { hasOfficialWhatsAppSvg } from "@/lib/support-assets";

export const metadata: Metadata = {
  title: "Settings",
};

export default async function DashboardSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ google?: string }>;
}) {
  const [{ merchant }, params] = await Promise.all([
    loadDashboardContext("/dashboard/settings"),
    searchParams,
  ]);
  const googleConfigured = isGoogleOAuthConfigured();
  const showOfficialGoogleIcon = googleConfigured ? hasOfficialGoogleSvg() : false;

  return (
    <div className="space-y-6">
      <DashboardPageHeader
        eyebrow="Store Profile"
        title="Merchant settings"
        description="Current store configuration, popup embed allowlist, mode status, and quick links to credentials."
        stage="Stage 1"
      />

      {merchant ? (
        <div className="space-y-4">
          <div className="card divide-y divide-line">
            <Row label="Store name" value={merchant.branding.name || "Your store"} />
            <Row label="Gateway mode" value={merchant.mode === "test" ? "Test mode" : "Live mode"} />
            <Row
              label="Forwarding status"
              value={merchant.forwardingVerified ? "Verified" : "Pending verification"}
            />
            <Row label="Inbound inbox" value={forwardingAddress(merchant.inboxId)} mono />
            <Row label="Webhook endpoint" value={merchant.webhookUrl || "Not configured"} mono />
            <Row
              label="Allowed embed domains"
              value={
                (merchant.allowedOrigins ?? []).length > 0
                  ? `${(merchant.allowedOrigins ?? []).length} configured`
                  : "None (iframe embed disabled)"
              }
            />
            <Row
              label="Auto-delete expired orders"
              value={merchant.autoDeleteExpired?.enabled ? "ON (after 30 min)" : "OFF"}
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button href="/dashboard/settings/password" variant="primary" size="sm">
              Change password
            </Button>
            <Button href="/dashboard/settings/upi" variant="secondary" size="sm">
              Change UPI ID
            </Button>
            <Button href="/dashboard/webhook" variant="secondary" size="sm">
              Edit webhook URL
            </Button>
            <Button href="/dashboard/api-key" variant="secondary" size="sm">
              Manage API key
            </Button>
            <Row
              label="Auto-delete expired orders"
              value={merchant.autoDeleteExpired?.enabled ? "ON (after 30 min)" : "OFF"}
            />
          </div>

          <AllowedDomainsPanel
            initialAllowedOrigins={merchant.allowedOrigins ?? []}
            initialStoreName={merchant.branding.name === "Store" ? "" : merchant.branding.name}
            initialAutoDeleteExpired={
              merchant.autoDeleteExpired ?? { enabled: false, afterMinutes: 30 }
            }
          />

          <TwoFactorSettingsCard
            initialEnabled={isTotpEnabled(merchant)}
            initialEnabledAt={
              merchant.totp?.enabledAt ? new Date(merchant.totp.enabledAt).toISOString() : null
            }
            initialBackupCodesRemaining={
              Array.isArray(merchant.backupCodes) ? merchant.backupCodes.length : 0
            }
            totpConfigured={isTotpEncryptionConfigured()}
          />

          <ConnectedAccountsCard
            discordLinked={Boolean(merchant.discordId)}
            discordUsername={merchant.discordUsername ?? ""}
            googleLinked={Boolean(merchant.googleSub)}
            googleEmail={merchant.googleEmail ?? null}
            googleLinkedAt={merchant.googleLinkedAt ?? null}
            hasPasswordLogin={hasUsablePasswordLogin(merchant)}
            googleConfigured={googleConfigured}
            showOfficialGoogleIcon={showOfficialGoogleIcon}
            initialNotice={params?.google ?? null}
          />

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-ink-raised px-4 py-3">
            <p className="text-[12.5px] text-fg-muted">
              Need help with your store profile, 2FA, or connected accounts?
            </p>
            <WhatsAppSupportLink
              message={buildPageSupportMessage(
                "Settings",
                merchant.branding?.name || merchant.businessName,
              )}
              variant="secondary"
              showOfficialIcon={hasOfficialWhatsAppSvg()}
            />
          </div>
        </div>
      ) : (
        <MerchantAccountRequired feature="store settings" />
      )}
    </div>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
      <dt className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-fg-subtle">{label}</dt>
      <dd
        className={
          mono
            ? "break-all font-mono text-[12.5px] text-fg"
            : "text-[13.5px] font-medium text-fg"
        }
      >
        {value}
      </dd>
    </div>
  );
}
