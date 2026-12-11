import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import {
  AuthTermsNotice,
  GoogleAuthNotice,
  GoogleSignInButton,
} from "@/components/auth/google-signin-button";
import { AuthShell } from "@/components/merchant/auth-shell";
import { LoginForm } from "@/components/merchant/login-form";
import { isGoogleOAuthConfigured } from "@/lib/auth/google";
import { hasOfficialGoogleSvg } from "@/lib/auth/google-assets";

/**
 * /merchant-login — SEPARATE from /login on purpose.
 *
 * /login          → store buyers + owners via Discord OAuth2 (`jh10c_session`)
 * /merchant-login → payment-gateway merchants, `upg_merchant` cookie
 *
 * Keeping them apart means no cookie can be silently upgraded from one audience
 * to the other, and the admin sign-in page keeps working exactly as before.
 */

export const metadata: Metadata = {
  title: "Merchant sign in",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function MerchantLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ google?: string }>;
}) {
  const params = await searchParams;
  const googleConfigured = isGoogleOAuthConfigured();
  const showOfficialGoogleIcon = googleConfigured ? hasOfficialGoogleSvg() : false;

  return (
    <AuthShell
      eyebrow="Merchant portal"
      title="Sign in to your dashboard"
      subtitle="Manage orders, unmatched payments, webhooks and your API key."
      footer={
        <p className="text-[12px] text-fg-subtle">
          New here?{" "}
          <Link
            href="/signup"
            className="text-fg-muted underline-offset-4 transition-colors hover:text-fg hover:underline"
          >
            Create a merchant account
          </Link>
        </p>
      }
    >
      <div className="space-y-4">
        <GoogleAuthNotice status={params?.google} />

        {googleConfigured ? (
          <>
            <GoogleSignInButton
              href="/api/auth/google/start?returnTo=%2Fdashboard"
              showOfficialIcon={showOfficialGoogleIcon}
            />
            <div className="flex items-center gap-3 text-[11px] font-mono uppercase tracking-[0.14em] text-fg-subtle">
              <span className="h-px flex-1 bg-line" aria-hidden="true" />
              <span>or email</span>
              <span className="h-px flex-1 bg-line" aria-hidden="true" />
            </div>
          </>
        ) : null}

        <Suspense fallback={<Skeleton />}>
          <LoginForm />
        </Suspense>

        <AuthTermsNotice />
      </div>
    </AuthShell>
  );
}

function Skeleton() {
  return (
    <div className="space-y-2.5" aria-hidden="true">
      <div className="skeleton h-10 w-full rounded-lg" />
      <div className="skeleton h-10 w-full rounded-lg" />
      <div className="skeleton h-11 w-full rounded-xl" />
    </div>
  );
}
