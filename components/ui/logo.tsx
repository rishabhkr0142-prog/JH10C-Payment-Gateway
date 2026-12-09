import Image from "next/image";
import Link from "next/link";
import { BRAND } from "@/lib/brand";
import { cn } from "@/lib/utils";

const SIZE_CLASSES = {
  sm: "h-6 w-auto",
  md: "h-7 w-auto sm:h-8",
  lg: "h-10 w-auto sm:h-11",
} as const;

const WRAPPER_CLASSES = {
  sm: "px-1.5 py-0.5 rounded-md",
  md: "px-2 py-1 rounded-lg",
  lg: "px-2.5 py-1.5 rounded-xl",
} as const;

/**
 * Brand wordmark rendered using `next/image`.
 *
 * The logo artwork itself already includes the full wordmark, so no duplicate
 * text is placed alongside the image.
 */
export function Logo({
  siteName = BRAND.name,
  className,
  href = "/",
  size = "md",
  asLink = true,
  priority = false,
}: {
  siteName?: string;
  className?: string;
  href?: string;
  size?: keyof typeof SIZE_CLASSES;
  asLink?: boolean;
  priority?: boolean;
}) {
  const label = siteName.trim() || BRAND.name;

  const badge = (
    <span
      className={cn(
        "inline-flex items-center justify-center overflow-hidden border border-line bg-black transition-opacity duration-200 group-hover:opacity-90",
        WRAPPER_CLASSES[size],
      )}
    >
      <Image
        src={BRAND.logoPath}
        alt={BRAND.logoAlt}
        width={BRAND.logoWidth}
        height={BRAND.logoHeight}
        priority={priority}
        className={cn("block object-contain", SIZE_CLASSES[size])}
      />
    </span>
  );

  if (!asLink) {
    return (
      <span className={cn("inline-flex items-center", className)} aria-label={label}>
        {badge}
      </span>
    );
  }

  return (
    <Link
      href={href}
      className={cn(
        "group inline-flex items-center rounded-lg focus-visible:outline-offset-4",
        className,
      )}
      aria-label={`${label} — home`}
    >
      {badge}
    </Link>
  );
}
