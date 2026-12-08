import type { Metadata } from "next";
import { loadDashboardContext } from "@/lib/dashboard/merchant-context";
import { merchantIdString } from "@/lib/models/merchants";
import {
  getUpiCooldownHours,
  listUpiChangesForMerchant,
  maskUpiId,
} from "@/lib/models/upi-changes";
import { ChangeUpiForm } from "@/components/merchant/change-upi-form";
import {
  DashboardPageHeader,
  MerchantAccountRequired,
} from "@/components/merchant/merchant-required";

export const metadata: Metadata = {
  title: "UPI ID",
};

export default async function DashboardSettingsUpiPage() {
  const { merchant } = await loadDashboardContext("/dashboard/settings/upi");

  if (!merchant) {
    return (
      <div className="space-y-6">
        <DashboardPageHeader
          eyebrow="Settings"
          title="UPI ID"
          description="Update the FamPay UPI ID where new orders direct payments."
        />
        <MerchantAccountRequired feature="UPI ID settings" />
      </div>
    );
  }

  const merchantId = merchantIdString(merchant);
  const [cooldownHours, history] = await Promise.all([
    getUpiCooldownHours(),
    listUpiChangesForMerchant(merchantId, 15),
  ]);

  return (
    <div className="space-y-6">
      <DashboardPageHeader
        eyebrow="Settings"
        title="UPI ID"
        description="Update your FamPay UPI ID safely. Existing orders keep the UPI ID snapshotted at creation time."
      />

      <ChangeUpiForm
        initialMaskedUpi={maskUpiId(merchant.upiId)}
        initialPending={merchant.pendingUpiChange ?? null}
        cooldownHours={cooldownHours}
        initialHistory={history}
      />
    </div>
  );
}
