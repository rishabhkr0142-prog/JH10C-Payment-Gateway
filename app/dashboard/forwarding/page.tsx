import type { Metadata } from "next";
import { loadDashboardContext } from "@/lib/dashboard/merchant-context";
import { forwardingAddress } from "@/lib/models/merchants";
import { ForwardingPanel } from "@/components/merchant/forwarding-panel";
import {
  DashboardPageHeader,
  MerchantAccountRequired,
} from "@/components/merchant/merchant-required";

export const metadata: Metadata = {
  title: "Email forwarding",
};

export default async function DashboardForwardingPage() {
  const { merchant } = await loadDashboardContext("/dashboard/forwarding");

  return (
    <div className="space-y-6">
      <DashboardPageHeader
        eyebrow="Inbound Rail"
        title="Email forwarding"
        description="Forward FamPay UPI receipt emails to your store's dedicated inbox address."
        stage="Stage 1 · Parser in Stage 3"
      />

      {merchant ? (
        <ForwardingPanel
          forwardingAddress={forwardingAddress(merchant.inboxId)}
          verified={merchant.forwardingVerified}
          confirmUrl={merchant.forwardingConfirmUrl}
        />
      ) : (
        <MerchantAccountRequired feature="email forwarding" />
      )}
    </div>
  );
}
