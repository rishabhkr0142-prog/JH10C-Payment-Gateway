import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * One button, four variants, two sizes.
 * - `primary` is the single white CTA per screen.
 * - `glow` adds the animated conic border (used once, on the hero CTA).
 * - `secondary` is a bordered ghost.
 * - `ghost` is text-only.
 *
 * Renders `<Link>` when `href` is present, `<button>` otherwise. Both keep the
 * same visual contract, so swapping one for the other never shifts layout.
 */

type Variant = "primary" | "secondary" | "ghost" | "glow";
type Size = "sm" | "md" | "lg";

const base =
  "ds-btn group relative inline-flex select-none items-center justify-center gap-2 font-medium transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] disabled:pointer-events-none disabled:opacity-50";

const variants: Record<Variant, string> = {
  primary:
    "ds-btn-primary bg-accent text-on-accent hover:bg-accent-hover hover:-translate-y-0.5",
  secondary:
    "border border-line-strong bg-surface text-fg hover:border-fg-subtle hover:bg-surface-hover hover:-translate-y-0.5",
  ghost: "text-fg-muted hover:text-fg hover:bg-surface-hover",
  glow: "cta-glow border border-line-strong bg-ink-raised text-fg hover:bg-accent hover:text-on-accent hover:border-accent",
};

const sizes: Record<Size, string> = {
  sm: "h-9 px-3.5 text-[13px]",
  md: "h-11 px-5 text-sm",
  lg: "h-12 px-6 text-[15px] sm:h-13 sm:px-7",
};

interface CommonProps {
  variant?: Variant;
  size?: Size;
  className?: string;
  children: ReactNode;
}

type ButtonProps = CommonProps & ComponentProps<"button"> & { href?: undefined };
type AnchorProps = CommonProps & { href: string; target?: string; rel?: string; prefetch?: boolean };

export function Button(props: ButtonProps | AnchorProps) {
  const { variant = "primary", size = "md", className, children, ...rest } = props;
  const classes = cn(base, variants[variant], sizes[size], className);

  if ("href" in props && typeof props.href === "string") {
    const { href, target, rel, prefetch, ...anchorRest } = rest as AnchorProps;
    const external = /^https?:|^mailto:/.test(href);

    if (external) {
      return (
        <a
          href={href}
          target={target ?? "_blank"}
          rel={rel ?? "noopener noreferrer"}
          className={classes}
        >
          {children}
        </a>
      );
    }

    return (
      <Link href={href} className={classes} prefetch={prefetch} {...anchorRest}>
        {children}
      </Link>
    );
  }

  return (
    <button className={classes} {...(rest as ComponentProps<"button">)}>
      {children}
    </button>
  );
}
