import type { Metadata } from "next";
import { BRAND } from "@/lib/brand";
import { loadDashboardContext } from "@/lib/dashboard/merchant-context";
import { CredentialsPanel } from "@/components/merchant/credentials-panel";
import {
  DashboardPageHeader,
  MerchantAccountRequired,
} from "@/components/merchant/merchant-required";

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
        <CredentialsPanel
          apiKeyPrefix={merchant.apiKeyPrefix}
          mode={merchant.mode}
          hasInitialKey={Boolean(merchant.initialApiKeySealed)}
        />
      ) : (
        <MerchantAccountRequired feature="your merchant API key" />
      )}
    </div>
  );
}
