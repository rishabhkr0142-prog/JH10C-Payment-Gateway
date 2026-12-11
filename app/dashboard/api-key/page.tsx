import type { Metadata } from "next";
import { BRAND } from "@/lib/brand";
import { loadDashboardContext } from "@/lib/dashboard/merchant-context";
import { CredentialsPanel } from "@/components/merchant/credentials-panel";
import {
  DashboardPageHeader,
  MerchantAccountRequired,
} from "@/components/merchant/merchant-required";
import { WhatsAppSupportLink } from "@/components/ui/whatsapp-support-link";
import { buildPageSupportMessage } from "@/lib/support";
import { hasOfficialWhatsAppSvg } from "@/lib/support-assets";

export const metadata: Metadata = {
  title: "API key",
};

export default async function DashboardApiKeyPage() {
  const { merchant } = await loadDashboardContext("/dashboard/api-key");

  return (
    <div className="space-y-6">
      <DashboardPageHeader
        eyebrow="Authentication"
        title="API key"
        description={`Manage the Bearer API key your backend uses to authenticate requests against ${BRAND.name}.`}
        stage="Stage 1"
      />

      {merchant ? (
        <div className="space-y-4">
          <CredentialsPanel
            apiKeyPrefix={merchant.apiKeyPrefix}
            mode={merchant.mode}
            hasInitialKey={Boolean(merchant.initialApiKeySealed)}
          />
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-ink-raised px-4 py-3">
            <p className="text-[12.5px] text-fg-muted">
              Need help authenticating API requests with your key?
            </p>
            <WhatsAppSupportLink
              message={buildPageSupportMessage(
                "API key",
                merchant.branding?.name || merchant.businessName,
              )}
              variant="secondary"
              showOfficialIcon={hasOfficialWhatsAppSvg()}
            />
          </div>
        </div>
      ) : (
        <MerchantAccountRequired feature="your merchant API key" />
      )}
    </div>
  );
}
