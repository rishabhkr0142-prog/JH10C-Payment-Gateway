"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { Logo } from "@/components/ui/logo";
import { RefreshProvider } from "@/components/ui/refresh-context";
import { ProfileMenu } from "@/components/layout/profile-menu";
import { logoutViewer, type Viewer } from "@/lib/auth/client";
import {
  CONSOLE_WEBSITE_ITEMS,
  MERCHANT_SETTINGS_ITEMS,
  type ConsoleIconName,
  type ConsoleNavItem,
} from "@/lib/console-nav";
import { cn } from "@/lib/utils";

function getInitials(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9]/g, "").trim();
  if (cleaned.length >= 2) return cleaned.slice(0, 2).toUpperCase();
  if (cleaned.length === 1) return cleaned.toUpperCase();
  return name.trim().slice(0, 1).toUpperCase() || "U";
}

/**
 * Shared console chrome for `/dashboard/*` and `/admin/*`:
 *   - One slim sticky top bar (hamburger on mobile + logo + ProfileMenu)
 *   - Fixed 260px left sidebar on desktop (`lg+`)
 *   - Accessible slide-in drawer on `<1024px` (closes on link click, outside click, Escape)
 *   - Primary section group (`Merchant` or `Admin`) + bottom `Website` group + user footer (avatar + username)
 */
export function ConsoleShell({
  siteName,
  groupLabel,
  items,
  viewer,
  roleLabel,
  children,
}: {
  siteName: string;
  groupLabel: "Merchant" | "Admin";
  items: readonly ConsoleNavItem[];
  viewer: Viewer;
  roleLabel: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const drawerId = useId();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const hamburgerRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setAvatarFailed(false);
  }, [viewer.avatar, viewer.discordId]);

  // Close mobile drawer when route changes.
  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  // Body scroll lock + Escape key handling for mobile drawer.
  useEffect(() => {
    if (!drawerOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const focusTimer = requestAnimationFrame(() => {
      closeButtonRef.current?.focus();
    });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDrawerOpen(false);
        requestAnimationFrame(() => {
          hamburgerRef.current?.focus();
        });
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(focusTimer);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [drawerOpen]);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await logoutViewer();
      router.push("/");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  function closeDrawer() {
    setDrawerOpen(false);
  }

  const sidebarBody = (onNavigate?: () => void) => (
    <div className="flex h-full flex-col">
      <div className="flex-1 space-y-6 overflow-y-auto px-3 py-4">
        <div>
          <p className="px-3 font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
            {groupLabel}
          </p>
          <ul className="mt-2 space-y-1">
            {items.map((item) => (
              <SidebarItemRow
                key={item.href ?? item.label}
                item={item}
                pathname={pathname}
                onNavigate={onNavigate}
              />
            ))}
          </ul>
        </div>

        {groupLabel === "Merchant" ? (
          <div className="border-t border-line pt-4">
            <p className="px-3 font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
              Settings
            </p>
            <ul className="mt-2 space-y-1">
              {MERCHANT_SETTINGS_ITEMS.map((item) => (
                <SidebarItemRow
                  key={item.href ?? item.label}
                  item={item}
                  pathname={pathname}
                  onNavigate={onNavigate}
                />
              ))}
            </ul>
          </div>
        ) : null}

        <div className="border-t border-line pt-4">
          <p className="px-3 font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
            Website
          </p>
          <ul className="mt-2 space-y-1">
            {CONSOLE_WEBSITE_ITEMS.map((item) => (
              <SidebarItemRow
                key={item.href ?? item.label}
                item={item}
                pathname={pathname}
                onNavigate={onNavigate}
              />
            ))}
          </ul>
        </div>
      </div>

      {/* Bottom user identity strip: avatar + username only (never email). */}
      <div className="border-t border-line px-4 py-3">
        <div className="flex items-center gap-2.5">
          {viewer.avatarUrl && !avatarFailed ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={viewer.avatarUrl}
              alt={`${viewer.username} avatar`}
              width={32}
              height={32}
              onError={() => setAvatarFailed(true)}
              className="h-8 w-8 shrink-0 rounded-full border border-line-strong object-cover"
            />
          ) : (
            <span
              role="img"
              aria-label={`${viewer.username} avatar`}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line-strong bg-accent-soft font-mono text-[11px] font-semibold uppercase text-accent-fg"
            >
              {getInitials(viewer.username)}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium text-fg">{viewer.username}</p>
            <p className="truncate font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
              {roleLabel}
            </p>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <RefreshProvider>
      <div className="relative min-h-dvh bg-ink">
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10">
        <div className="absolute inset-0 bg-grid opacity-25" />
      </div>

      {/* One slim top bar */}
      <header className="fixed inset-x-0 top-0 z-40 h-14 border-b border-line bg-header backdrop-blur-xl">
        <div className="flex h-full w-full items-center justify-between gap-2 px-3 sm:px-5 lg:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <button
              ref={hamburgerRef}
              type="button"
              onClick={() => setDrawerOpen((value) => !value)}
              aria-expanded={drawerOpen}
              aria-controls={drawerId}
              aria-label={drawerOpen ? "Close sidebar navigation" : "Open sidebar navigation"}
              className="ds-btn inline-flex h-11 w-11 shrink-0 items-center justify-center border border-line-strong bg-surface text-fg transition-colors hover:bg-surface-hover lg:hidden"
            >
              <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.7} aria-hidden="true">
                <path d="M3.5 5.5h13M3.5 10h13M3.5 14.5h13" strokeLinecap="round" />
              </svg>
            </button>

            <Logo siteName={siteName} className="shrink-0" />
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <ProfileMenu viewer={viewer} onSignOut={handleSignOut} signingOut={signingOut} />
          </div>
        </div>
      </header>

      {/* Desktop fixed left sidebar (260px) */}
      <aside
        aria-label={`${groupLabel} sidebar`}
        className="fixed bottom-0 left-0 top-14 z-30 hidden w-[260px] flex-col border-r border-line bg-ink-raised lg:flex"
      >
        <nav aria-label={`${groupLabel} navigation`} className="flex h-full flex-col">
          {sidebarBody()}
        </nav>
      </aside>

      {/* Mobile (<1024px) slide-in drawer */}
      {drawerOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label={`${groupLabel} menu`}>
          {/* Outside-click backdrop */}
          <div
            aria-hidden="true"
            onClick={closeDrawer}
            className="fixed inset-0 bg-black/60 backdrop-blur-[2px]"
          />

          <aside
            id={drawerId}
            className="relative z-10 flex h-full w-[260px] max-w-[85vw] flex-col border-r border-line-strong bg-ink-raised shadow-2xl"
          >
            <div className="flex h-14 items-center justify-between border-b border-line px-4">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-fg">
                {groupLabel}
              </span>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={() => {
                  closeDrawer();
                  requestAnimationFrame(() => hamburgerRef.current?.focus());
                }}
                aria-label="Close sidebar navigation"
                className="ds-btn inline-flex h-11 w-11 items-center justify-center border border-line bg-surface text-fg transition-colors hover:bg-surface-hover"
              >
                <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.7} aria-hidden="true">
                  <path d="M5 5l10 10M15 5 5 15" strokeLinecap="round" />
                </svg>
              </button>
            </div>

            <nav aria-label={`${groupLabel} mobile navigation`} className="flex min-h-0 flex-1 flex-col">
              {sidebarBody(closeDrawer)}
            </nav>
          </aside>
        </div>
      ) : null}

      {/* Main content area */}
      <main id="main" className="min-w-0 pt-14 lg:pl-[260px]">
        <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          {children}
        </div>
      </main>
    </div>
    </RefreshProvider>
  );
}

function SidebarItemRow({
  item,
  pathname,
  onNavigate,
}: {
  item: ConsoleNavItem;
  pathname: string | null;
  onNavigate?: () => void;
}) {
  if (item.disabled || !item.href) {
    return (
      <li>
        <span
          aria-disabled="true"
          className="flex min-h-11 w-full cursor-not-allowed items-center justify-between gap-2 rounded-lg px-3 py-2 text-[13.5px] text-fg-subtle"
        >
          <span className="flex min-w-0 items-center gap-2.5">
            <ConsoleIcon name={item.icon} className="h-4 w-4 shrink-0 text-fg-subtle" />
            <span className="truncate">{item.label}</span>
          </span>
          {item.badge ? (
            <span className="shrink-0 rounded-full border border-line px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-fg-subtle">
              {item.badge}
            </span>
          ) : null}
        </span>
      </li>
    );
  }

  const isHashLink = item.href.includes("#");
  const active = !isHashLink && pathname === item.href;

  return (
    <li>
      <Link
        href={item.href}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[13.5px] transition-colors duration-150",
          active
            ? "border-accent/40 bg-accent-soft font-medium text-fg"
            : "border-transparent text-fg-muted hover:bg-surface-hover hover:text-fg",
        )}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <ConsoleIcon
            name={item.icon}
            className={cn("h-4 w-4 shrink-0", active ? "text-accent-fg" : "text-fg-subtle")}
          />
          <span className="truncate">{item.label}</span>
        </span>
        {item.badge ? (
          <span className="shrink-0 rounded-full border border-line px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-fg-subtle">
            {item.badge}
          </span>
        ) : null}
      </Link>
    </li>
  );
}

function ConsoleIcon({ name, className }: { name: ConsoleIconName; className?: string }) {
  const props = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.75,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    className,
  };

  switch (name) {
    case "overview":
      return (
        <svg {...props}>
          <rect x="3" y="3" width="7" height="9" rx="1.5" />
          <rect x="14" y="3" width="7" height="5" rx="1.5" />
          <rect x="14" y="12" width="7" height="9" rx="1.5" />
          <rect x="3" y="16" width="7" height="5" rx="1.5" />
        </svg>
      );
    case "guide":
      return (
        <svg {...props}>
          <path d="M9 11l2 2 4-4" />
          <path d="M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" />
        </svg>
      );
    case "orders":
      return (
        <svg {...props}>
          <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
          <rect x="9" y="3" width="6" height="4" rx="1" />
          <path d="M9 12h6M9 16h4" />
        </svg>
      );
    case "unmatched":
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v4M12 16h.01" />
        </svg>
      );
    case "key":
      return (
        <svg {...props}>
          <circle cx="7.5" cy="15.5" r="4.5" />
          <path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3" />
        </svg>
      );
    case "mail":
      return (
        <svg {...props}>
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="m3 7 9 6 9-6" />
        </svg>
      );
    case "webhook":
      return (
        <svg {...props}>
          <path d="M18 16.98h-5.99c-1.1 0-1.95.94-2.48 1.9A4 4 0 0 1 2 17c.01-.7.2-1.4.57-2" />
          <path d="m6 17 3.13-5.78c.53-.97.1-2.18-.5-3.1a4 4 0 1 1 6.89-4.06" />
          <path d="m12 6 3.13 5.73C15.66 12.7 16.9 13 18 13a4 4 0 0 1 0 8" />
        </svg>
      );
    case "review":
      return (
        <svg {...props}>
          <path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6-5.4-2.8-5.4 2.8 1-6L3.2 9.4l6.1-.9L12 3Z" />
        </svg>
      );
    case "settings":
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
        </svg>
      );
    case "merchants":
      return (
        <svg {...props}>
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case "payments":
      return (
        <svg {...props}>
          <rect x="2" y="5" width="20" height="14" rx="2" />
          <path d="M2 10h20" />
        </svg>
      );
    case "audit":
      return (
        <svg {...props}>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
          <path d="M9 12h6" />
        </svg>
      );
    case "compass":
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" />
          <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
        </svg>
      );
    case "sparkles":
      return (
        <svg {...props}>
          <path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8" />
        </svg>
      );
    case "help":
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" />
          <path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01" />
        </svg>
      );
    case "book":
      return (
        <svg {...props}>
          <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
          <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z" />
        </svg>
      );
    case "palette":
      return (
        <svg {...props}>
          <circle cx="13.5" cy="6.5" r=".5" fill="currentColor" />
          <circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />
          <circle cx="8.5" cy="7.5" r=".5" fill="currentColor" />
          <circle cx="6.5" cy="12.5" r=".5" fill="currentColor" />
          <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.65-.75 1.65-1.69 0-.43-.18-.83-.44-1.12-.29-.29-.44-.65-.44-1.12a1.64 1.64 0 0 1 1.67-1.67h2c3.05 0 5.56-2.51 5.56-5.56C22 6.01 17.46 2 12 2Z" />
        </svg>
      );
    case "external":
      return (
        <svg {...props}>
          <path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
        </svg>
      );
  }
}
