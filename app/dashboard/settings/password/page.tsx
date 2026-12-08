import type { Metadata } from "next";
import { loadDashboardContext } from "@/lib/dashboard/merchant-context";
import { ChangePasswordForm } from "@/components/merchant/change-password-form";
import {
  DashboardPageHeader,
  MerchantAccountRequired,
} from "@/components/merchant/merchant-required";

export const metadata: Metadata = {
  title: "Change password",
};

export default async function DashboardSettingsPasswordPage() {
  const { merchant } = await loadDashboardContext("/dashboard/settings/password");

  return (
    <div className="space-y-6">
      <DashboardPageHeader
        eyebrow="Settings"
        title="Password"
        description="Update your merchant account password. Changing it automatically invalidates older merchant sessions."
      />

      {merchant ? (
        <ChangePasswordForm passwordChangedAt={merchant.passwordChangedAt ?? null} />
      ) : (
        <MerchantAccountRequired feature="password settings" />
      )}
    </div>
  );
}
