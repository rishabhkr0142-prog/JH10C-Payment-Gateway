/**
 * Tiny structured logger. Keeps console output readable in `vercel logs`
 * without pulling in a logging dependency.
 */

type Level = "info" | "warn" | "error";

function emit(level: Level, scope: string, message: string, meta?: unknown): void {
  const line = `[${scope}] ${message}`;
  if (meta === undefined) {
    console[level](line);
  } else {
    console[level](line, meta);
  }
}

export const log = {
  info: (scope: string, message: string, meta?: unknown) => emit("info", scope, message, meta),
  warn: (scope: string, message: string, meta?: unknown) => emit("warn", scope, message, meta),
  error: (scope: string, message: string, meta?: unknown) => emit("error", scope, message, meta),
};

/** Never let a raw driver error reach the browser. */
export function publicError(error: unknown, fallback = "Something went wrong."): string {
  if (error instanceof Error && error.message === "UNAUTHENTICATED") return "Not signed in.";
  if (error instanceof Error && error.message === "FORBIDDEN") return "Not allowed.";
  return fallback;
}
