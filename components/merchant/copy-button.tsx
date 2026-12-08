"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Copy-to-clipboard button with a short "Copied" confirmation.
 *
 * Uses the async Clipboard API where available and falls back to a hidden
 * textarea + `execCommand` for older/insecure contexts (http://localhost works,
 * but an http LAN IP on a phone does not expose `navigator.clipboard`).
 *
 * `aria-live` announces the state change for screen readers.
 */
export function CopyButton({
  value,
  label = "Copy",
  copiedLabel = "Copied",
  className,
  variant = "secondary",
}: {
  value: string;
  label?: string;
  copiedLabel?: string;
  className?: string;
  variant?: "secondary" | "ghost" | "solid";
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const copy = useCallback(async () => {
    const ok = await writeClipboard(value);
    if (!ok) return;

    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1800);
  }, [value]);

  const styles = {
    secondary:
      "border border-line-strong bg-surface text-fg-muted hover:border-fg-subtle hover:text-fg",
    ghost: "border border-transparent text-fg-subtle hover:bg-surface-hover hover:text-fg",
    solid: "bg-accent text-on-accent hover:bg-accent-hover",
  }[variant];

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={copied ? `${copiedLabel}: ${label}` : `${label}`}
      className={cn(
        // 44px minimum touch target on mobile, tightened on desktop.
        // `shrink-0` stops a long sibling (a key or address) squeezing the label.
        "inline-flex h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[12px] font-medium transition-colors sm:h-9",
        styles,
        className,
      )}
    >
      <span aria-hidden="true" className="grid h-3.5 w-3.5 place-items-center">
        {copied ? <CheckGlyph /> : <CopyGlyph />}
      </span>
      <span aria-live="polite">{copied ? copiedLabel : label}</span>
    </button>
  );
}

function CopyGlyph() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} className="h-3.5 w-3.5">
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M6 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

function CheckGlyph() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-3.5 w-3.5">
      <path d="m5 12.5 4.5 4.5L19 6.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the legacy path */
  }

  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}
