import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[60vh] w-full max-w-6xl flex-col items-center justify-center px-5 py-20 text-center sm:px-6">
      <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-fg-subtle">Error 404</p>
      <h1 className="mt-4 text-4xl font-semibold tracking-[-0.04em] sm:text-5xl">
        This page does not exist.
      </h1>
      <p className="mt-3 max-w-md text-[14.5px] leading-relaxed text-fg-muted">
        The link may have moved or been removed.
      </p>
      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <Link
          href="/"
          className="ds-btn inline-flex h-11 items-center justify-center bg-accent px-5 text-sm font-medium text-on-accent transition-colors hover:bg-accent-hover"
        >
          Back to home
        </Link>
        <Link
          href="/docs"
          className="ds-btn inline-flex h-11 items-center justify-center border border-line-strong px-5 text-sm font-medium text-fg transition-colors hover:bg-surface-hover"
        >
          Read API docs
        </Link>
      </div>
    </div>
  );
}
