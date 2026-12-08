"use client";

import { useState } from "react";
import { CopyButton } from "@/components/merchant/copy-button";

/**
 * One-time secret display. The value is already in the DOM (it was just issued),
 * so this component only handles the "hide/show" preference and copying.
 *
 * It can't be re-fetched later — callers must warn the user to save it now.
 */
export function ApiKeyReveal({
  apiKey,
  label,
  defaultVisible = true,
}: {
  apiKey: string;
  label: string;
  defaultVisible?: boolean;
}) {
  const [visible, setVisible] = useState(defaultVisible);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-fg-muted">{label}</span>
        <button
          type="button"
          aria-pressed={visible}
          onClick={() => setVisible((value) => !value)}
          className="inline-flex min-h-8 items-center rounded-md px-2 text-[11.5px] font-medium text-fg-muted underline-offset-4 transition-colors hover:bg-surface-hover hover:text-fg hover:underline"
        >
          {visible ? "Hide" : "Show"}
        </button>
      </div>

      <div className="flex items-stretch gap-2">
        {/* Wraps rather than scrolling: a one-time secret the user is told to
            save must be fully visible, not cut off at 360px. */}
        <code
          className="ds-input flex min-h-11 min-w-0 flex-1 items-center break-all border border-line bg-surface px-3 py-2 font-mono text-[11.5px] leading-relaxed text-fg"
          aria-label={label}
        >
          {visible ? apiKey : "•".repeat(Math.min(apiKey.length, 48))}
        </code>
        <CopyButton value={apiKey} label="Copy" copiedLabel="Copied" />
      </div>
    </div>
  );
}
