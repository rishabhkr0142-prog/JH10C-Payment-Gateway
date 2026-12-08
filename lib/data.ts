import "server-only";

import { cache } from "react";
import { COLLECTIONS, getDb } from "@/lib/db";
import { ordersCollection } from "@/lib/models/orders";
import { listAllReviewsForAdmin, listApprovedReviews } from "@/lib/models/reviews";
import { readSiteSettings, toSiteSettings } from "@/lib/models/siteSettings";
import type { AdminReview, PublicReview, SiteStats } from "@/lib/types";

/**
 * Server-only data access used by pages.
 *
 * Everything is wrapped in React `cache()` so a single render pass hits Mongo
 * once per resource. When `MONGODB_URI` is absent, helpers degrade cleanly
 * without inventing fake data.
 */

function databaseConfigured(): boolean {
  return Boolean(process.env.MONGODB_URI);
}

export const getSiteSettings = cache(async () => {
  if (!databaseConfigured()) return null;

  try {
    const document = await readSiteSettings();
    return toSiteSettings(document);
  } catch (error) {
    console.error("[data] Failed to load site settings:", error);
    return null;
  }
});

export const getApprovedReviews = cache(async (): Promise<PublicReview[]> => {
  if (!databaseConfigured()) return [];

  try {
    return await listApprovedReviews();
  } catch (error) {
    console.error("[data] Failed to load approved reviews:", error);
    return [];
  }
});

export const getAdminReviews = cache(async (): Promise<AdminReview[]> => {
  if (!databaseConfigured()) return [];

  try {
    return await listAllReviewsForAdmin();
  } catch (error) {
    console.error("[data] Failed to load admin reviews:", error);
    return [];
  }
});

/**
 * Real database counts only. Zero baselines, zero invented floors.
 */
export const getSiteStats = cache(async (): Promise<SiteStats> => {
  let paidOrders = 0;
  let activeMerchants = 0;

  if (databaseConfigured()) {
    try {
      const [orders, db] = await Promise.all([ordersCollection(), getDb()]);
      const [paid, merchants] = await Promise.all([
        orders.countDocuments({ status: "paid" }),
        db.collection(COLLECTIONS.merchants).countDocuments({ status: "approved" }),
      ]);
      paidOrders = paid;
      activeMerchants = merchants;
    } catch (error) {
      console.error("[data] Failed to count orders/merchants:", error);
    }
  }

  return {
    paidOrders,
    activeMerchants,
  };
});
