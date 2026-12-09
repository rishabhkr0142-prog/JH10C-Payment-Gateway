"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  DEFAULT_DESIGN_ID,
  DESIGN_COOKIE_KEY,
  DESIGN_STORAGE_KEY,
  DESIGN_THEMES,
  getDesignMeta,
  isValidDesignId,
  type DesignId,
} from "@/lib/designs";
import { cn } from "@/lib/utils";

const DESIGN_EVENT = "jh10c:design-change";
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

function readDesignCookie(): DesignId | null {
  if (typeof document === "undefined") return null;
  const prefix = `${DESIGN_COOKIE_KEY}=`;
  for (const part of document.cookie.split(";")) {
    const trimmed = part.trim();
    if (!trimmed.startsWith(prefix)) continue;
    try {
      const value = decodeURIComponent(trimmed.slice(prefix.length));
      if (isValidDesignId(value)) return value;
    } catch {
      return null;
    }
  }
  return null;
}

function writeDesignCookie(id: DesignId) {
  if (typeof document === "undefined") return;
  try {
    const secure = typeof window !== "undefined" && window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${DESIGN_COOKIE_KEY}=${encodeURIComponent(id)}; path=/; max-age=${COOKIE_MAX_AGE_SECONDS}; SameSite=Lax${secure}`;
  } catch {
    /* ignore cookie write failures */
  }
}

export function applyDesignToDocument(id: DesignId) {
  if (typeof document === "undefined") return;
  const meta = getDesignMeta(id);
  document.documentElement.dataset.designReady = "true";
  document.documentElement.dataset.design = id;
  document.documentElement.style.colorScheme = meta.mode;

  try {
    localStorage.setItem(DESIGN_STORAGE_KEY, id);
  } catch {
    /* ignore storage failures */
  }
  writeDesignCookie(id);

  window.dispatchEvent(new CustomEvent<DesignId>(DESIGN_EVENT, { detail: id }));
}

export function useActiveDesign(): [DesignId, (id: DesignId) => void] {
  const [design, setDesign] = useState<DesignId>(DEFAULT_DESIGN_ID);

  useEffect(() => {
    const readCurrent = (): DesignId => {
      const fromDom = document.documentElement.dataset.design;
      if (isValidDesignId(fromDom)) return fromDom;
      try {
        const stored = localStorage.getItem(DESIGN_STORAGE_KEY);
        if (isValidDesignId(stored)) return stored;
      } catch {
        /* ignore */
      }
      const fromCookie = readDesignCookie();
      if (fromCookie) return fromCookie;
      return DEFAULT_DESIGN_ID;
    };

    setDesign(readCurrent());

    const onChange = (event: Event) => {
      const custom = event as CustomEvent<DesignId>;
      if (isValidDesignId(custom.detail)) {
        setDesign(custom.detail);
      }
    };

    window.addEventListener(DESIGN_EVENT, onChange);
    return () => window.removeEventListener(DESIGN_EVENT, onChange);
  }, []);

  const update = (next: DesignId) => {
    setDesign(next);
    applyDesignToDocument(next);
  };

  return [design, update];
}

/**
 * Floating bottom-right Design Studio switcher.
 * Lets visitors toggle instantaneously between the original Monochrome theme
 * and the 4 new color/typography/layout designs, or open the `/designs` studio.
 */
export function DesignSwitcher() {
  const pathname = usePathname();
  const [active, setActive] = useActiveDesign();
  const [open, setOpen] = useState(false);

  if (pathname === "/pay" || pathname?.startsWith("/pay/")) {
    return null;
  }

  const current = getDesignMeta(active);

  return (
    <aside
      aria-label="Theme and design switcher"
      className="fixed bottom-4 right-4 z-50 flex flex-col items-end gap-2 sm:bottom-5 sm:right-5"
    >
      {open ? (
        <div
          id="design-switcher-panel"
          className="w-[min(calc(100vw-2rem),21.5rem)] rounded-2xl border border-line-strong bg-ink-raised/95 p-3 shadow-2xl backdrop-blur-xl"
        >
          <div className="flex items-center justify-between gap-2 border-b border-line pb-2.5">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
                Design System · 5 Themes
              </p>
              <p className="mt-0.5 text-[12.5px] font-semibold text-fg">
                Active: {current.name}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <Link
                href="/designs"
                onClick={() => setOpen(false)}
                className="inline-flex h-8 items-center rounded-lg border border-line-strong bg-surface px-2.5 text-[11.5px] font-medium text-fg transition-colors hover:bg-surface-hover"
              >
                Gallery
              </Link>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close design switcher"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line text-fg-muted transition-colors hover:border-line-strong hover:bg-surface-hover hover:text-fg"
              >
                <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={1.7}>
                  <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
                </svg>
              </button>
            </div>
          </div>

          <ul className="mt-2.5 space-y-1.5">
            {DESIGN_THEMES.map((theme) => {
              const selected = theme.id === active;
              return (
                <li key={theme.id}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setActive(theme.id)}
                    className={cn(
                      "flex min-h-[44px] w-full items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-left transition-all duration-200",
                      selected
                        ? "border-accent bg-accent-soft text-fg"
                        : "border-line bg-surface text-fg-muted hover:border-line-strong hover:bg-surface-hover hover:text-fg",
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span
                        aria-hidden="true"
                        className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-line-strong"
                        style={{ backgroundColor: theme.swatches.bg }}
                      >
                        <span
                          className="h-3 w-3 rounded-full"
                          style={{ backgroundColor: theme.swatches.accent }}
                        />
                      </span>
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-fg">
                          <span className="truncate">{theme.name}</span>
                          {theme.isNew ? (
                            <span className="rounded-full bg-accent px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-[0.12em] text-on-accent">
                              New
                            </span>
                          ) : null}
                        </span>
                        <span className="block truncate text-[11px] text-fg-subtle">
                          {theme.tagline}
                        </span>
                      </span>
                    </span>

                    <span className="shrink-0 font-mono text-[9.5px] uppercase tracking-[0.14em] text-fg-subtle">
                      {theme.mode}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      <div className="flex items-center gap-1.5 rounded-full border border-line-strong bg-ink-raised/95 p-1.5 shadow-xl backdrop-blur-xl">
        <div className="hidden items-center gap-1 pl-1 sm:flex" role="group" aria-label="Quick design presets">
          {DESIGN_THEMES.map((theme) => {
            const selected = theme.id === active;
            return (
              <button
                key={theme.id}
                type="button"
                aria-pressed={selected}
                aria-label={`Switch to ${theme.name} (${theme.mode})`}
                title={`${theme.name} — ${theme.tagline}`}
                onClick={() => setActive(theme.id)}
                className={cn(
                  "relative grid h-7 w-7 place-items-center rounded-full border transition-transform duration-200 hover:scale-105",
                  selected ? "border-accent ring-2 ring-accent/30" : "border-line-strong opacity-80 hover:opacity-100",
                )}
                style={{ backgroundColor: theme.swatches.bg }}
              >
                <span
                  aria-hidden="true"
                  className="h-3 w-3 rounded-full border border-black/15"
                  style={{ backgroundColor: theme.swatches.accent }}
                />
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls="design-switcher-panel"
          className="inline-flex h-9 items-center gap-2 rounded-full bg-surface px-3 text-[12px] font-medium text-fg transition-colors hover:bg-surface-hover"
        >
          <span
            aria-hidden="true"
            className="h-2.5 w-2.5 rounded-full border border-line-strong"
            style={{ backgroundColor: current.swatches.accent }}
          />
          <span className="max-w-[110px] truncate">{current.shortName}</span>
          <span className="font-mono text-[10px] text-fg-subtle">5</span>
        </button>
      </div>
    </aside>
  );
}
