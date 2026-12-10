import type { Metadata } from "next";
import QRCode from "qrcode";
import { CheckoutDesignEditor } from "@/components/merchant/checkout-design-editor";
import {
  DashboardPageHeader,
  MerchantAccountRequired,
} from "@/components/merchant/merchant-required";
import { getRole } from "@/lib/auth/roles";
import {
  computeBrandingCooldown,
  resolveMerchantCheckoutBranding,
} from "@/lib/checkout/branding";
import { loadDashboardContext } from "@/lib/dashboard/merchant-context";
import { getSiteSettings } from "@/lib/data";

export const metadata: Metadata = {
  title: "Checkout design",
};

export const dynamic = "force-dynamic";

export default async function DashboardCheckoutDesignPage() {
  const [{ merchant, discordSession }, siteSettings] = await Promise.all([
    loadDashboardContext("/dashboard/checkout-design"),
    getSiteSettings(),
  ]);

  if (!merchant) {
    return (
      <div className="space-y-6">
        <DashboardPageHeader
          eyebrow="Checkout"
          title="Checkout design"
          description="Customize the store name, logo, colors, theme mode, and support line shown to buyers during UPI checkout."
        />
        <MerchantAccountRequired feature="checkout design customization" />
      </div>
    );
  }

  const discordRole = discordSession ? await getRole(discordSession) : "merchant";
  const isSuperAdmin = Boolean(
    discordSession &&
      discordRole === "super_admin" &&
      (!merchant.discordId || merchant.discordId === discordSession.discordId),
  );

  const initialBranding = resolveMerchantCheckoutBranding(merchant);
  const cooldown = computeBrandingCooldown(merchant.lastBrandingChangeAt, isSuperAdmin);

  const previewQrDataUrl = await QRCode.toDataURL(
    "upi://pay?pa=store@fam&pn=JH10CPAY&am=300.00&cu=INR&tn=ORD-SAMPLE-300",
    {
      width: 200,
      margin: 2,
      color: { dark: "#000000", light: "#ffffff" },
      errorCorrectionLevel: "M",
    },
  );

  return (
    <div className="space-y-6">
      <DashboardPageHeader
        eyebrow="Checkout"
        title="Checkout design"
        description="Customize your hosted payment page and desktop popup appearance with live preview and WCAG contrast checks."
      />

      <CheckoutDesignEditor
        initialBranding={initialBranding}
        initialNextChangeAt={cooldown.nextChangeAt}
        initialInCooldown={cooldown.inCooldown}
        isSuperAdmin={isSuperAdmin}
        previewQrDataUrl={previewQrDataUrl}
        supportEmail={siteSettings?.supportEmail ?? ""}
      />
    </div>
  );
}
