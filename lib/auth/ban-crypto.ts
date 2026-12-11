import { createHmac } from "node:crypto";
import type { BanIdentityType } from "../models/gateway-types";

/**
 * Pure identity hashing & display-masking helpers for `bans`.
 *
 * Uses HMAC-SHA256 keyed with server `AUTH_SECRET` so raw Discord IDs,
 * Google `sub`s, and email addresses are NEVER persisted in `bans` or returned
 * in admin lists/audit logs.
 *
 * Kept free of `"server-only"` and DB imports for direct Node test coverage.
 */

function getBanPepper(): string {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret || secret.length < 16) {
    throw new Error("AUTH_SECRET is required to hash banned identities.");
  }
  return secret;
}

export function normalizeBanIdentifier(type: BanIdentityType, rawValue: string): string {
  const trimmed = rawValue.trim();
  if (type === "discord") return trimmed;
  return trimmed.toLowerCase();
}

export function hashBanIdentity(type: BanIdentityType, rawValue: string): string {
  const normalized = normalizeBanIdentifier(type, rawValue);
  if (!normalized) {
    throw new Error("Cannot hash empty ban identifier.");
  }
  return createHmac("sha256", getBanPepper())
    .update(`${type}:${normalized}`, "utf8")
    .digest("hex");
}

export function maskBanEmailHint(email: string): string {
  const clean = email.trim().toLowerCase();
  const atIndex = clean.indexOf("@");
  if (atIndex <= 0) return "***";
  const local = clean.slice(0, atIndex);
  const domain = clean.slice(atIndex + 1);
  return `${local.slice(0, 1)}***@${domain}`;
}

export function buildBanDisplayHint(
  type: BanIdentityType,
  rawValue: string,
  readableLabel?: string | null,
): string {
  const label = (readableLabel ?? "").replace(/[\r\n\t]+/g, " ").trim();
  if (type === "discord") {
    if (label) {
      return `Discord: ${label.slice(0, 40)}`;
    }
    const digits = rawValue.trim();
    return `Discord: ****${digits.slice(-4)}`;
  }
  if (type === "google") {
    if (label && label.includes("@")) {
      return `Google: ${maskBanEmailHint(label)}`;
    }
    return "Google: Google account";
  }
  return `Email: ${maskBanEmailHint(rawValue)}`;
}
