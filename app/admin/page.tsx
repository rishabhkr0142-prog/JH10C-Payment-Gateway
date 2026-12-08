import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { getAdminReviews, getSiteSettings, getSiteStats } from "@/lib/data";
import { formatNumber } from "@/lib/utils";

/**
 * Admin overview. Server component: reads real DB counts and links into editors.
 */

export const dynamic = "force-dynamic";

export default async function AdminHomePage() {
  const [reviews, stats, settings] = await Promise.all([
    getAdminReviews(),
    getSiteStats(),
    getSiteSettings(),
  ]);

  const pendingReviews = reviews.filter((review) => review.status === "pending").length;
  const approvedReviews = reviews.filter((review) => review.status === "approved").length;

  return (
    <div className="space-y-6">
      <div>
        <Badge tone="line">Control room</Badge>
        <h1 className="mt-3 text-2xl font-semibold tracking-[-0.035em] sm:text-3xl">Overview</h1>
        <p className="mt-1.5 max-w-xl text-[13.5px] leading-relaxed text-fg-muted">
          Live database metrics and configuration. Saves in settings or review moderation revalidate
          the landing page immediately.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Metric label="Paid orders" value={formatNumber(stats.paidOrders)} />
        <Metric label="Merchants" value={formatNumber(stats.activeMerchants)} />
        <Metric label="Pending reviews" value={formatNumber(pendingReviews)} href="/admin/reviews" />
        <Metric label="Approved reviews" value={formatNumber(approvedReviews)} href="/admin/reviews" />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <ActionCard
          href="/admin/settings"
          title="Site settings"
          body="Site name, hero copy, announcement bar, support links, FAQ, and features."
          meta={settings ? "Configured" : "Using defaults"}
        />
        <ActionCard
          href="/admin/reviews"
          title="Reviews moderation"
          body="Approve, reject, or delete merchant reviews before they appear on the landing page."
          meta={`${reviews.length} total`}
        />
      </div>
    </div>
  );
}

function Metric({ label, value, href }: { label: string; value: string; href?: string }) {
  const body = (
    <div className="card p-4">
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">{label}</p>
      <p className="mt-1.5 text-2xl font-semibold tabular-nums tracking-tight">{value}</p>
    </div>
  );

  return href ? (
    <Link href={href} className="block transition-opacity hover:opacity-80">
      {body}
    </Link>
  ) : (
    body
  );
}

function ActionCard({
  href,
  title,
  body,
  meta,
}: {
  href: string;
  title: string;
  body: string;
  meta: string;
}) {
  return (
    <Link
      href={href}
      className="card card-interactive group flex flex-col p-5 focus-visible:outline-offset-4"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-fg">{title}</h2>
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">{meta}</span>
      </div>
      <p className="mt-1.5 text-[12.5px] leading-relaxed text-fg-muted">{body}</p>
      <span className="mt-4 inline-flex items-center gap-1 text-[12.5px] text-fg-muted transition-colors group-hover:text-fg">
        Open
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
          <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    </Link>
  );
}
