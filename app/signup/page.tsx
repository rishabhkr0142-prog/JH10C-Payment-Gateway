import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthShell } from "@/components/merchant/auth-shell";
import { SignupForm } from "@/components/merchant/signup-form";
import Link from "next/link";

/**
 * /signup — merchant account creation.
 *
 * Middleware already bounces signed-in merchants to /dashboard, so this page
 * only renders for anonymous visitors.
 */
export const metadata: Metadata = {
  title: "Create a merchant account",
  description: "Start accepting UPI payments with automatic verification.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default function SignupPage() {
  return (
    <AuthShell
      eyebrow="Merchants only"
      title="Create a merchant account"
      subtitle="Set up your FamPay UPI ID and get an API key. Email-based payment matching is still being built — this stage gives you the account and credentials."
      footer={
        <p className="text-[12px] text-fg-subtle">
          Already have an account?{" "}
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
        <SignupForm />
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
