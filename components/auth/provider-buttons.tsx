"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ButtonSpinner } from "@/components/auth/google-signin-button";
import { ACTIVE_OAUTH_PROVIDERS } from "@/lib/auth/providers";
import { cn } from "@/lib/utils";

/**
 * Renders enabled OAuth login buttons (Discord).
 * Equal 52px geometry matching GoogleSignInButton with immediate loading spinner on click.
 */
export function ProviderButtons({ size = "lg" }: { size?: "default" | "lg" }) {
  const params = useSearchParams();
  const nextRaw = params.get("next");
  const safeNext =
    nextRaw && nextRaw.startsWith("/") && !nextRaw.startsWith("//") && !nextRaw.startsWith("/\\")
      ? nextRaw
      : null;

  const [loadingId, setLoadingId] = useState<string | null>(null);

  useEffect(() => {
    const reset = () => setLoadingId(null);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  return (
    <div className="space-y-3">
      {ACTIVE_OAUTH_PROVIDERS.map((provider) => {
        const Icon = provider.icon;
        const isPending = loadingId === provider.id;
        const href = safeNext
          ? `${provider.href}?next=${encodeURIComponent(safeNext)}`
          : provider.href;

        return (
          <a
            key={provider.id}
            href={href}
            aria-busy={isPending || undefined}
            onClick={(event) => {
              if (loadingId !== null) {
                event.preventDefault();
                return;
              }
              setLoadingId(provider.id);
            }}
            className={cn(
              "group flex w-full items-center justify-center gap-3 rounded-xl border border-accent/30 bg-accent px-5 font-semibold text-on-accent",
              "shadow-[0_1px_2px_rgba(0,0,0,0.2)] transition-all duration-200",
              "hover:bg-accent-hover active:scale-[0.99]",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              size === "lg" ? "min-h-[52px] text-[14.5px]" : "min-h-11 text-[13.5px]",
              loadingId !== null && "pointer-events-none opacity-80",
            )}
          >
            {isPending ? (
              <ButtonSpinner className="h-[18px] w-[18px]" />
            ) : (
              <Icon className="h-5 w-5 shrink-0" />
            )}
            <span>{isPending ? `Redirecting to ${provider.label}…` : `Continue with ${provider.label}`}</span>
          </a>
        );
      })}
    </div>
  );
}
