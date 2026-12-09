import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Logo } from "@/components/ui/logo";
import { Badge } from "@/components/ui/badge";
import { ProviderButtons } from "@/components/auth/provider-buttons";
import { getAuthSession } from "@/lib/auth/guard";
import { sanitizeRelativeRedirect } from "@/lib/auth/token";

/**
 * /login — Discord-only authentication page.
 *
 * No email/password login exists. Owners are routed to `/admin` and standard
 * buyers are routed to `/dashboard` (or the safe relative `next` URL).
 */

export const metadata: Metadata = {
  title: "Sign in",
  description: "Login with Discord to buy and get your delivery in DMs.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const ERROR_MESSAGES: Record<string, { title: string; detail: string }> = {
  cancelled: {
    title: "Login was cancelled.",
    detail: "You declined or closed the Discord authorization screen. Click below whenever you are ready to try again.",
  },
  state_mismatch: {
    title: "Login session expired or didn't match.",
    detail: "Please start the Discord login flow again from this page. Avoid opening old login links or multiple tabs.",
  },
  discord_down: {
    title: "Discord could not be reached right now.",
    detail: "Discord's servers did not complete the sign-in request. Wait a few seconds and click Continue with Discord again.",
  },
  discord_unavailable: {
    title: "Discord login is not configured yet.",
    detail: "Ask the site owner to set DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, and DISCORD_REDIRECT_URI.",
  },
  rate_limited: {
    title: "Too many sign-in attempts.",
    detail: "Please wait a few minutes before trying to log in with Discord again.",
  },
  forbidden: {
    title: "This Discord account does not have owner access.",
    detail: "You are signed in as a buyer. Head to your dashboard, or switch to an owner Discord account.",
  },
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const params = await searchParams;
  const session = await getAuthSession();
  const safeNext = sanitizeRelativeRedirect(params.next);

  if (session) {
    if (session.role === "admin") {
      redirect(safeNext ?? "/admin");
    }
    if (params.error !== "forbidden") {
      redirect(safeNext && !safeNext.startsWith("/admin") ? safeNext : "/dashboard");
    }
  }

  const errorInfo = params.error ? ERROR_MESSAGES[params.error] ?? ERROR_MESSAGES.discord_down : null;

  return (
    <div
      data-design-scope="noir-mono"
      className="relative min-h-[calc(100dvh-4rem)] overflow-hidden bg-black text-white"
    >
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute inset-0 bg-grid mask-fade opacity-50" />
        <div className="absolute left-1/2 top-0 h-[420px] w-[720px] max-w-[130vw] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(255,255,255,0.09),transparent_70%)]" />
      </div>

      <div className="mx-auto flex w-full max-w-md flex-col px-5 py-14 sm:py-20">
        <div className="flex flex-col items-center text-center">
          <Logo size="lg" priority />
          <Badge tone="line" className="mt-5 border-white/20 bg-white/[0.04] text-neutral-300">
            Discord Authentication
          </Badge>
          <h1 className="mt-4 text-balance text-[1.8rem] font-semibold leading-tight tracking-[-0.035em] text-white sm:text-3xl">
            Sign in with Discord
          </h1>
          <p className="mt-2.5 max-w-sm text-[14px] leading-relaxed text-neutral-400">
            Login with Discord to buy and get your delivery in DMs.
          </p>
        </div>

        <div className="mt-8 rounded-2xl border border-white/15 bg-neutral-950/90 p-6 shadow-[0_20px_60px_-24px_rgba(255,255,255,0.12)] sm:p-7">
          {errorInfo ? (
            <div
              role="alert"
              className="mb-5 rounded-xl border border-white/25 bg-white/[0.06] px-4 py-3 text-left"
            >
              <p className="text-[13px] font-semibold text-white">{errorInfo.title}</p>
              <p className="mt-1 text-[12px] leading-relaxed text-neutral-300">{errorInfo.detail}</p>
            </div>
          ) : null}

          <Suspense fallback={<ButtonSkeleton />}>
            <ProviderButtons />
          </Suspense>

          {session && params.error === "forbidden" ? (
            <div className="mt-4 text-center">
              <Link
                href="/dashboard"
                className="text-[12.5px] font-medium text-neutral-300 underline-offset-4 hover:text-white hover:underline"
              >
                Go to your buyer dashboard →
              </Link>
            </div>
          ) : null}

          <p className="mt-5 text-center text-[11.5px] leading-relaxed text-neutral-500">
            We only request your public Discord profile (<span className="font-mono text-neutral-300">identify</span>)
            — never your email or password.
          </p>
        </div>

        <p className="mt-6 text-center text-[11.5px] leading-relaxed text-neutral-500">
          <Link href="/" className="underline-offset-4 transition-colors hover:text-white hover:underline">
            ← Back to store
          </Link>
        </p>
      </div>
    </div>
  );
}

function ButtonSkeleton() {
  return <div className="skeleton h-12 w-full rounded-xl" aria-hidden="true" />;
}
