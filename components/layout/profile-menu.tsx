"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { Viewer } from "@/lib/auth/client";
import { cn } from "@/lib/utils";

function getInitials(username: string): string {
  const cleaned = username.replace(/[^a-zA-Z0-9]/g, "").trim();
  if (cleaned.length >= 2) return cleaned.slice(0, 2).toUpperCase();
  if (cleaned.length === 1) return cleaned.toUpperCase();
  const fallback = username.trim().slice(0, 1).toUpperCase();
  return fallback || "U";
}

/**
 * Accessible profile pill + dropdown menu.
 *
 * Role (`"admin"` vs `"user"`) comes strictly from the server-verified
 * `/api/auth/session` payload — never from client storage.
 */
export function ProfileMenu({
  viewer,
  onSignOut,
  signingOut = false,
  onNavigate,
}: {
  viewer: Viewer;
  onSignOut: () => Promise<void> | void;
  signingOut?: boolean;
  onNavigate?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  // Reset image error state if avatar changes.
  useEffect(() => {
    setImgFailed(false);
  }, [viewer.avatar, viewer.discordId]);

  // Close on outside click/tap and Escape key.
  useEffect(() => {
    if (!open) return;

    function onPointerDown(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function getMenuItems(): HTMLElement[] {
    if (!menuRef.current) return [];
    return Array.from(menuRef.current.querySelectorAll<HTMLElement>('[role="menuitem"]'));
  }

  function onTriggerKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      requestAnimationFrame(() => {
        getMenuItems()[0]?.focus();
      });
    }
  }

  function onMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const items = getMenuItems();
    if (items.length === 0) return;
    const currentIndex = items.indexOf(document.activeElement as HTMLElement);

    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = items[(currentIndex + 1) % items.length];
      next?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const prev = items[(currentIndex - 1 + items.length) % items.length];
      prev?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      items[items.length - 1]?.focus();
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  }

  const showImage = Boolean(viewer.avatar) && !imgFailed;
  const initials = getInitials(viewer.username);
  const systemRole =
    viewer.systemRole ?? (viewer.role === "admin" ? "super_admin" : "merchant");
  const isAdmin = systemRole === "super_admin" || systemRole === "admin";
  const roleSubtitle =
    systemRole === "super_admin"
      ? "Super admin"
      : systemRole === "admin"
        ? "Admin"
        : "Discord member";
  const roleBadge = systemRole === "super_admin" ? "Super" : "Admin";

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        onKeyDown={onTriggerKeyDown}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Account menu for ${viewer.username}`}
        className={cn(
          "ds-btn inline-flex min-h-11 items-center gap-2 border border-line-strong bg-surface px-2.5 text-[13px] font-medium text-fg transition-colors hover:bg-surface-hover sm:min-h-9",
          open && "border-accent bg-surface-hover",
        )}
      >
        {showImage ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={viewer.avatarUrl}
            alt={`${viewer.username} avatar`}
            width={24}
            height={24}
            onError={() => setImgFailed(true)}
            className="h-6 w-6 shrink-0 rounded-full border border-line object-cover"
          />
        ) : (
          <span
            role="img"
            aria-label={`${viewer.username} avatar`}
            className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-line-strong bg-accent-soft font-mono text-[10px] font-semibold uppercase text-accent-fg"
          >
            {initials}
          </span>
        )}
        <span className="max-w-[84px] truncate sm:max-w-[140px]">{viewer.username}</span>
        <svg
          viewBox="0 0 16 16"
          aria-hidden="true"
          className={cn(
            "h-3.5 w-3.5 shrink-0 text-fg-subtle transition-transform duration-200",
            open && "rotate-180 text-fg",
          )}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.6}
        >
          <path d="m4 6 4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open ? (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label="Account menu"
          onKeyDown={onMenuKeyDown}
          className="absolute right-0 top-[calc(100%+0.5rem)] z-50 w-56 origin-top-right rounded-xl border border-line-strong bg-ink-raised/95 p-1.5 shadow-2xl backdrop-blur-xl"
        >
          <div className="border-b border-line px-3 py-2">
            <p className="truncate text-[12.5px] font-semibold text-fg">{viewer.username}</p>
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
              {roleSubtitle}
            </p>
          </div>

          <div className="mt-1 space-y-0.5">
            {isAdmin ? (
              <Link
                href="/admin"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onNavigate?.();
                }}
                className="flex min-h-11 w-full items-center justify-between rounded-lg px-3 py-2 text-[13.5px] font-medium text-fg transition-colors hover:bg-surface-hover focus-visible:bg-surface-hover"
              >
                <span>Admin panel</span>
                <span aria-hidden="true" className="font-mono text-[10px] uppercase tracking-[0.12em] text-accent-fg">
                  {roleBadge}
                </span>
              </Link>
            ) : null}

            <Link
              href="/dashboard"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onNavigate?.();
              }}
              className="flex min-h-11 w-full items-center rounded-lg px-3 py-2 text-[13.5px] font-medium text-fg transition-colors hover:bg-surface-hover focus-visible:bg-surface-hover"
            >
              Dashboard
            </Link>
          </div>

          <div className="my-1 h-px bg-line" role="separator" />

          <button
            type="button"
            role="menuitem"
            disabled={signingOut}
            onClick={async () => {
              setOpen(false);
              await onSignOut();
            }}
            className="flex min-h-11 w-full items-center rounded-lg px-3 py-2 text-left text-[13.5px] font-medium text-fg-muted transition-colors hover:bg-surface-hover hover:text-fg focus-visible:bg-surface-hover focus-visible:text-fg disabled:opacity-50"
          >
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
