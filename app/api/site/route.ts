import { NextResponse } from "next/server";
import { getApprovedReviews, getSiteSettings, getSiteStats } from "@/lib/data";
import { defaultSettings } from "@/lib/defaults";
import { log } from "@/lib/logging";
import type { ApiError, PublicReview, PublicSettings, SiteSettings, SiteStats } from "@/lib/types";

/**
 * GET /api/site
 *
 * Public, cacheable snapshot of settings, real DB stats, and approved reviews.
 * `upiId` is stripped by construction (PublicSettings omits it).
 */

export const revalidate = 60;

export interface SitePayload {
  settings: PublicSettings;
  stats: SiteStats;
  reviews: PublicReview[];
}

export async function GET() {
  try {
    const [settingsResult, stats, reviews] = await Promise.all([
      getSiteSettings(),
      getSiteStats(),
      getApprovedReviews(),
    ]);
    const settings: SiteSettings = settingsResult ?? { ...defaultSettings() };

    const { upiId: _hidden, updatedAt: _ts, ...publicSettings } = settings;

    const payload: SitePayload = {
      settings: publicSettings,
      stats,
      reviews,
    };

    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
      },
    });
  } catch (error) {
    log.error("api/site", "Failed to build public payload", error);
    return NextResponse.json<ApiError>(
      { error: "Unable to load site data." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
