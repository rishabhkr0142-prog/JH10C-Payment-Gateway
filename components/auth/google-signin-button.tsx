"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Crops Google's official 40x40 icon tile down to 24x24 (removing tile padding/border)
 * via plain <img> so the file in `public/auth/google.svg` is never altered or traced.
 */
export function GoogleTileIcon() {
  return (
    <span className="relative inline-block h-6 w-6 shrink-0 overflow-hidden" aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/auth/google.svg"
        alt=""
        aria-hidden="true"
        width={40}
        height={40}
        className="pointer-events-none absolute -left-2 -top-2 h-10 w-10 max-w-none select-none"
      />
    </span>
  );
}

/**
 * Official-compliant "Continue with Google" button:
 * - 52px high (lg), rounded-xl, full width, white (#fff) surface, dark text, 1px neutral border.
 * - Renders `GoogleTileIcon` (`public/auth/google.svg`) ONLY when verified on disk;
 *   if absent, renders text only.
 * - Shows a subtle loading spinner state on click while redirecting.
 */
export function GoogleSignInButton({
  href = "/api/auth/google/start?returnTo=%2Fdashboard",
  label = "Continue with Google",
  showOfficialIcon = false,
  size = "default",
  className,
}: {
  href?: string;
  label?: string;
  showOfficialIcon?: boolean;
  size?: "default" | "lg";
  className?: string;
}) {
  const [navigating, setNavigating] = useState(false);

  useEffect(() => {
    const reset = () => setNavigating(false);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  return (
    <a
      href={href}
      aria-busy={navigating || undefined}
      onClick={(event) => {
        if (navigating) {
          event.preventDefault();
          return;
        }
        setNavigating(true);
      }}
      className={cn(
        "group relative inline-flex w-full items-center justify-center gap-3 rounded-xl border border-[#dadce0] bg-white px-5 font-semibold text-[#1f1f1f]",
        "shadow-[0_1px_2px_rgba(0,0,0,0.12)] transition-all duration-200",
        "hover:bg-[#f4f6f8] active:scale-[0.99]",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        size === "lg" ? "min-h-[52px] text-[14.5px]" : "min-h-11 text-[13.5px]",
        navigating && "pointer-events-none opacity-80",
        className,
      )}
    >
      {navigating ? (
        <ButtonSpinner className="h-[18px] w-[18px] text-[#3c4043]" />
      ) : showOfficialIcon ? (
        <GoogleTileIcon />
      ) : null}
      <span>{navigating ? "Redirecting to Google…" : label}</span>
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
  unavailable: {
    tone: "error",
    text: "Google sign-in is not configured yet. Please use Discord or contact the administrator.",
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
        "ds-input border px-3.5 py-2.5 text-[12.5px] leading-relaxed",
        entry.tone === "error"
          ? "border-line-strong bg-surface-hover text-fg"
          : "border-accent/40 bg-accent-soft text-fg",
      )}
    >
      {entry.text}
    </div>
  );
}

export function ButtonSpinner({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("animate-spin motion-reduce:animate-none", className)}
    >
      <circle
        cx="12"
        cy="12"
        r="9"
        stroke="currentColor"
        strokeOpacity="0.25"
        strokeWidth="2.5"
      />
      <path
        d="M21 12a9 9 0 0 0-9-9"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}
