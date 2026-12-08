"use client";

import { useSearchParams } from "next/navigation";
import { ACTIVE_OAUTH_PROVIDERS } from "@/lib/auth/providers";
import { cn } from "@/lib/utils";

/**
 * Renders enabled OAuth login buttons (Discord only).
 * Uses a full-page navigation anchor (`<a href="/api/auth/discord">`) so the
 * browser follows the server-side redirect to Discord cleanly with cookies intact.
 */
export function ProviderButtons() {
  const params = useSearchParams();
  const nextRaw = params.get("next");
  const safeNext =
    nextRaw && nextRaw.startsWith("/") && !nextRaw.startsWith("//") && !nextRaw.startsWith("/\\")
      ? nextRaw
      : null;

  return (
    <div className="space-y-3">
      {ACTIVE_OAUTH_PROVIDERS.map((provider) => {
        const Icon = provider.icon;
        const href = safeNext
          ? `${provider.href}?next=${encodeURIComponent(safeNext)}`
          : provider.href;

        return (
          <a
            key={provider.id}
            href={href}
            className={cn(
              "group flex min-h-12 w-full items-center justify-center gap-3 rounded-xl border border-white/15 bg-white px-5 py-3 text-sm font-semibold text-black",
              "transition-all duration-200 hover:-translate-y-0.5 hover:bg-neutral-200 hover:shadow-[0_8px_30px_-8px_rgba(255,255,255,0.35)]",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white",
            )}
          >
            <Icon className="h-5 w-5 shrink-0" />
            <span>Continue with {provider.label}</span>
          </a>
        );
      })}
    </div>
  );
}
