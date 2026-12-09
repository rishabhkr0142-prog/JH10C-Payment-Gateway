"use client";

import { useState } from "react";
import { LiquidCopy } from "@/components/ui/liquid-copy";
import type { IntegrationSnippets } from "@/lib/setup/guide-content";
import { cn } from "@/lib/utils";

type LanguageKey = "nodeNext" | "htmlPopup" | "reactPopup" | "php" | "python";

const TABS: Array<{ key: LanguageKey; label: string }> = [
  { key: "nodeNext", label: "Node / Next.js" },
  { key: "htmlPopup", label: "Plain HTML Popup" },
  { key: "reactPopup", label: "React Popup" },
  { key: "php", label: "PHP" },
  { key: "python", label: "Python" },
];

export function SetupCodeTabs({ snippets }: { snippets: IntegrationSnippets }) {
  const [active, setActive] = useState<LanguageKey>("nodeNext");
  const code = snippets[active];

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="Integration language samples" className="flex flex-wrap gap-1.5">
          {TABS.map((tab) => {
            const isSelected = active === tab.key;
            return (
              <button
                key={tab.key}
                role="tab"
                type="button"
                aria-selected={isSelected}
                onClick={() => setActive(tab.key)}
                className={cn(
                  "min-h-9 rounded-lg border px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.12em] transition-colors",
                  isSelected
                    ? "border-accent/50 bg-accent-soft text-fg"
                    : "border-line bg-surface text-fg-muted hover:bg-surface-hover hover:text-fg",
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
        <LiquidCopy value={code} label="Copy code" copiedLabel="Copied" />
      </div>

      <pre className="ds-input max-h-[420px] overflow-auto rounded-lg border border-line bg-surface p-3.5 font-mono text-[11.5px] leading-relaxed text-fg">
        <code>{code}</code>
      </pre>
    </div>
  );
}
