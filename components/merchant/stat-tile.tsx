import { cn } from "@/lib/utils";

/** Numeric tile used across the merchant dashboard. */
export function StatTile({
  label,
  value,
  hint,
  className,
}: {
  label: string;
  value: string;
  hint?: string;
  className?: string;
}) {
  return (
    <div className={cn("card p-4", className)}>
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">{label}</p>
      <p className="mt-1.5 text-xl font-semibold tabular-nums tracking-tight sm:text-2xl">{value}</p>
      {hint ? <p className="mt-1 text-[11px] text-fg-subtle">{hint}</p> : null}
    </div>
  );
}
