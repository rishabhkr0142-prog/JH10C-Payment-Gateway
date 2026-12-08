/**
 * Shared domain types.
 *
 * These are the only shapes that cross the DB -> server -> client boundary.
 * Keep them serialisable (no ObjectId, no Date) so components can render
 * them directly without hydration surprises.
 */

export type FeatureIcon =
  | "bolt"
  | "verify"
  | "shield"
  | "discord"
  | "percent"
  | "support";

export interface Feature {
  icon: FeatureIcon;
  title: string;
  description: string;
}

export interface Faq {
  question: string;
  answer: string;
}

export interface AnnouncementBar {
  enabled: boolean;
  text: string;
  href: string;
}

export type ReviewStatus = "pending" | "approved" | "rejected";

export interface PublicReview {
  id: string;
  authorName: string;
  rating: number;
  text: string;
  createdAt: string;
}

export interface AdminReview extends PublicReview {
  merchantId: string;
  status: ReviewStatus;
}

/** Full settings document. `upiId` never leaves the server. */
export interface SiteSettings {
  siteName: string;
  heroTitle: string;
  heroSubtitle: string;
  announcementBar: AnnouncementBar;
  whatsappLink: string;
  discordLink: string;
  supportEmail: string;
  upiId: string;
  features: Feature[];
  faqs: Faq[];
  updatedAt?: string;
}

/**
 * The public projection. Anything secret (UPI id, webhook secrets) must be
 * added to the Omit list, not filtered at the call site.
 */
export type PublicSettings = Omit<SiteSettings, "upiId" | "updatedAt">;

export interface SiteStats {
  paidOrders: number;
  activeMerchants: number;
}

export type ApiError = { error: string };
