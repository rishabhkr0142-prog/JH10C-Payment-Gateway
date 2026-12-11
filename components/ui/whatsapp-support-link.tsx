import { buildWhatsAppLink } from "@/lib/support";
import { cn } from "@/lib/utils";

type SupportVariant = "primary" | "secondary" | "ghost" | "inline" | "chip";

const VARIANT_CLASSES: Record<SupportVariant, string> = {
  primary:
    "ds-btn inline-flex min-h-11 items-center justify-center gap-2 bg-accent px-4 py-2 text-[13.5px] font-medium text-on-accent transition-colors hover:bg-accent-hover",
  secondary:
    "ds-btn inline-flex min-h-11 items-center justify-center gap-2 border border-line-strong bg-surface px-4 py-2 text-[13px] font-medium text-fg transition-colors hover:bg-surface-hover",
  ghost:
    "ds-btn inline-flex min-h-11 sm:min-h-9 items-center justify-center gap-1.5 border border-line px-3 py-1.5 text-[12px] font-medium text-fg-muted transition-colors hover:border-line-strong hover:bg-surface-hover hover:text-fg",
  inline:
    "inline-flex min-h-11 sm:min-h-0 items-center justify-center gap-1.5 text-[12px] font-medium text-accent-fg underline underline-offset-4 transition-colors hover:text-fg",
  chip:
    "inline-flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-lg border border-line text-fg-subtle transition-colors hover:border-line-strong hover:text-fg",
};

/**
 * Shared external WhatsApp support link using the centralized `buildWhatsAppLink`.
 * - Plain `<a target="_blank" rel="noopener noreferrer">`
 * - Shows `public/brand/whatsapp.svg` only if `showOfficialIcon` is passed true;
 *   otherwise renders a generic neutral chat-bubble icon + text.
 * - Accessible across all 5 theme presets with visible focus ring & 44px mobile touch target.
 */
export function WhatsAppSupportLink({
  message,
  label = "WhatsApp support",
  variant = "secondary",
  iconOnly = false,
  showOfficialIcon = false,
  ariaLabel,
  className,
}: {
  message: string;
  label?: string;
  variant?: SupportVariant;
  iconOnly?: boolean;
  showOfficialIcon?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  const href = buildWhatsAppLink(message);

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={ariaLabel ?? (iconOnly ? label : undefined)}
      title={iconOnly ? label : undefined}
      className={cn(
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        VARIANT_CLASSES[variant],
        className,
      )}
    >
      {showOfficialIcon ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src="/brand/whatsapp.svg"
          alt=""
          aria-hidden="true"
          width={16}
          height={16}
          className="h-4 w-4 shrink-0"
        />
      ) : (
        <GenericChatIcon className="h-4 w-4 shrink-0" />
      )}
      {iconOnly ? null : <span>{label}</span>}
    </a>
  );
}

function GenericChatIcon({ className }: { className?: string }) {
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
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z" />
    </svg>
  );
}
