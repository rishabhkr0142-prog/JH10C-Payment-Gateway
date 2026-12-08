"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/ui/logo";
import { ProfileMenu } from "@/components/layout/profile-menu";
import {
  AUTH_CHANGE_EVENT,
  getViewer,
  logoutViewer,
  type Viewer,
} from "@/lib/auth/client";
import { NAV_LINKS } from "@/lib/nav";
import { cn } from "@/lib/utils";

/**
 * Sticky chrome: optional announcement strip + navbar, both inside one fixed
 * wrapper so the announcement can never overlap the nav.
 *
 * `SiteHeaderSpacer` (rendered in the root layout) reserves the header height
 * so the first section is never hidden behind it.
 */

export interface Announcement {
  enabled: boolean;
  text: string;
  href: string;
}

export function isAnnouncementVisible(announcement: Announcement | null): boolean {
  return Boolean(announcement?.enabled && announcement.text.trim());
}

export function SiteHeader({
  siteName,
  announcement,
}: {
  siteName: string;
  announcement: Announcement | null;
}) {
  const router = useRouter();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [viewer, setViewerState] = useState<Viewer | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const showAnnouncement = isAnnouncementVisible(announcement);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    let active = true;
    getViewer(true).then((user) => {
      if (active) setViewerState(user);
    });

    const onAuthChange = (event: Event) => {
      const custom = event as CustomEvent<Viewer | null>;
      setViewerState(custom.detail ?? null);
    };

    window.addEventListener(AUTH_CHANGE_EVENT, onAuthChange);
    return () => {
      active = false;
      window.removeEventListener(AUTH_CHANGE_EVENT, onAuthChange);
    };
  }, []);

  // Lock body scroll while the mobile panel is open.
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  // Escape closes the mobile panel.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await logoutViewer();
      setOpen(false);
      router.push("/");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div className="fixed inset-x-0 top-0 z-40">
      {showAnnouncement ? (
        <div className="border-b border-line bg-ink-soft">
          <div className="mx-auto flex h-9 max-w-6xl items-center justify-center gap-2 px-5 sm:px-6">
            <span className="hidden h-1.5 w-1.5 shrink-0 rounded-full bg-accent sm:block" aria-hidden="true" />
            {announcement?.href ? (
              <Link
                href={announcement.href}
                className="text-[12px] leading-none text-fg-muted underline-offset-4 transition-colors hover:text-fg hover:underline"
              >
                {announcement.text}
              </Link>
            ) : (
              <p className="text-[12px] leading-none text-fg-muted">{announcement?.text}</p>
            )}
          </div>
        </div>
      ) : null}

      <header
        className={cn(
          "transition-[background-color,border-color,backdrop-filter] duration-300",
          scrolled || open
            ? "border-b border-line bg-header backdrop-blur-xl"
            : "border-b border-transparent bg-transparent",
        )}
      >
        <nav
          aria-label="Primary"
          className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-2 px-4 sm:h-16 sm:gap-4 sm:px-6 lg:px-8"
        >
          <Logo siteName={siteName} className="shrink-0" />

          <ul className="hidden items-center gap-1 md:flex">
            {NAV_LINKS.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  className="rounded-lg px-3 py-2 text-[13.5px] text-fg-muted transition-colors duration-200 hover:bg-surface-hover hover:text-fg"
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>

          <div className="flex items-center gap-2">
            {viewer ? (
              <ProfileMenu
                viewer={viewer}
                onSignOut={handleSignOut}
                signingOut={signingOut}
                onNavigate={() => setOpen(false)}
              />
            ) : (
              <div className="hidden items-center gap-2 md:flex">
                <Button href="/login" variant="ghost" size="sm">
                  Login
                </Button>
                <Button href="/signup" variant="primary" size="sm">
                  Create account
                </Button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setOpen((value) => !value)}
              aria-expanded={open}
              aria-controls="mobile-menu"
              aria-label={open ? "Close menu" : "Open menu"}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-line-strong text-fg transition-colors hover:bg-surface-hover md:hidden"
            >
              <span className="relative block h-3.5 w-4" aria-hidden="true">
                <span
                  className={cn(
                    "absolute left-0 top-0 h-px w-full bg-current transition-[transform,top] duration-300",
                    open && "top-1/2 rotate-45",
                  )}
                />
                <span
                  className={cn(
                    "absolute left-0 top-1/2 h-px w-full -translate-y-1/2 bg-current transition-opacity duration-200",
                    open && "opacity-0",
                  )}
                />
                <span
                  className={cn(
                    "absolute bottom-0 left-0 h-px w-full bg-current transition-[transform,bottom] duration-300",
                    open && "bottom-1/2 -rotate-45",
                  )}
                />
              </span>
            </button>
          </div>
        </nav>

        {/* Mobile panel: navigation links + Login/Create account when signed out. */}
        <div
          id="mobile-menu"
          hidden={!open}
          className="border-t border-line bg-ink-raised/95 backdrop-blur-xl md:hidden"
        >
          <ul className="mx-auto max-w-6xl px-5 py-2">
            {NAV_LINKS.map((link, index) => (
              <li key={link.href} className="border-b border-line-soft last:border-0">
                <Link
                  href={link.href}
                  onClick={() => setOpen(false)}
                  className="flex min-h-11 items-center justify-between py-3 text-[15px] text-fg-muted transition-colors hover:text-fg"
                >
                  {link.label}
                  <span aria-hidden="true" className="font-mono text-[11px] text-fg-subtle">
                    0{index + 1}
                  </span>
                </Link>
              </li>
            ))}
          </ul>

          {!viewer ? (
            <div className="mx-auto grid max-w-6xl grid-cols-2 gap-2 px-5 pb-5 pt-2">
              <Link
                href="/login"
                onClick={() => setOpen(false)}
                className="ds-btn inline-flex h-11 items-center justify-center border border-line-strong text-sm font-medium text-fg transition-colors hover:bg-surface-hover"
              >
                Login
              </Link>
              <Link
                href="/signup"
                onClick={() => setOpen(false)}
                className="ds-btn inline-flex h-11 items-center justify-center bg-accent text-sm font-medium text-on-accent transition-colors hover:bg-accent-hover"
              >
                Create account
              </Link>
            </div>
          ) : null}
        </div>
      </header>
    </div>
  );
}

/**
 * Reserves the exact height of the fixed chrome so the hero never sits under it.
 * 56 / 64 nav, plus 36 for the announcement strip when present.
 */
export function SiteHeaderSpacer({ announcement }: { announcement: Announcement | null }) {
  const showAnnouncement = isAnnouncementVisible(announcement);
  return (
    <div
      aria-hidden="true"
      className={cn(showAnnouncement ? "h-[92px] sm:h-[100px]" : "h-14 sm:h-16")}
    />
  );
}
