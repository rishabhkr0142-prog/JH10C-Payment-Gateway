import "server-only";

import type { Collection, Db } from "mongodb";
import { COLLECTIONS, getDb } from "@/lib/db";
import { BRAND, normalizeLegacyBrandText } from "@/lib/brand";
import type { Faq, Feature, SiteSettings } from "@/lib/types";

/**
 * `siteSettings` is a single-document collection.
 * Every read uses the fixed key below, so the document id is stable.
 */
export interface SiteSettingsDocument extends SiteSettings {
  key: "global";
}

export const SITE_SETTINGS_KEY = "global" as const;

export async function siteSettingsCollection(): Promise<Collection<SiteSettingsDocument>> {
  const db: Db = await getDb();
  return db.collection<SiteSettingsDocument>(COLLECTIONS.siteSettings);
}

/** Returns the settings document, or null when not yet created. */
export async function readSiteSettings(): Promise<SiteSettingsDocument | null> {
  const collection = await siteSettingsCollection();
  return collection.findOne({ key: SITE_SETTINGS_KEY });
}

/**
 * Upsert the singleton settings document.
 * Only the fields we own are written; unknown keys are preserved.
 */
export async function writeSiteSettings(
  patch: Partial<Omit<SiteSettings, "updatedAt">>,
): Promise<SiteSettingsDocument> {
  const collection = await siteSettingsCollection();
  const updatedAt = new Date().toISOString();

  const document = await collection.findOneAndUpdate(
    { key: SITE_SETTINGS_KEY },
    { $set: { ...patch, updatedAt } },
    { upsert: true, returnDocument: "after", includeResultMetadata: false },
  );

  if (!document) throw new Error("Failed to persist site settings.");
  return document;
}

/** Normalises arrays that may have been edited by hand in Atlas. */
export function normaliseFaqs(value: unknown): Faq[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      const entry = item as Partial<Faq>;
      return {
        question: String(entry?.question ?? "").trim(),
        answer: String(entry?.answer ?? "").trim(),
      };
    })
    .filter((item) => item.question.length > 0 && item.answer.length > 0);
}

export function normaliseFeatures(value: unknown): Feature[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      const entry = item as Partial<Feature>;
      return {
        icon: entry?.icon ?? "bolt",
        title: String(entry?.title ?? "").trim(),
        description: String(entry?.description ?? "").trim(),
      } as Feature;
    })
    .filter((item) => item.title.length > 0);
}

/** Strips Mongo-only fields and normalizes legacy brand strings cleanly. */
export function toSiteSettings(document: SiteSettingsDocument | null): SiteSettings | null {
  if (!document) return null;
  const rawName = (document.siteName ?? "").trim();
  const normalizedSiteName =
    !rawName || /^UPI\s+PAYGATE$/i.test(rawName) ? BRAND.name : rawName;
  return {
    siteName: normalizedSiteName,
    heroTitle: document.heroTitle,
    heroSubtitle: document.heroSubtitle,
    announcementBar: {
      enabled: Boolean(document.announcementBar?.enabled),
      text: document.announcementBar?.text ?? "",
      href: document.announcementBar?.href ?? "",
    },
    whatsappLink: document.whatsappLink ?? "",
    discordLink: document.discordLink ?? "",
    supportEmail: document.supportEmail ?? "",
    upiId: document.upiId ?? "",
    features: normaliseFeatures(document.features),
    faqs: normaliseFaqs(document.faqs).map((item) => ({
      question: normalizeLegacyBrandText(item.question),
      answer: normalizeLegacyBrandText(item.answer),
    })),
    updatedAt: document.updatedAt,
  };
}
