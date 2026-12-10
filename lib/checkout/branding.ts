import type {
  CheckoutThemeMode,
  MerchantCheckoutBranding,
  MerchantDocument,
} from "../models/gateway-types";
import { sanitizeCheckoutStoreName } from "./display.ts";

/**
 * Pure checkout branding validation, WCAG 2.1 contrast math (>= 4.5:1 button
 * text contrast), cooldown computation (72h), and scoped CSS theme tokens.
 *
 * Kept free of `"server-only"` and DB imports so Client previews, API routes,
 * `/pay/[orderId]`, and Node unit tests share identical behavior.
 */

export const BRANDING_COOLDOWN_HOURS = 72;
export const BRANDING_COOLDOWN_MS = BRANDING_COOLDOWN_HOURS * 60 * 60 * 1000;
export const MAX_STORE_NAME_LENGTH = 60;
export const MIN_STORE_NAME_LENGTH = 2;
export const MAX_SUPPORT_LINE_LENGTH = 120;
export const MAX_LOGO_URL_LENGTH = 300;
export const DEFAULT_BRAND_COLOR_DARK = "#ffffff";
export const DEFAULT_BRAND_COLOR_LIGHT = "#047857";
export const MIN_BUTTON_CONTRAST_RATIO = 4.5;

export interface CuratedBrandSwatch {
  label: string;
  hex: string;
}

export const CURATED_BRAND_SWATCHES: readonly CuratedBrandSwatch[] = [
  { label: "Monochrome White (Dark mode)", hex: "#ffffff" },
  { label: "Emerald Clearing", hex: "#047857" },
  { label: "Royal Cobalt", hex: "#1d4ed8" },
  { label: "Deep Violet", hex: "#6d28d9" },
  { label: "Crimson Alert", hex: "#b91c1c" },
  { label: "Deep Teal", hex: "#0f766e" },
  { label: "Slate Ink (Light mode)", hex: "#0f172a" },
  { label: "Obsidian Black (Light mode)", hex: "#000000" },
] as const;

export interface CheckoutBrandingView {
  storeName: string;
  logoUrl: string;
  brandColor: string;
  buttonTextColor: "#000000" | "#ffffff";
  mode: CheckoutThemeMode;
  supportLine: string;
  updatedAt: string | null;
}

export const DEFAULT_CHECKOUT_BRANDING: CheckoutBrandingView = {
  storeName: "Verified Store",
  logoUrl: "",
  brandColor: DEFAULT_BRAND_COLOR_DARK,
  buttonTextColor: "#000000",
  mode: "dark",
  supportLine: "",
  updatedAt: null,
};

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const RESERVED_STORE_NAMES = new Set(["owner", "owner account", "admin"]);

export function stripPlainTextControlChars(value: string): string {
  return value.replace(/[\x00-\x1F\x7F]/g, " ").replace(/\s+/g, " ").trim();
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  if (!HEX_COLOR_RE.test(hex)) return null;
  return {
    r: Number.parseInt(hex.slice(1, 3), 16),
    g: Number.parseInt(hex.slice(3, 5), 16),
    b: Number.parseInt(hex.slice(5, 7), 16),
  };
}

function srgbToLinear(channel255: number): number {
  const s = channel255 / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(hex: string): number {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0;
  return (
    0.2126 * srgbToLinear(rgb.r) +
    0.7152 * srgbToLinear(rgb.g) +
    0.0722 * srgbToLinear(rgb.b)
  );
}

export function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export type BrandColorValidationResult =
  | {
      ok: true;
      hex: string;
      buttonTextColor: "#000000" | "#ffffff";
      ratio: number;
    }
  | {
      ok: false;
      error: string;
      ratio?: number;
    };

/**
 * Validates `brandColor` hex and enforces WCAG AA >= 4.5:1 button text contrast
 * plus visibility against the chosen checkout card surface (`#050505` dark / `#ffffff` light).
 *
 * Rules:
 * - In `dark` mode: `#ffffff` (monochrome default) uses `#000000` button text (21:1).
 *   Other colors use `#ffffff` button text and must achieve >= 4.5:1 against `#ffffff`
 *   and >= 2.2:1 against the `#050505` dark card background.
 * - In `light` mode: buttons use `#ffffff` text and must achieve >= 4.5:1 against
 *   both `#ffffff` text and the `#ffffff` light card surface.
 */
export function validateBrandColorContrast(
  rawColor: unknown,
  mode: CheckoutThemeMode,
): BrandColorValidationResult {
  if (typeof rawColor !== "string") {
    return { ok: false, error: "Brand color must be a valid #RRGGBB hex color." };
  }
  const normalized = rawColor.trim().toLowerCase();
  if (!HEX_COLOR_RE.test(normalized)) {
    return { ok: false, error: "Brand color must be a valid #RRGGBB hex color (for example #047857)." };
  }

  if (mode === "dark" && normalized === "#ffffff") {
    return {
      ok: true,
      hex: "#ffffff",
      buttonTextColor: "#000000",
      ratio: 21,
    };
  }

  const ratioAgainstWhite = contrastRatio(normalized, "#ffffff");
  if (ratioAgainstWhite < MIN_BUTTON_CONTRAST_RATIO) {
    return {
      ok: false,
      ratio: Number(ratioAgainstWhite.toFixed(2)),
      error: `Brand color ${normalized} has low button text contrast (${ratioAgainstWhite.toFixed(2)}:1; minimum 4.5:1 required). Pick a darker color${mode === "dark" ? " or #ffffff" : ""}.`,
    };
  }

  if (mode === "dark") {
    const surfaceRatio = contrastRatio(normalized, "#050505");
    if (surfaceRatio < 2.2) {
      return {
        ok: false,
        ratio: Number(surfaceRatio.toFixed(2)),
        error: `Brand color ${normalized} is too dark to stand out on dark checkout (${surfaceRatio.toFixed(2)}:1 against background). Choose a brighter accent or #ffffff.`,
      };
    }
  }

  return {
    ok: true,
    hex: normalized,
    buttonTextColor: "#ffffff",
    ratio: Number(ratioAgainstWhite.toFixed(2)),
  };
}

function isBlockedLogoHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (!lower || !lower.includes(".")) return true;
  if (lower === "localhost" || lower.endsWith(".local") || lower.endsWith(".internal")) return true;
  if (lower.startsWith("[") || /^\d+$/.test(lower) || /^0x[0-9a-f]+$/i.test(lower)) return true;

  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4Match) {
    const [a, b] = ipv4Match.slice(1).map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  return false;
}

export type LogoUrlValidationResult =
  | { ok: true; value: string }
  | { ok: false; error: string };

/** Accepts empty string or strict https:// image URL up to 300 chars; blocks data:/javascript:/http:/SVG. */
export function validateLogoUrl(raw: unknown): LogoUrlValidationResult {
  if (raw === undefined || raw === null || raw === "") {
    return { ok: true, value: "" };
  }
  if (typeof raw !== "string") {
    return { ok: false, error: "Logo URL must be a string." };
  }
  if (/[\x00-\x1F\x7F]/.test(raw)) {
    return { ok: false, error: "Logo URL contains invalid characters." };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: "" };
  }
  if (trimmed.length > MAX_LOGO_URL_LENGTH) {
    return {
      ok: false,
      error: `Logo URL must be ${MAX_LOGO_URL_LENGTH} characters or fewer.`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Logo URL must be a valid https:// URL." };
  }

  if (parsed.protocol !== "https:") {
    return { ok: false, error: "Logo URL must start with https:// (http, data, and javascript URLs are blocked)." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "Logo URL must not contain embedded credentials." };
  }
  if (isBlockedLogoHost(parsed.hostname)) {
    return { ok: false, error: "Logo URL must use a public HTTPS domain." };
  }
  if (/\.svg$/i.test(parsed.pathname)) {
    return { ok: false, error: "SVG logos are not allowed; use a PNG, JPG, or WebP https:// image URL." };
  }

  return { ok: true, value: parsed.toString() };
}

export interface ValidatedBrandingInput {
  storeName: string;
  logoUrl: string;
  brandColor: string;
  mode: CheckoutThemeMode;
  supportLine: string;
  isReset: boolean;
}

export type BrandingPayloadValidation =
  | { ok: true; value: ValidatedBrandingInput }
  | { ok: false; error: string };

const ALLOWED_PAYLOAD_KEYS = new Set([
  "storeName",
  "logoUrl",
  "brandColor",
  "mode",
  "supportLine",
  "reset",
]);

export function validateCheckoutBrandingPayload(
  raw: unknown,
  fallbackStoreName: string,
): BrandingPayloadValidation {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, error: "Invalid request body." };
  }

  const record = raw as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!ALLOWED_PAYLOAD_KEYS.has(key)) {
      return { ok: false, error: `Unknown field "${key}".` };
    }
  }

  const safeFallbackName = sanitizeCheckoutStoreName([fallbackStoreName], "Verified Store");

  if (record.reset === true) {
    return {
      ok: true,
      value: {
        storeName: safeFallbackName,
        logoUrl: "",
        brandColor: DEFAULT_BRAND_COLOR_DARK,
        mode: "dark",
        supportLine: "",
        isReset: true,
      },
    };
  }

  if (record.mode !== "dark" && record.mode !== "light") {
    return { ok: false, error: "Mode must be either \"dark\" or \"light\"." };
  }
  const mode: CheckoutThemeMode = record.mode;

  if (typeof record.storeName !== "string") {
    return { ok: false, error: "Store name is required." };
  }
  const cleanName = stripPlainTextControlChars(record.storeName);
  if (cleanName.length < MIN_STORE_NAME_LENGTH || cleanName.length > MAX_STORE_NAME_LENGTH) {
    return {
      ok: false,
      error: `Store name must be between ${MIN_STORE_NAME_LENGTH} and ${MAX_STORE_NAME_LENGTH} characters.`,
    };
  }
  if (RESERVED_STORE_NAMES.has(cleanName.toLowerCase())) {
    return { ok: false, error: "Choose a store name visible to buyers (reserved role names are not allowed)." };
  }

  const colorCheck = validateBrandColorContrast(record.brandColor, mode);
  if (!colorCheck.ok) {
    return { ok: false, error: colorCheck.error };
  }

  const logoCheck = validateLogoUrl(record.logoUrl);
  if (!logoCheck.ok) {
    return { ok: false, error: logoCheck.error };
  }

  if (record.supportLine !== undefined && record.supportLine !== null && typeof record.supportLine !== "string") {
    return { ok: false, error: "Support line must be text." };
  }
  const cleanSupportLine = stripPlainTextControlChars(
    typeof record.supportLine === "string" ? record.supportLine : "",
  );
  if (cleanSupportLine.length > MAX_SUPPORT_LINE_LENGTH) {
    return {
      ok: false,
      error: `Support line must be ${MAX_SUPPORT_LINE_LENGTH} characters or fewer.`,
    };
  }

  return {
    ok: true,
    value: {
      storeName: cleanName,
      logoUrl: logoCheck.value,
      brandColor: colorCheck.hex,
      mode,
      supportLine: cleanSupportLine,
      isReset: false,
    },
  };
}

export interface BrandingCooldownState {
  inCooldown: boolean;
  nextChangeAt: string | null;
  remainingMs: number;
}

export function computeBrandingCooldown(
  lastBrandingChangeAt: Date | string | null | undefined,
  isSuperAdmin: boolean,
  nowMs = Date.now(),
): BrandingCooldownState {
  if (isSuperAdmin || !lastBrandingChangeAt) {
    return { inCooldown: false, nextChangeAt: null, remainingMs: 0 };
  }

  const lastMs = new Date(lastBrandingChangeAt).getTime();
  if (!Number.isFinite(lastMs)) {
    return { inCooldown: false, nextChangeAt: null, remainingMs: 0 };
  }

  const nextMs = lastMs + BRANDING_COOLDOWN_MS;
  const remainingMs = Math.max(0, nextMs - nowMs);
  if (remainingMs === 0) {
    return { inCooldown: false, nextChangeAt: null, remainingMs: 0 };
  }

  return {
    inCooldown: true,
    nextChangeAt: new Date(nextMs).toISOString(),
    remainingMs,
  };
}

/** Resolves merchant checkout branding with safe defaults when unconfigured or invalid. */
export function resolveMerchantCheckoutBranding(
  merchant:
    | Pick<MerchantDocument, "checkoutBranding" | "branding" | "businessName" | "discordUsername">
    | null
    | undefined,
  orderNameSnapshot?: string | null,
): CheckoutBrandingView {
  const saved: Partial<MerchantCheckoutBranding> = merchant?.checkoutBranding ?? {};
  const mode: CheckoutThemeMode = saved.mode === "light" ? "light" : "dark";
  const storeName = sanitizeCheckoutStoreName(
    [
      saved.storeName,
      merchant?.branding?.name,
      merchant?.businessName,
      orderNameSnapshot,
      merchant?.discordUsername,
    ],
    DEFAULT_CHECKOUT_BRANDING.storeName,
  );

  const fallbackColor =
    mode === "light" ? DEFAULT_BRAND_COLOR_LIGHT : DEFAULT_BRAND_COLOR_DARK;
  const colorCandidate =
    saved.brandColor || merchant?.branding?.color || fallbackColor;
  const colorCheck = validateBrandColorContrast(colorCandidate, mode);
  const brandColor = colorCheck.ok ? colorCheck.hex : fallbackColor;
  const buttonTextColor = colorCheck.ok
    ? colorCheck.buttonTextColor
    : mode === "light"
      ? "#ffffff"
      : "#000000";

  const logoCandidate = saved.logoUrl ?? merchant?.branding?.logoUrl ?? "";
  const logoCheck = validateLogoUrl(logoCandidate);
  const logoUrl = logoCheck.ok ? logoCheck.value : "";

  const cleanSupport = stripPlainTextControlChars(saved.supportLine ?? "").slice(
    0,
    MAX_SUPPORT_LINE_LENGTH,
  );

  return {
    storeName,
    logoUrl,
    brandColor,
    buttonTextColor,
    mode,
    supportLine: cleanSupport,
    updatedAt: saved.updatedAt ?? null,
  };
}

/** Scoped CSS custom properties applied to `PayCheckout` (works across all site themes and in live preview). */
export function getCheckoutThemeCssVars(
  branding: Pick<CheckoutBrandingView, "mode" | "brandColor" | "buttonTextColor">,
): Record<string, string> {
  const isLight = branding.mode === "light";
  const colorCheck = validateBrandColorContrast(branding.brandColor, branding.mode);
  const safeAccent = colorCheck.ok
    ? colorCheck.hex
    : isLight
      ? DEFAULT_BRAND_COLOR_LIGHT
      : DEFAULT_BRAND_COLOR_DARK;
  const safeOnAccent = colorCheck.ok
    ? colorCheck.buttonTextColor
    : isLight
      ? "#ffffff"
      : "#000000";

  // Keep link/highlight foreground readable (>= 4.5:1) against the card background.
  const cardBgHex = isLight ? "#ffffff" : "#050505";
  const accentFgReadable =
    contrastRatio(safeAccent, cardBgHex) >= MIN_BUTTON_CONTRAST_RATIO
      ? safeAccent
      : isLight
        ? "#0b132b"
        : "#ffffff";

  if (isLight) {
    return {
      colorScheme: "light",
      "--ds-ink": "#f4f6f9",
      "--ds-ink-raised": "#ffffff",
      "--ds-ink-soft": "#eef2f6",
      "--ds-surface": "rgba(11, 19, 43, 0.035)",
      "--ds-surface-hover": "rgba(11, 19, 43, 0.065)",
      "--ds-surface-active": "rgba(11, 19, 43, 0.1)",
      "--ds-line": "#d5dde8",
      "--ds-line-strong": "#94a3b8",
      "--ds-line-soft": "#e5ebf2",
      "--ds-fg": "#0b132b",
      "--ds-fg-muted": "#334155",
      "--ds-fg-subtle": "#475569",
      "--ds-card-bg": "#ffffff",
      "--ds-card-shadow": "0 8px 28px -12px rgba(15, 23, 42, 0.14)",
      "--ds-accent": safeAccent,
      "--ds-accent-hover": safeAccent,
      "--ds-on-accent": safeOnAccent,
      "--ds-accent-fg": accentFgReadable,
      "--ds-accent-soft": "rgba(15, 23, 42, 0.06)",
      "--ds-btn-shadow": "0 8px 20px -8px rgba(15, 23, 42, 0.35)",
      "--ds-focus-ring": safeAccent,
      "--ds-success": "#047857",
      "--ds-danger": "#b91c1c",
    };
  }

  return {
    colorScheme: "dark",
    "--ds-ink": "#000000",
    "--ds-ink-raised": "#050505",
    "--ds-ink-soft": "#0a0a0a",
    "--ds-surface": "rgba(255, 255, 255, 0.03)",
    "--ds-surface-hover": "rgba(255, 255, 255, 0.06)",
    "--ds-surface-active": "rgba(255, 255, 255, 0.09)",
    "--ds-line": "#222222",
    "--ds-line-strong": "#333333",
    "--ds-line-soft": "#191919",
    "--ds-fg": "#ffffff",
    "--ds-fg-muted": "#b0b0b0",
    "--ds-fg-subtle": "#949494",
    "--ds-card-bg": "#050505",
    "--ds-card-shadow": "0 14px 36px -14px rgba(0, 0, 0, 0.75)",
    "--ds-accent": safeAccent,
    "--ds-accent-hover": safeAccent,
    "--ds-on-accent": safeOnAccent,
    "--ds-accent-fg": accentFgReadable,
    "--ds-accent-soft": "rgba(255, 255, 255, 0.07)",
    "--ds-btn-shadow": "0 8px 24px -8px rgba(255, 255, 255, 0.2)",
    "--ds-focus-ring": safeAccent === "#ffffff" ? "#ffffff" : safeAccent,
    "--ds-success": "#4ade80",
    "--ds-danger": "#f87171",
  };
}

export function diffBrandingChangedFields(
  prev: Pick<CheckoutBrandingView, "storeName" | "logoUrl" | "brandColor" | "mode" | "supportLine">,
  next: ValidatedBrandingInput,
): string[] {
  const changed: string[] = [];
  if (next.isReset) changed.push("reset");
  if (prev.storeName !== next.storeName) changed.push("storeName");
  if (prev.logoUrl !== next.logoUrl) changed.push("logoUrl");
  if (prev.brandColor.toLowerCase() !== next.brandColor.toLowerCase()) changed.push("brandColor");
  if (prev.mode !== next.mode) changed.push("mode");
  if (prev.supportLine !== next.supportLine) changed.push("supportLine");
  return changed.length > 0 ? changed : ["saved"];
}
