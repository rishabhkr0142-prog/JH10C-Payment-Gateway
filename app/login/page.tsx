import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import {
  AuthTermsNotice,
  GoogleSignInButton,
} from "@/components/auth/google-signin-button";
import { ProviderButtons } from "@/components/auth/provider-buttons";
import { Badge } from "@/components/ui/badge";
import { Logo } from "@/components/ui/logo";
import { WhatsAppSupportLink } from "@/components/ui/whatsapp-support-link";
import { getAuthSession } from "@/lib/auth/guard";
import { isGoogleOAuthConfigured } from "@/lib/auth/google";
import { hasOfficialGoogleSvg } from "@/lib/auth/google-assets";
import { getMerchantSession } from "@/lib/auth/merchant-guard";
import { sanitizeRelativeRedirect } from "@/lib/auth/token";
import { BRAND } from "@/lib/brand";
import { findMerchantById, isSessionVersionValid } from "@/lib/models/merchants";
import { buildErrorSupportMessage, DEFAULT_SUPPORT_MESSAGE } from "@/lib/support";
import { hasOfficialWhatsAppSvg } from "@/lib/support-assets";

/**
 * /login — Unified merchant & owner sign-in page (Discord OAuth2 + Google OIDC).
 *
 * Theme-token driven so every active preset preserves readable contrast and
 * glass depth without locking the page to a single color palette.
 */

export const metadata: Metadata = {
  title: "Sign in",
  description: `Sign in to ${BRAND.name} with Discord or Google to access your merchant gateway.`,
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const ERROR_MESSAGES: Record<string, { title: string; detail: string }> = {
  access_denied: {
    title: "Sign-in was cancelled.",
    detail: "You declined or closed the authorization prompt. Try again whenever you are ready.",
  },
  cancelled: {
    title: "Sign-in was cancelled.",
    detail: "You closed or cancelled authorization. Click a sign-in button below to try again.",
  },
  state_mismatch: {
    title: "Sign-in session expired or did not match.",
    detail: "Please start again from this page and avoid opening stale sign-in links or extra tabs.",
  },
  discord_down: {
    title: "Discord could not be reached right now.",
    detail: "Discord did not complete the request. Wait a few seconds and try again.",
  },
  discord_unavailable: {
    title: "Discord sign-in is not configured yet.",
    detail: "Contact the site administrator or try another sign-in option below.",
  },
  google_unavailable: {
    title: "Google sign-in is not configured yet.",
    detail: "Ask the administrator to set Google OAuth credentials, or continue with Discord.",
  },
  google_unverified: {
    title: "Google email is not verified.",
    detail: "Verify your email address on Google before signing in.",
  },
  google_error: {
    title: "Google sign-in could not be completed.",
    detail: "Please wait a moment and try signing in again.",
  },
  rate_limited: {
    title: "Too many sign-in attempts.",
    detail: "Please wait a few minutes before trying again.",
  },
  forbidden: {
    title: "This account does not have admin access.",
    detail: "You are signed in as a standard member. Open your dashboard or switch accounts.",
  },
  banned: {
    title: "This account is banned.",
    detail: "This account is banned. Contact support.",
  },
};

function resolveLoginError(params: { error?: string; google?: string }) {
  if (params.error) {
    return ERROR_MESSAGES[params.error] ?? ERROR_MESSAGES.discord_down;
  }
  if (params.google) {
    if (params.google === "cancelled") return ERROR_MESSAGES.access_denied;
    if (params.google === "unverified") return ERROR_MESSAGES.google_unverified;
    if (params.google === "unavailable") return ERROR_MESSAGES.google_unavailable;
    return ERROR_MESSAGES.google_error;
  }
  return null;
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string; google?: string }>;
}) {
  const [params, discordSession, merchantSession] = await Promise.all([
    searchParams,
    getAuthSession(),
    getMerchantSession(),
  ]);

  const safeNext = sanitizeRelativeRedirect(params.next);

  if (discordSession) {
    if (discordSession.role === "admin") {
      redirect(safeNext ?? "/admin");
    }
    if (params.error !== "forbidden" && params.error !== "banned") {
      redirect(safeNext && !safeNext.startsWith("/admin") ? safeNext : "/dashboard");
    }
  }

  if (merchantSession && params.error !== "forbidden" && params.error !== "banned") {
    const merchant = await findMerchantById(merchantSession.merchantId);
    if (merchant && isSessionVersionValid(merchant, merchantSession.sv)) {
      redirect(safeNext && !safeNext.startsWith("/admin") ? safeNext : "/dashboard");
    }
  }

  const googleConfigured = isGoogleOAuthConfigured();
  const showOfficialGoogleIcon = googleConfigured ? hasOfficialGoogleSvg() : false;
  const showOfficialWhatsAppIcon = hasOfficialWhatsAppSvg();
  const errorInfo = resolveLoginError(params);

  return (
    <div className="relative flex min-h-[calc(100dvh-4rem)] items-center justify-center overflow-hidden bg-ink px-4 py-10 text-fg sm:px-6 sm:py-16">
      {/* Subtle atmospheric glow respecting theme accent tokens */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
        <div className="bg-grid mask-fade absolute inset-0 opacity-45" />
        <div className="bg-spotlight absolute inset-0 opacity-90" />
      </div>

      <div className="w-full max-w-[420px] animate-[fade-up_0.45s_var(--ease-out-expo)_both] motion-reduce:animate-none">
        <div className="rounded-2xl border border-line-strong bg-ink-raised/85 p-6 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.08),0_24px_64px_-24px_rgba(0,0,0,0.65)] backdrop-blur-xl sm:p-8">
          <div className="flex flex-col items-center text-center">
            <Logo size="lg" priority asLink={false} />
            <Badge tone="line" className="mt-5">
              MERCHANT ACCESS
            </Badge>
            <h1 className="mt-4 text-balance text-[1.6rem] font-semibold leading-tight tracking-[-0.03em] text-fg sm:text-[1.8rem]">
              Sign in to {BRAND.name}
            </h1>
            <p className="mt-2.5 text-pretty text-[13.5px] leading-relaxed text-fg-muted">
              Accept UPI payments on your website. New here? Signing in creates your merchant request.
            </p>
          </div>

          <div className="mt-7 space-y-3">
            {errorInfo ? (
              <div
                role="alert"
                className="rounded-xl border border-line-strong bg-surface-hover px-4 py-3 text-left"
              >
                <p className="text-[13px] font-semibold text-fg">{errorInfo.title}</p>
                <p className="mt-1 text-[12px] leading-relaxed text-fg-muted">{errorInfo.detail}</p>
                <div className="mt-2">
                  <WhatsAppSupportLink
                    message={buildErrorSupportMessage(errorInfo.title)}
                    variant="inline"
                    showOfficialIcon={showOfficialWhatsAppIcon}
                  />
                </div>
              </div>
            ) : null}

            <Suspense fallback={<ButtonSkeleton />}>
              <ProviderButtons size="lg" />
            </Suspense>

            {googleConfigured ? (
              <GoogleSignInButton
                href="/api/auth/google/start?returnTo=%2Fdashboard"
                showOfficialIcon={showOfficialGoogleIcon}
                size="lg"
              />
            ) : null}
          </div>

          {discordSession && params.error === "forbidden" ? (
            <div className="mt-4 text-center">
              <Link
                href="/dashboard"
                className="text-[12.5px] font-medium text-fg-muted underline-offset-4 hover:text-fg hover:underline"
              >
                Go to your dashboard →
              </Link>
            </div>
          ) : null}

          <div className="mt-6 space-y-2 border-t border-line pt-5 text-center text-[11.5px] leading-relaxed text-fg-subtle">
            <p>Discord: we read only your public profile.</p>
            {googleConfigured ? <p>Google: we read only your name and verified email.</p> : null}
            <p>Requests need administrator approval before API keys are issued.</p>
            <AuthTermsNotice className="pt-1" />
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-4 text-[12px] text-fg-subtle">
          <Link href="/" className="underline-offset-4 transition-colors hover:text-fg hover:underline">
            ← Back to {BRAND.name}
          </Link>
          <span aria-hidden="true">·</span>
          <WhatsAppSupportLink
            message={DEFAULT_SUPPORT_MESSAGE}
            variant="inline"
            showOfficialIcon={showOfficialWhatsAppIcon}
          />
        </div>
      </div>
    </div>
  );
}

function ButtonSkeleton() {
  return <div className="skeleton h-[52px] w-full rounded-xl" aria-hidden="true" />;
}
