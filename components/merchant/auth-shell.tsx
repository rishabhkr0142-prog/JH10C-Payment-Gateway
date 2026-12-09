import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/ui/logo";
import { Badge } from "@/components/ui/badge";

/**
 * Shared shell for /signup and /merchant-login.
 *
 * Reuses the marketing chrome: same grid + halo background, same logo, same
 * black/white palette. Keeps the gateway looking like the same product.
 */
export function AuthShell({
  eyebrow,
  title,
  subtitle,
  children,
  footer,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="relative min-h-[calc(100dvh-4rem)] overflow-hidden">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute inset-0 bg-grid mask-fade opacity-50" />
        <div className="ds-halo-primary absolute left-1/2 top-0 h-[420px] w-[720px] max-w-[130vw] -translate-x-1/2 rounded-full" />
      </div>

      <div className="mx-auto flex w-full max-w-md flex-col px-5 py-10 sm:py-14">
        <div className="flex flex-col items-center text-center">
          <Logo size="lg" priority />
          <Badge tone="line" className="mt-5">
            {eyebrow}
          </Badge>
          <h1 className="mt-4 text-balance text-[1.7rem] font-semibold leading-tight tracking-[-0.035em] sm:text-3xl">
            {title}
          </h1>
          <p className="mt-2 max-w-sm text-[13.5px] leading-relaxed text-fg-muted">{subtitle}</p>
        </div>

        <div className="card mt-7 p-5 sm:p-6">{children}</div>

        {footer ? <div className="mt-6 text-center">{footer}</div> : null}

        <p className="mt-4 text-center text-[11px] leading-relaxed text-fg-subtle">
          <Link href="/" className="underline-offset-4 transition-colors hover:text-fg hover:underline">
            ← Back to store
          </Link>
        </p>
      </div>
    </div>
  );
}
