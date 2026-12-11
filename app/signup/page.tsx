import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import {
  AuthTermsNotice,
  GoogleAuthNotice,
  GoogleSignInButton,
} from "@/components/auth/google-signin-button";
import { AuthShell } from "@/components/merchant/auth-shell";
import { SignupForm } from "@/components/merchant/signup-form";
import { MerchantStatusCard } from "@/components/merchant/merchant-status-card";
import { Button } from "@/components/ui/button";
import { DiscordIcon } from "@/components/ui/icons";
import { getAuthSession } from "@/lib/auth/guard";
import { isGoogleOAuthConfigured } from "@/lib/auth/google";
import { hasOfficialGoogleSvg } from "@/lib/auth/google-assets";
import { BRAND } from "@/lib/brand";
import { getSiteSettings } from "@/lib/data";
import {
  findMerchantByDiscordId,
  resolveMerchantStatus,
  toMerchantView,
} from "@/lib/models/merchants";

/**
 * /signup — admin-approved merchant onboarding request.
 *
 * Requires a signed-in Discord session so every merchant account is linked to a
 * unique Discord ID. If the user already has a request on file, their current
 * status is shown instead of the form (approved accounts redirect to /dashboard).
 */
export const metadata: Metadata = {
  title: "Request merchant access",
  description: `Apply for a ${BRAND.name} merchant account linked to your Discord identity.`,
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ google?: string }>;
}) {
  const [params, discordSession, settings] = await Promise.all([
    searchParams,
    getAuthSession(),
    getSiteSettings(),
  ]);
  const googleConfigured = isGoogleOAuthConfigured();
  const showOfficialGoogleIcon = googleConfigured ? hasOfficialGoogleSvg() : false;

  if (!discordSession) {
    return (
      <AuthShell
        eyebrow="Merchant access"
        title="Sign in to get started"
        subtitle="Sign in with Discord or Google to submit or view your merchant application."
        footer={
          <p className="text-[12px] text-fg-subtle">
            Already approved with email &amp; password?{" "}
            <Link
              href="/merchant-login"
              className="text-fg-muted underline-offset-4 transition-colors hover:text-fg hover:underline"
            >
              Sign in
            </Link>
          </p>
        }
      >
        <div className="space-y-3">
          <GoogleAuthNotice status={params?.google} />
          <Button
            href="/api/auth/discord?next=%2Fsignup"
            variant="primary"
            size="md"
            className="w-full gap-2"
          >
            <DiscordIcon className="h-4 w-4" aria-hidden="true" />
            <span>Continue with Discord</span>
          </Button>
          {googleConfigured ? (
            <GoogleSignInButton
              href="/api/auth/google/start?returnTo=%2Fdashboard"
              showOfficialIcon={showOfficialGoogleIcon}
            />
          ) : null}
          <p className="text-center text-[11.5px] leading-relaxed text-fg-subtle">
            Requests require administrator approval before API keys or credentials are issued.
          </p>
          <AuthTermsNotice />
        </div>
      </AuthShell>
    );
  }

  const existingMerchant = await findMerchantByDiscordId(discordSession.discordId);
  if (existingMerchant) {
    const status = resolveMerchantStatus(existingMerchant);
    if (status === "approved") {
      redirect("/dashboard");
    }

    return (
      <div className="mx-auto w-full max-w-xl px-5 py-12 sm:px-6 sm:py-16">
        <MerchantStatusCard
          merchant={toMerchantView(existingMerchant)}
          whatsappLink={settings?.whatsappLink ?? ""}
          showDashboardLink
        />
      </div>
    );
  }

  return (
    <AuthShell
      eyebrow="Merchant request"
      title="Apply for merchant access"
      subtitle="Submit your store details and FamPay UPI ID. An administrator will review your request before issuing API keys."
      footer={
        <p className="text-[12px] text-fg-subtle">
          Already have an approved account?{" "}
          <Link
            href="/merchant-login"
            className="text-fg-muted underline-offset-4 transition-colors hover:text-fg hover:underline"
          >
            Sign in
          </Link>
        </p>
      }
    >
      <Suspense fallback={<Skeleton />}>
        <SignupForm discordUsername={discordSession.username} />
      </Suspense>
    </AuthShell>
  );
}

function Skeleton() {
  return (
    <div className="space-y-2.5" aria-hidden="true">
      <div className="skeleton h-10 w-full rounded-lg" />
      <div className="skeleton h-10 w-full rounded-lg" />
      <div className="skeleton h-10 w-full rounded-lg" />
      <div className="skeleton h-11 w-full rounded-xl" />
    </div>
  );
}
