import type { SVGProps } from "react";
import type { FeatureIcon } from "@/lib/types";

/**
 * Inline icon set. 1.5px strokes, 24px grid, `currentColor`.
 * Inline SVG avoids an icon-font request and keeps icons crisp at any size.
 */

type IconProps = SVGProps<SVGSVGElement>;

function Base({ children, ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export const BoltIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M13 2 4.5 13.5H11L10 22l8.5-11.5H12L13 2Z" />
  </Base>
);

export const VerifyIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M12 2.5 4.5 5.5v6c0 4.3 3.1 8.2 7.5 10 4.4-1.8 7.5-5.7 7.5-10v-6L12 2.5Z" />
    <path d="m8.8 12 2.2 2.2 4.2-4.4" />
  </Base>
);

export const ShieldIcon = (p: IconProps) => (
  <Base {...p}>
    <rect x="4" y="10" width="16" height="11" rx="2.5" />
    <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    <circle cx="12" cy="15.5" r="1.2" fill="currentColor" stroke="none" />
  </Base>
);

export const DiscordIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M8.5 6.5A14 14 0 0 1 12 6a14 14 0 0 1 3.5.5" />
    <path d="M7 18c-1.8-.8-3.2-2-4-3.4.6-4.4 2.2-8 4.5-10.6" />
    <path d="M17 18c1.8-.8 3.2-2 4-3.4-.6-4.4-2.2-8-4.5-10.6" />
    <path d="M9.5 15.5s.8 1 2.5 1 2.5-1 2.5-1" />
    <circle cx="9.2" cy="12" r="1" fill="currentColor" stroke="none" />
    <circle cx="14.8" cy="12" r="1" fill="currentColor" stroke="none" />
  </Base>
);

export const PercentIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M19 5 5 19" />
    <circle cx="7.5" cy="7.5" r="2.5" />
    <circle cx="16.5" cy="16.5" r="2.5" />
  </Base>
);

export const SupportIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M4 13a8 8 0 0 1 16 0" />
    <rect x="2.5" y="13" width="4" height="6" rx="2" />
    <rect x="17.5" y="13" width="4" height="6" rx="2" />
    <path d="M20 19v1a2 2 0 0 1-2 2h-3" />
  </Base>
);

export const ArrowRightIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Base>
);

export const ChevronDownIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="m6 9 6 6 6-6" />
  </Base>
);

export const CheckIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="m5 12.5 4.5 4.5L19 6.5" />
  </Base>
);

export const WhatsAppIcon = (p: IconProps) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...p}>
    <path d="M12.04 2C6.6 2 2.2 6.4 2.2 11.84c0 1.86.5 3.6 1.4 5.1L2 22l5.2-1.55a9.8 9.8 0 0 0 4.84 1.27h.01c5.43 0 9.84-4.4 9.84-9.84C21.89 6.4 17.47 2 12.04 2Zm5.77 13.9c-.24.68-1.4 1.3-1.95 1.35-.5.05-.97.24-3.28-.68-2.76-1.1-4.5-3.94-4.63-4.12-.13-.18-1.1-1.48-1.1-2.82 0-1.34.7-2 .95-2.27.24-.27.53-.34.71-.34.18 0 .36 0 .52.01.17.01.4-.06.62.47.24.56.8 1.94.87 2.08.07.14.11.3.02.48-.09.18-.14.3-.27.45-.14.16-.29.35-.41.47-.14.13-.28.28-.12.55.16.27.7 1.16 1.51 1.88 1.04.93 1.91 1.22 2.18 1.36.27.14.43.12.59-.07.16-.18.68-.79.86-1.06.18-.27.36-.22.6-.13.25.09 1.56.74 1.83.87.27.14.45.2.51.32.07.11.07.66-.17 1.34Z" />
  </svg>
);

/** Resolves the DB string `icon` field to a component. */
export const FEATURE_ICONS: Record<FeatureIcon, (p: IconProps) => React.JSX.Element> = {
  bolt: BoltIcon,
  verify: VerifyIcon,
  shield: ShieldIcon,
  discord: DiscordIcon,
  percent: PercentIcon,
  support: SupportIcon,
};

export function FeatureGlyph({ icon, ...props }: IconProps & { icon: FeatureIcon }) {
  const Component = FEATURE_ICONS[icon] ?? BoltIcon;
  return <Component {...props} />;
}
