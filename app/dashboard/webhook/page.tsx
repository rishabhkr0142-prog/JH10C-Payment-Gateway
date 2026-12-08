import type { Metadata } from "next";
import { loadDashboardContext } from "@/lib/dashboard/merchant-context";
import { WebhookPanel } from "@/components/merchant/webhook-panel";
import {
  DashboardPageHeader,
  MerchantAccountRequired,
} from "@/components/merchant/merchant-required";

export const metadata: Metadata = {
  title: "Webhook",
};

export default async function DashboardWebhookPage() {
  const { merchant } = await loadDashboardContext("/dashboard/webhook");

  return (
    <div className="space-y-6">
      <DashboardPageHeader
        eyebrow="Notifications"
        title="Webhook"
        description="Configure the HTTPS callback endpoint and inspect your HMAC-SHA256 signing secret."
        stage="Stage 4"
      />

      {merchant ? (
        <WebhookPanel webhookUrl={merchant.webhookUrl} webhookSecret={merchant.webhookSecret} />
      ) : (
        <MerchantAccountRequired feature="webhooks and signing secrets" />
      )}
    </div>
  );
}
