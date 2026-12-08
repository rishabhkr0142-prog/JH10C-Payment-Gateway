import type { Faq, Feature, FeatureIcon, ReviewStatus } from "@/lib/types";

/**
 * Hand-rolled validation. No schema library, no extra bundle weight.
 * Every function returns either a clean value or an error string — never throws,
 * so API routes can map failures to a 400 without try/catch noise.
 */

export type Validated<T> = { ok: true; value: T } | { ok: false; error: string };

const LIMITS = {
  question: 200,
  answer: 1200,
  title: 60,
  featureDescription: 160,
  reviewText: 500,
} as const;

function text(value: unknown, max: number): string {
  return String(value ?? "").trim().slice(0, max);
}

/** Strips control characters and HTML angle brackets to enforce plain text. */
function sanitizePlainText(value: unknown, max: number): string {
  return String(value ?? "")
    .replace(/[<>]/g, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, max);
}

export function validateFaqs(raw: unknown): Faq[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      const entry = item as Partial<Faq>;
      return {
        question: text(entry.question, LIMITS.question),
        answer: text(entry.answer, LIMITS.answer),
      };
    })
    .filter((faq) => faq.question && faq.answer)
    .slice(0, 40);
}

const ICONS: FeatureIcon[] = ["bolt", "verify", "shield", "discord", "percent", "support"];

export function validateFeatures(raw: unknown): Feature[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      const entry = item as Partial<Feature>;
      const icon = ICONS.includes(entry.icon as FeatureIcon) ? (entry.icon as FeatureIcon) : "bolt";
      return {
        icon,
        title: text(entry.title, LIMITS.title),
        description: text(entry.description, LIMITS.featureDescription),
      };
    })
    .filter((feature) => feature.title)
    .slice(0, 12);
}

export interface SettingsPatch {
  siteName: string;
  heroTitle: string;
  heroSubtitle: string;
  announcementBar: { enabled: boolean; text: string; href: string };
  whatsappLink: string;
  discordLink: string;
  supportEmail: string;
  upiId: string;
  features: Feature[];
  faqs: Faq[];
}

export function validateSettingsPatch(raw: unknown): Validated<SettingsPatch> {
  if (typeof raw !== "object" || raw === null) {
    return { ok: false, error: "Invalid request body." };
  }
  const body = raw as Record<string, unknown>;
  const announcement = (body.announcementBar ?? {}) as Record<string, unknown>;

  const siteName = text(body.siteName, 60);
  if (siteName.length < 2) return { ok: false, error: "Site name is required." };

  const heroTitle = text(body.heroTitle, 160);
  if (heroTitle.length < 4) return { ok: false, error: "Hero title is required." };

  return {
    ok: true,
    value: {
      siteName,
      heroTitle,
      heroSubtitle: text(body.heroSubtitle, 320),
      announcementBar: {
        enabled: Boolean(announcement.enabled),
        text: text(announcement.text, 140),
        href: text(announcement.href, 300),
      },
      whatsappLink: text(body.whatsappLink, 300),
      discordLink: text(body.discordLink, 300),
      supportEmail: text(body.supportEmail, 160),
      upiId: text(body.upiId, 120),
      features: validateFeatures(body.features),
      faqs: validateFaqs(body.faqs),
    },
  };
}

export interface ReviewInput {
  rating: number;
  text: string;
}

export function validateReviewInput(raw: unknown): Validated<ReviewInput> {
  if (typeof raw !== "object" || raw === null) {
    return { ok: false, error: "Invalid request body." };
  }
  const body = raw as Record<string, unknown>;

  const parsedRating = Number(body.rating);
  if (!Number.isInteger(parsedRating) || parsedRating < 1 || parsedRating > 5) {
    return { ok: false, error: "Rating must be a whole number from 1 to 5." };
  }

  const cleanText = sanitizePlainText(body.text, LIMITS.reviewText);
  if (cleanText.length < 10) {
    return { ok: false, error: "Review text must be at least 10 characters." };
  }

  return {
    ok: true,
    value: {
      rating: parsedRating,
      text: cleanText,
    },
  };
}

export function validateReviewModeration(
  raw: unknown,
): Validated<{ id: string; status: Extract<ReviewStatus, "approved" | "rejected"> }> {
  if (typeof raw !== "object" || raw === null) {
    return { ok: false, error: "Invalid request body." };
  }
  const body = raw as Record<string, unknown>;
  const id = String(body.id ?? "").trim();
  const status = body.status;

  if (!id) {
    return { ok: false, error: "Missing review id." };
  }
  if (status !== "approved" && status !== "rejected") {
    return { ok: false, error: "Status must be approved or rejected." };
  }

  return { ok: true, value: { id, status } };
}
