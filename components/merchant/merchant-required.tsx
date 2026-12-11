import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RefreshButton } from "@/components/ui/refresh-button";

export function DashboardPageHeader({
  eyebrow,
  title,
  description,
  stage,
}: {
  eyebrow: string;
  title: string;
  description: string;
  stage?: string;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 flex-1">
        <Badge tone="line">{eyebrow}</Badge>
        <h1 className="mt-3 text-2xl font-semibold tracking-[-0.035em] sm:text-3xl">{title}</h1>
        <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-fg-muted">{description}</p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 sm:pt-1">
        {stage ? (
          <span className="inline-flex h-9 w-fit items-center rounded-lg border border-line px-2.5 font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
            {stage}
          </span>
        ) : null}
        <RefreshButton />
      </div>
    </div>
  );
}

/** Alias sharing the exact same header + top-right RefreshButton for `/admin/*` pages. */
export const AdminPageHeader = DashboardPageHeader;

export function MerchantAccountRequired({ feature }: { feature: string }) {
  return (
    <div className="card space-y-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-fg">Merchant account required</h2>
        <Badge tone="line">Stage 1</Badge>
      </div>
      <p className="text-[13.5px] leading-relaxed text-fg-muted">
        You are signed in with Discord, but no merchant store profile is connected in this browser
        session yet. Create or sign in to a merchant account to manage {feature}.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button href="/dashboard" variant="primary" size="sm" className="w-full sm:w-auto">
          Request merchant access
        </Button>
        <Button href="/merchant-login" variant="secondary" size="sm" className="w-full sm:w-auto">
          Merchant sign in
        </Button>
      </div>
    </div>
  );
}
