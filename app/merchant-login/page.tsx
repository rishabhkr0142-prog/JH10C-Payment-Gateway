import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { AuthShell } from "@/components/merchant/auth-shell";
import { LoginForm } from "@/components/merchant/login-form";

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

export default function MerchantLoginPage() {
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
      <Suspense fallback={<Skeleton />}>
        <LoginForm />
      </Suspense>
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
