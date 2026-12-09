import type { Metadata } from "next";
import { loadDashboardContext } from "@/lib/dashboard/merchant-context";
import { listActiveForwardingVerifications } from "@/lib/models/forwarding-verification";
import {
  activeForwardingConfirmation,
  ensureMerchantInboxId,
  forwardingAddress,
  merchantIdString,
  normalizeInboundStats,
  resolveMerchantStatus,
} from "@/lib/models/merchants";
import { ForwardingPanel } from "@/components/merchant/forwarding-panel";
import {
  DashboardPageHeader,
  MerchantAccountRequired,
} from "@/components/merchant/merchant-required";

export const metadata: Metadata = {
  title: "Email forwarding",
};

export default async function DashboardForwardingPage() {
  const context = await loadDashboardContext("/dashboard/forwarding");
  let merchant = context.merchant;

  if (merchant && resolveMerchantStatus(merchant) === "approved" && !merchant.inboxId) {
    merchant = await ensureMerchantInboxId(merchant);
  }

  const verifications =
    merchant && resolveMerchantStatus(merchant) === "approved"
      ? await listActiveForwardingVerifications(merchantIdString(merchant))
      : [];

  return (
    <div className="space-y-6">
      <DashboardPageHeader
        eyebrow="Inbound Rail"
        title="Email forwarding"
        description="Forward FamApp UPI credit emails to your store's dedicated DKIM-verified inbox address."
        stage="Stage 3"
      />

      {merchant ? (
        <ForwardingPanel
          forwardingAddress={forwardingAddress(merchant.inboxId)}
          verified={Boolean(merchant.forwardingVerified || (merchant.inboundStats?.accepted ?? 0) > 0)}
          confirmation={activeForwardingConfirmation(merchant.forwardingConfirmation)}
          initialVerifications={verifications}
          stats={normalizeInboundStats(merchant.inboundStats)}
          canRotate={resolveMerchantStatus(merchant) === "approved"}
        />
      ) : (
        <MerchantAccountRequired feature="email forwarding" />
      )}
    </div>
  );
}
