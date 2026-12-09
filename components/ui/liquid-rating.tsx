"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { applyRatingKeyDown, getRatingMotionClasses } from "@/lib/ui/liquid-rating-state";
import { cn } from "@/lib/utils";

const STAR_PATH =
  "M12 2.4l2.92 5.91 6.53.95-4.72 4.6 1.11 6.5L12 17.28 6.16 20.36l1.11-6.5-4.72-4.6 6.53-.95L12 2.4z";

function usePrefersReducedMotion(override?: boolean): boolean {
  const [reduced, setReduced] = useState(Boolean(override));

  useEffect(() => {
    if (override !== undefined) {
      setReduced(override);
      return;
    }
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [override]);

  return reduced;
}

/**
 * 5-star liquid-glass rating picker with SVG liquid wave fill, accessible
 * `role="radiogroup"` semantics, and full arrow / Home / End keyboard navigation.
 */
export function LiquidRating({
  value,
  onChange,
  disabled = false,
  label = "Rating",
  reducedMotion: reducedMotionOverride,
}: {
  value: number;
  onChange: (nextRating: number) => void;
  disabled?: boolean;
  label?: string;
  reducedMotion?: boolean;
}) {
  const reducedMotion = usePrefersReducedMotion(reducedMotionOverride);
  const clipPrefix = useId().replace(/:/g, "");
  const [hovered, setHovered] = useState<number | null>(null);
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const displayLevel = hovered ?? value;
  const activeTarget = value >= 1 && value <= 5 ? value : 1;

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (disabled) return;
    const { nextValue, focusValue, handled } = applyRatingKeyDown(value, event.key, 5);
    if (!handled) return;
    event.preventDefault();
    if (nextValue !== null) {
      onChange(nextValue);
    }
    if (focusValue !== null) {
      buttonRefs.current[focusValue - 1]?.focus();
    }
  }

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex items-center gap-1.5"
      onMouseLeave={() => setHovered(null)}
    >
      {[1, 2, 3, 4, 5].map((star, index) => {
        const active = displayLevel >= star;
        const selected = value === star;
        const motion = getRatingMotionClasses(active, reducedMotion);
        const clipId = `${clipPrefix}-star-${star}`;

        return (
          <button
            key={star}
            ref={(el) => {
              buttonRefs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={`${star} out of 5 stars`}
            tabIndex={selected || (!value && star === activeTarget) ? 0 : -1}
            disabled={disabled}
            onMouseEnter={() => {
              if (!disabled) setHovered(star);
            }}
            onClick={() => {
              if (!disabled) onChange(star);
            }}
            onKeyDown={handleKeyDown}
            className={cn(
              "lg-glass-tile relative inline-flex h-11 w-11 items-center justify-center rounded-xl border transition-[border-color,transform,opacity] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--ds-ink)] disabled:cursor-not-allowed disabled:opacity-50",
              active
                ? "border-accent/70 text-accent-fg"
                : "border-line-strong text-fg-subtle hover:border-fg-subtle",
            )}
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
              <defs>
                <clipPath id={clipId}>
                  <path d={STAR_PATH} />
                </clipPath>
              </defs>

              <g clipPath={`url(#${clipId})`}>
                {reducedMotion ? (
                  <rect
                    x="0"
                    y={active ? "0" : "24"}
                    width="24"
                    height="24"
                    fill="currentColor"
                    opacity={active ? 0.92 : 0}
                  />
                ) : (
                  <g
                    style={{
                      transform: active ? "translateY(0px)" : "translateY(24px)",
                      transition: "transform 340ms cubic-bezier(0.16, 1, 0.3, 1)",
                    }}
                  >
                    <path
                      d="M0 3 Q6 0 12 3 T24 3 T36 3 V28 H0 Z"
                      fill="currentColor"
                      opacity={0.9}
                      className={motion.waveClass}
                    />
                  </g>
                )}
              </g>

              <path
                d={STAR_PATH}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        );
      })}
    </div>
  );
}
