/**
 * Dashboard-level loading UI.
 *
 * The root `app/loading.tsx` is a storefront skeleton (hero blocks, product
 * grid). Falling back to it inside `/dashboard` looks broken, so the merchant
 * area declares its own — matching the real page's stat tiles + panels.
 */
export default function DashboardLoading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading dashboard…</span>

      <div className="space-y-2">
        <div className="skeleton h-4 w-20 rounded-full" />
        <div className="skeleton h-8 w-56 max-w-full rounded-lg" />
        <div className="skeleton h-3 w-72 max-w-full rounded-full" />
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="card p-4">
            <div className="skeleton h-2.5 w-16 rounded-full" />
            <div className="skeleton mt-2.5 h-6 w-20 rounded" />
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {Array.from({ length: 2 }).map((_, index) => (
          <div key={index} className="card space-y-3 p-5">
            <div className="skeleton h-4 w-24 rounded" />
            <div className="skeleton h-11 w-full rounded-lg" />
            <div className="skeleton h-9 w-32 rounded-lg" />
            <div className="skeleton h-3 w-full rounded-full" />
          </div>
        ))}
      </div>

      <div className="card space-y-3 p-5">
        <div className="skeleton h-4 w-24 rounded" />
        <div className="skeleton h-10 w-full rounded-lg" />
        <div className="skeleton h-11 w-full rounded-lg" />
      </div>
    </div>
  );
}
