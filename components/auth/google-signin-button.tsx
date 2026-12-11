import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * Monochrome-compatible "Continue with Google" trigger.
 * - Uses `public/auth/google.svg` ONLY when `showOfficialIcon` is true (verified on disk).
 * - Otherwise shows a neutral generic user-circle outline icon + text, never drawing Google's logo.
 * - Minimum 44px touch target, readable across all 5 theme presets.
 */
export function GoogleSignInButton({
  href = "/api/auth/google/start?returnTo=%2Fdashboard",
  label = "Continue with Google",
  showOfficialIcon = false,
  className,
}: {
  href?: string;
  label?: string;
  showOfficialIcon?: boolean;
  className?: string;
}) {
  return (
    <a
      href={href}
      className={cn(
        "inline-flex min-h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-line-strong bg-surface px-4 py-2.5 text-[13.5px] font-medium text-fg",
        "transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        className,
      )}
    >
      {showOfficialIcon ? (
        <img
          src="/auth/google.svg"
          alt=""
          width={18}
          height={18}
          aria-hidden="true"
          className="h-[18px] w-[18px] shrink-0"
        />
      ) : (
        <GenericAccountIcon className="h-4 w-4 shrink-0 text-fg-muted" />
      )}
      <span>{label}</span>
    </a>
  );
}

export function AuthTermsNotice({ className }: { className?: string }) {
  return (
    <p className={cn("text-center text-[11.5px] leading-relaxed text-fg-subtle", className)}>
      By continuing you agree to the{" "}
      <Link href="/terms" className="text-fg-muted underline underline-offset-4 hover:text-fg">
        Terms
      </Link>{" "}
      and{" "}
      <Link href="/privacy" className="text-fg-muted underline underline-offset-4 hover:text-fg">
        Privacy Policy
      </Link>
      .
    </p>
  );
}

const GOOGLE_STATUS_MESSAGES: Record<string, { tone: "info" | "error"; text: string }> = {
  cancelled: {
    tone: "info",
    text: "Google sign-in was cancelled. You can try again whenever you are ready.",
  },
  unverified: {
    tone: "error",
    text: "Your Google email address must be verified before signing in.",
  },
  link_conflict: {
    tone: "error",
    text: "That Google account could not be linked to this profile.",
  },
  linked: {
    tone: "info",
    text: "Google account connected to your merchant profile.",
  },
  error: {
    tone: "error",
    text: "We could not complete Google sign-in right now. Please try again.",
  },
};

export function GoogleAuthNotice({ status }: { status?: string | null }) {
  if (!status) return null;
  const entry = GOOGLE_STATUS_MESSAGES[status] ?? GOOGLE_STATUS_MESSAGES.error;

  return (
    <div
      role={entry.tone === "error" ? "alert" : "status"}
      className={cn(
        "ds-input border px-3 py-2 text-[12px] leading-relaxed",
        entry.tone === "error"
          ? "border-line-strong bg-surface-hover text-fg"
          : "border-accent/40 bg-accent-soft text-fg",
      )}
    >
      {entry.text}
    </div>
  );
}

function GenericAccountIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="9.5" r="2.75" />
      <path d="M6.8 18.2a6.2 6.2 0 0 1 10.4 0" />
    </svg>
  );
}
