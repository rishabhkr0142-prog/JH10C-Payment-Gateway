import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Vertical rhythm container. Every section on the page uses this, which is why
 * spacing stays consistent between sections written weeks apart.
 */
export function Section({
  id,
  children,
  className,
  bleed = false,
}: {
  id?: string;
  children: ReactNode;
  className?: string;
  bleed?: boolean;
}) {
  return (
    <section
      id={id}
      className={cn("relative py-16 sm:py-24 lg:py-32", className)}
      aria-labelledby={id ? `${id}-heading` : undefined}
    >
      <div className={cn(!bleed && "mx-auto w-full max-w-6xl px-5 sm:px-6 lg:px-8")}>{children}</div>
    </section>
  );
}

/** Section header: eyebrow → title → optional lead paragraph. */export function SectionHeading({
  eyebrow,
  title,
  lead,
  id,
  align = "left",
  className,
}: {
  eyebrow?: string;
  title: ReactNode;
  lead?: ReactNode;
  id?: string;
  align?: "left" | "center";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-4",
        align === "center" && "items-center text-center",
        className,
      )}
    >
      {eyebrow ? (
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-fg-subtle">{eyebrow}</p>
      ) : null}
      <h2
        id={id ? `${id}-heading` : undefined}
        className="max-w-2xl text-balance text-3xl font-semibold leading-[1.08] tracking-[-0.04em] sm:text-4xl lg:text-[2.75rem]"
      >
        {title}
      </h2>
      {lead ? (
        <p className="max-w-xl text-pretty text-[15px] leading-relaxed text-fg-muted sm:text-base">
          {lead}
        </p>
      ) : null}
    </div>
  );
}
