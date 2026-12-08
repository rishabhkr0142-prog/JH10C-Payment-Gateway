"use client";

import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

/** Shared form primitives for the admin area. Kept tiny on purpose. */

export function Field({
  label,
  hint,
  htmlFor,
  children,
  className,
}: {
  label: string;
  hint?: string;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={htmlFor} className="block text-[12px] font-medium text-fg-muted">
        {label}
      </label>
      {children}
      {hint ? <p className="text-[11px] leading-relaxed text-fg-subtle">{hint}</p> : null}
    </div>
  );
}

export const inputClass =
  "ds-input h-10 w-full border border-line bg-surface px-3 text-[13px] text-fg outline-none transition-colors placeholder:text-fg-subtle focus:border-line-strong focus:bg-surface-hover disabled:opacity-50";

export const textareaClass =
  "ds-input min-h-24 w-full resize-y border border-line bg-surface px-3 py-2.5 text-[13px] leading-relaxed text-fg outline-none transition-colors placeholder:text-fg-subtle focus:border-line-strong focus:bg-surface-hover";

export function Switch({
  checked,
  onChange,
  label,
  description,
  id,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  id: string;
}) {
  return (
    <div className="ds-input flex items-start justify-between gap-4 border border-line bg-surface px-3.5 py-3">
      <div className="min-w-0">
        <label htmlFor={id} className="block cursor-pointer text-[13px] font-medium text-fg">
          {label}
        </label>
        {description ? (
          <p className="mt-0.5 text-[11.5px] leading-relaxed text-fg-subtle">{description}</p>
        ) : null}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative mt-0.5 h-5 w-9 shrink-0 rounded-full border transition-colors duration-200",
          checked ? "border-accent bg-accent" : "border-line-strong bg-surface-hover",
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            "absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full transition-[left,background-color] duration-200",
            checked ? "left-[calc(100%-1rem)] bg-on-accent" : "left-0.5 bg-fg-muted",
          )}
        />
      </button>
    </div>
  );
}

export function StatusPill({ state }: { state: "idle" | "saving" | "saved" | "error" }) {
  if (state === "idle") return null;
  const map = {
    saving: { text: "Saving…", className: "border-line-strong text-fg-muted" },
    saved: { text: "Saved · live now", className: "border-accent/50 text-fg" },
    error: { text: "Save failed", className: "border-line-strong text-fg-muted" },
  } as const;
  const { text, className } = map[state];

  return (
    <span
      role="status"
      aria-live="polite"
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.14em]",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "h-1 w-1 rounded-full",
          state === "saved" ? "bg-accent" : state === "saving" ? "bg-fg-muted animate-pulse" : "bg-fg-subtle",
        )}
      />
      {text}
    </span>
  );
}

export function AdminCard({
  title,
  description,
  children,
  actions,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section className="card p-5 sm:p-6">
      <header className="flex flex-col gap-2 border-b border-line pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-fg">{title}</h2>
          {description ? (
            <p className="mt-1 max-w-xl text-[12px] leading-relaxed text-fg-subtle">{description}</p>
          ) : null}
        </div>
        {actions}
      </header>
      <div className="pt-4">{children}</div>
    </section>
  );
}
