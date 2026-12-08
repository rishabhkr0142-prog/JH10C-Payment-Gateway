import { cn } from "@/lib/utils";

/**
 * Full wordmark: a bordered square glyph + monospace "JH10C".
 * The glyph is pure CSS so there is no image request above the fold.
 */
export function Logo({
  siteName = "JH10C",
  className,
  href = "/",
}: {
  siteName?: string;
  className?: string;
  href?: string;
}) {
  return (
    <a
      href={href}
      className={cn(
        "group inline-flex items-center gap-2.5 rounded-lg focus-visible:outline-offset-4",
        className,
      )}
      aria-label={`${siteName} — home`}
    >
      <span
        aria-hidden="true"
        className="ds-btn grid h-7 w-7 place-items-center border border-line-strong bg-accent text-on-accent transition-colors duration-300 group-hover:bg-accent-hover"
      >
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" aria-hidden="true">
          <path
            d="M4 4v5.5a2.5 2.5 0 0 0 5 0V4"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="square"
          />
          <path d="M11.5 4v8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" />
        </svg>
      </span>
      <span className="font-mono text-[15px] font-medium tracking-[-0.02em] text-fg">
        {siteName}
      </span>
    </a>
  );
}
