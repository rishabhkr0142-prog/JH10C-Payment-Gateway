"use client";

import { useId, useRef, useState } from "react";
import { ChevronDownIcon } from "@/components/ui/icons";
import { cn } from "@/lib/utils";
import type { Faq } from "@/lib/types";

/**
 * Accessible accordion.
 *
 * Implemented with native buttons + `aria-expanded` + a height-animated region.
 * Only one item opens at a time, and the first item is open by default so the
 * section never looks empty.
 */
export function FaqAccordion({ items }: { items: Faq[] }) {
  const [openIndex, setOpenIndex] = useState<number | null>(items.length > 0 ? 0 : null);
  const baseId = useId();

  if (items.length === 0) {
    return (
      <div className="card px-6 py-10 text-center text-[13.5px] text-fg-subtle">
        No questions published yet. Reach out on Discord and we will answer directly.
      </div>
    );
  }

  return (
    <div className="divide-y divide-line overflow-hidden card">
      {items.map((item, index) => (
        <FaqRow
          key={`${baseId}-${index}`}
          id={`${baseId}-${index}`}
          item={item}
          open={openIndex === index}
          onToggle={() => setOpenIndex(openIndex === index ? null : index)}
        />
      ))}
    </div>
  );
}

function FaqRow({
  id,
  item,
  open,
  onToggle,
}: {
  id: string;
  item: Faq;
  open: boolean;
  onToggle: () => void;
}) {
  const contentRef = useRef<HTMLDivElement>(null);

  return (
    <div className="group bg-ink-raised/60">
      <h3>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={`${id}-panel`}
          id={`${id}-button`}
          className="flex w-full items-start justify-between gap-4 px-4 py-4 text-left transition-colors duration-200 hover:bg-surface-hover sm:px-5 sm:py-5"
        >
          <span className="text-[14.5px] font-medium leading-snug text-fg sm:text-[15px]">
            {item.question}
          </span>
          <span
            aria-hidden="true"
            className={cn(
              "mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-md border border-line text-fg-subtle transition-[transform,color,border-color] duration-300",
              open && "rotate-180 border-line-strong text-fg",
            )}
          >
            <ChevronDownIcon className="h-3.5 w-3.5" />
          </span>
        </button>
      </h3>

      <div
        id={`${id}-panel`}
        role="region"
        aria-labelledby={`${id}-button`}
        hidden={!open}
        className="px-4 pb-4 sm:px-5 sm:pb-5"
      >
        <div
          ref={contentRef}
          className="max-w-3xl whitespace-pre-line text-[13.5px] leading-relaxed text-fg-muted"
        >
          {item.answer}
        </div>
      </div>
    </div>
  );
}
