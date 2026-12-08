/**
 * Route-level loading UI. Next streams this immediately while the server
 * component resolves its Mongo reads, so the hero is never blocked by data.
 */
export default function Loading() {
  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-16 sm:px-6 lg:px-8">
      <div className="skeleton h-3 w-28 rounded-full" />
      <div className="mt-6 space-y-3">
        <div className="skeleton h-9 w-full max-w-2xl rounded-lg" />
        <div className="skeleton h-9 w-4/5 max-w-xl rounded-lg" />
      </div>
      <div className="mt-5 space-y-2">
        <div className="skeleton h-3 w-full max-w-md rounded-full" />
        <div className="skeleton h-3 w-3/4 max-w-sm rounded-full" />
      </div>
      <div className="mt-10 flex gap-3">
        <div className="skeleton h-12 w-44 rounded-xl" />
        <div className="skeleton h-12 w-36 rounded-xl" />
      </div>
      <div className="mt-16 grid gap-4 md:grid-cols-3">
        {Array.from({ length: 3 }).map((_, index) => (
          <div key={index} className="card p-6">
            <div className="skeleton h-4 w-24 rounded-full" />
            <div className="skeleton mt-4 h-4 w-full rounded-md" />
            <div className="skeleton mt-2 h-4 w-4/5 rounded-md" />
          </div>
        ))}
      </div>
    </div>
  );
}
