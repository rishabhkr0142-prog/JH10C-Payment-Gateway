"use client";

import Link from "next/link";
import { DESIGN_THEMES, type DesignId } from "@/lib/designs";
import { useActiveDesign } from "@/components/design/design-switcher";
import { cn } from "@/lib/utils";

/**
 * Interactive 5-Design Studio Gallery.
 * Renders each design inside its own `[data-design-scope]` token boundary so
 * visitors can compare all 5 live color systems, fonts, radii, and cards side by side.
 */
export function DesignsGallery() {
  const [active, setActive] = useActiveDesign();

  return (
    <div className="space-y-8">
      <div className="grid gap-6 lg:grid-cols-2">
        {DESIGN_THEMES.map((theme, index) => {
          const isCurrent = active === theme.id;

          return (
            <article
              key={theme.id}
              data-design-scope={theme.id}
              style={{
                backgroundColor: "var(--ds-ink)",
                color: "var(--ds-fg)",
                fontFamily: "var(--ds-font-sans)",
                borderRadius: "var(--ds-radius-card)",
                borderColor: isCurrent ? "var(--ds-accent)" : "var(--ds-line-strong)",
              }}
              className={cn(
                "relative flex flex-col overflow-hidden border transition-all duration-300",
                index === 0 && "lg:col-span-2",
              )}
            >
              {/* Atmospheric background preview inside each card */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 opacity-75"
                style={{
                  backgroundImage:
                    "radial-gradient(ellipse 80% 55% at 85% 0%, var(--ds-halo-a), transparent 70%), radial-gradient(ellipse 60% 50% at 15% 100%, var(--ds-halo-b), transparent 70%)",
                }}
              />

              <div className="relative flex flex-1 flex-col gap-5 p-6 sm:p-7">
                {/* Top bar: title + mode + active badge */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="ds-pill inline-flex items-center gap-1.5 border px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.16em]"
                        style={{
                          borderColor: "var(--ds-line-strong)",
                          backgroundColor: "var(--ds-surface)",
                          color: "var(--ds-fg-muted)",
                        }}
                      >
                        {theme.isNew ? `New Design 0${index}` : "Baseline"} · {theme.mode}
                      </span>
                      {isCurrent ? (
                        <span
                          className="ds-pill inline-flex items-center gap-1.5 px-2.5 py-1 font-mono text-[10px] font-medium uppercase tracking-[0.16em]"
                          style={{
                            backgroundColor: "var(--ds-accent)",
                            color: "var(--ds-on-accent)",
                          }}
                        >
                          Active now
                        </span>
                      ) : null}
                    </div>

                    <h2
                      className="mt-3 text-2xl font-semibold tracking-tight sm:text-[1.75rem]"
                      style={{
                        fontFamily: "var(--ds-font-display)",
                        color: "var(--ds-fg)",
                      }}
                    >
                      {theme.name}
                    </h2>
                    <p className="mt-1 text-[13.5px]" style={{ color: "var(--ds-fg-muted)" }}>
                      {theme.description}
                    </p>
                  </div>
                </div>

                {/* Live Mini UI Preview */}
                <div
                  className="grid gap-4 border p-4 sm:grid-cols-[1.25fr_0.95fr] sm:p-5"
                  style={{
                    background: "var(--ds-card-bg)",
                    borderColor: "var(--ds-line)",
                    borderRadius: "var(--ds-radius-card)",
                    boxShadow: "var(--ds-card-shadow)",
                  }}
                >
                  <div className="flex flex-col justify-between gap-4">
                    <div>
                      <p
                        className="font-mono text-[10px] uppercase tracking-[0.16em]"
                        style={{ color: "var(--ds-accent-2)" }}
                      >
                        Instant UPI Checkout
                      </p>
                      <p
                        className="mt-1.5 text-lg font-semibold leading-snug"
                        style={{
                          fontFamily: "var(--ds-font-display)",
                          color: "var(--ds-fg)",
                        }}
                      >
                        Pay via UPI. Delivered in seconds.
                      </p>
                      <p className="mt-1 text-[12.5px]" style={{ color: "var(--ds-fg-muted)" }}>
                        {theme.layoutSummary}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="ds-btn inline-flex h-9 items-center px-4 text-[12.5px] font-medium"
                        style={{
                          backgroundColor: "var(--ds-accent)",
                          color: "var(--ds-on-accent)",
                        }}
                      >
                        Buy now · ₹499
                      </span>
                      <span
                        className="ds-btn inline-flex h-9 items-center border px-3.5 text-[12.5px] font-medium"
                        style={{
                          borderColor: "var(--ds-line-strong)",
                          backgroundColor: "var(--ds-surface)",
                          color: "var(--ds-fg)",
                        }}
                      >
                        View plans
                      </span>
                    </div>
                  </div>

                  {/* Swatches & font spec */}
                  <div
                    className="flex flex-col justify-between gap-3 border-t pt-3 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0"
                    style={{ borderColor: "var(--ds-line)" }}
                  >
                    <div>
                      <p
                        className="font-mono text-[10px] uppercase tracking-[0.15em]"
                        style={{ color: "var(--ds-fg-subtle)" }}
                      >
                        Color Tokens
                      </p>
                      <div className="mt-2 grid grid-cols-5 gap-2">
                        {[
                          { label: "BG", hex: theme.swatches.bg },
                          { label: "CARD", hex: theme.swatches.surface },
                          { label: "PRI", hex: theme.swatches.accent },
                          { label: "ALT", hex: theme.swatches.accent2 },
                          { label: "INK", hex: theme.swatches.fg },
                        ].map((swatch) => (
                          <div key={swatch.label} className="flex flex-col items-center gap-1">
                            <span
                              title={`${swatch.label}: ${swatch.hex}`}
                              className="h-6 w-full rounded border"
                              style={{
                                backgroundColor: swatch.hex,
                                borderColor: "var(--ds-line-strong)",
                              }}
                            />
                            <span
                              className="font-mono text-[8.5px] uppercase tracking-[0.06em]"
                              style={{ color: "var(--ds-fg-subtle)" }}
                            >
                              {swatch.label}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div>
                      <p
                        className="font-mono text-[10px] uppercase tracking-[0.15em]"
                        style={{ color: "var(--ds-fg-subtle)" }}
                      >
                        Typography
                      </p>
                      <p className="mt-0.5 text-[12px] font-medium" style={{ color: "var(--ds-fg-muted)" }}>
                        {theme.fontSummary}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Action Row */}
                <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setActive(theme.id as DesignId)}
                    aria-pressed={isCurrent}
                    className="ds-btn inline-flex h-10 cursor-pointer items-center justify-center gap-2 border px-4 text-[13px] font-medium transition-transform duration-200 hover:-translate-y-0.5"
                    style={
                      isCurrent
                        ? {
                            backgroundColor: "var(--ds-accent)",
                            color: "var(--ds-on-accent)",
                            borderColor: "var(--ds-accent)",
                          }
                        : {
                            backgroundColor: "var(--ds-surface-hover)",
                            color: "var(--ds-fg)",
                            borderColor: "var(--ds-line-strong)",
                          }
                    }
                  >
                    {isCurrent ? "Active Design" : `Apply ${theme.shortName}`}
                  </button>

                  <Link
                    href={`/?design=${theme.id}`}
                    onClick={() => setActive(theme.id as DesignId)}
                    className="inline-flex h-10 items-center gap-1.5 text-[13px] font-medium underline-offset-4 hover:underline"
                    style={{ color: "var(--ds-fg-muted)" }}
                  >
                    Open full landing page
                    <span aria-hidden="true">→</span>
                  </Link>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
