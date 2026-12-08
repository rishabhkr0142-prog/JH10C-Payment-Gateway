import { formatNumber } from "@/lib/utils";
import type { SiteStats } from "@/lib/types";

/**
 * Live database counters.
 *
 * Shows ONLY real counts from MongoDB (zero baselines, zero invented numbers).
 * Stats equal to 0 are omitted; if all stats are 0, the entire strip is hidden.
 */
export function StatsStrip({ stats }: { stats: SiteStats }) {
  const items = [
    { label: "Paid orders", value: stats.paidOrders },
    { label: "Merchants", value: stats.activeMerchants },
  ].filter((item) => item.value > 0);

  if (items.length === 0) return null;

  return (
    <section aria-label="Live platform statistics" className="relative border-y border-line bg-ink-raised">
      <div className="mx-auto w-full max-w-6xl px-5 sm:px-6 lg:px-8">
        <dl
          className={`grid grid-cols-1 divide-y divide-line sm:divide-x sm:divide-y-0 ${
            items.length === 1 ? "sm:grid-cols-1" : "sm:grid-cols-2"
          }`}
        >
          {items.map((item) => (
            <div key={item.label} className="flex flex-col items-center gap-1.5 px-4 py-7 sm:py-9">
              <dt className="order-2 font-mono text-[10.5px] uppercase tracking-[0.18em] text-fg-subtle">
                {item.label}
              </dt>
              <dd className="order-1 text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">
                {formatNumber(item.value)}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
