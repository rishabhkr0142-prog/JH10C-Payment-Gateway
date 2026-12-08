import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Monospace pill used for eyebrows, labels and status chips.
 * Always uppercase, always tracked out — the Vercel "small label" look.
 */
export function Badge({
  children,
  className,
  tone = "line",
}: {
  children: ReactNode;
  className?: string;
  tone?: "line" | "solid" | "quiet";
}) {
  const tones = {
    line: "border border-line-strong bg-surface text-fg-muted",
    solid: "bg-accent text-on-accent",
    quiet: "border border-line bg-transparent text-fg-subtle",
  } as const;

  return (
    <span
      className={cn(
        "ds-pill inline-flex items-center gap-1.5 px-2.5 py-1 font-mono text-[10px] uppercase leading-none tracking-[0.16em]",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Pulsing dot — anchored to the eyebrow badges. */
export function LiveDot({ className }: { className?: string }) {
  return (
    <span className={cn("relative flex h-1.5 w-1.5", className)} aria-hidden="true">
      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-60 motion-reduce:animate-none" />
      <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-accent" />
    </span>
  );
}
