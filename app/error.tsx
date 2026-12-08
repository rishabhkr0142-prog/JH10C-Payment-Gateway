"use client";

import { useEffect } from "react";

/**
 * Global error boundary. Logs to the console (captured by Vercel) and offers a
 * retry without exposing the stack trace to visitors.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[app] Unhandled error:", error);
  }, [error]);

  return (
    <div className="mx-auto flex min-h-[60vh] w-full max-w-6xl flex-col items-center justify-center px-5 py-20 text-center sm:px-6">
      <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-fg-subtle">Something broke</p>
      <h1 className="mt-4 text-3xl font-semibold tracking-[-0.04em] sm:text-4xl">
        We hit an unexpected error.
      </h1>
      <p className="mt-3 max-w-md text-[14.5px] leading-relaxed text-fg-muted">
        Nothing was charged and no order was created. Try again, or message support if it keeps
        happening.
      </p>
      {error.digest ? (
        <p className="mt-3 font-mono text-[11px] text-fg-subtle">Ref: {error.digest}</p>
      ) : null}
      <button
        type="button"
        onClick={reset}
        className="ds-btn mt-8 inline-flex h-11 items-center justify-center bg-accent px-5 text-sm font-medium text-on-accent transition-colors hover:bg-accent-hover"
      >
        Try again
      </button>
    </div>
  );
}
