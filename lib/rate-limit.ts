import "server-only";

import { COLLECTIONS, getDb } from "@/lib/db";

/**
 * Tiny fixed-window rate limiter backed by MongoDB.
 *
 * Why not Redis? Vercel's free tier gives us Atlas anyway, this is a handful of
 * writes per login attempt, and a single atomic update is all we need. It is
 * good enough to stop credential stuffing and UTR brute-force.
 *
 * Fixed-window (not sliding) is a deliberate simplification: it allows up to
 * 2× the limit across a window boundary, which is irrelevant for our thresholds.
 *
 * Fail-open policy: if Mongo is unreachable we *allow* the request but log it.
 * Failing closed would take the whole site down during an Atlas blip; the
 * downstream auth checks still apply.
 *
 * IMPLEMENTATION NOTE — why an aggregation pipeline instead of `$inc`:
 *
 * There is exactly one document per `key` (enforced by a unique index). A naive
 * `findOneAndUpdate({ key, windowStart }, { $inc: { count: 1 } }, { upsert: true })`
 * breaks on the window boundary: the filter no longer matches the existing
 * document, so it attempts an insert with a duplicate `key` and Mongo throws
 * E11000. A pipeline update does the "new window vs. same window" decision
 * inside the single atomic write, so there is no second document to collide.
 */

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  /** Epoch ms when the current window resets. */
  resetAt: number;
}

interface RateLimitDocument {
  key: string;
  count: number;
  windowStart: number;
  expireAt: Date;
}

export async function rateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  const now = Date.now();
  const windowMs = windowSeconds * 1000;
  const windowStart = now - (now % windowMs);
  const resetAt = windowStart + windowMs;
  const expireAt = new Date(resetAt + 60_000);

  try {
    const db = await getDb();
    const collection = db.collection<RateLimitDocument>(COLLECTIONS.rateLimits);

    const document = await collection.findOneAndUpdate(
      { key },
      [
        {
          $set: {
            // Same window → increment. New window (or brand new key) → start at 1.
            count: {
              $cond: [{ $eq: ["$windowStart", windowStart] }, { $add: ["$count", 1] }, 1],
            },
            windowStart,
            expireAt,
          },
        },
      ],
      { upsert: true, returnDocument: "after", includeResultMetadata: false },
    );

    const count = document?.count ?? 1;

    return {
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      resetAt,
    };
  } catch (error) {
    console.error("[rate-limit] Backend unavailable, allowing request:", error);
    return { allowed: true, remaining: limit, resetAt };
  }
}

/** Extracts a best-effort client IP from proxy headers Vercel sets. */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

/** Convenience for the common "a few keys, one request" case. */
export async function rateLimitAll(
  checks: Array<{ key: string; limit: number; windowSeconds: number }>,
): Promise<{ allowed: boolean; blockedBy?: string; retryAfterSeconds: number }> {
  for (const check of checks) {
    const result = await rateLimit(check.key, check.limit, check.windowSeconds);
    if (!result.allowed) {
      return {
        allowed: false,
        blockedBy: check.key,
        retryAfterSeconds: Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000)),
      };
    }
  }

  return { allowed: true, retryAfterSeconds: 0 };
}
