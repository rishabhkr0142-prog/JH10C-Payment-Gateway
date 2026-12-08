/**
 * Design system registry.
 *
 * Keeps the original Monochrome design (`noir-mono`) plus 4 distinct
 * color/typography/layout designs crafted using UI/UX Pro Max & Frontend Design
 * principles:
 *   1. emerald-ledger  — Crisp light fintech (Alabaster + Pine Ink + Emerald)
 *   2. cobalt-swiss    — Architectural Swiss editorial (Porcelain + Royal Cobalt + Signal Orange)
 *   3. violet-aurora   — Deep space aurora glass (Midnight Indigo + Electric Violet + Cyan)
 *   4. amber-obsidian  — Luxury editorial vault (Warm Obsidian + Ivory + Champagne Gold)
 */

export type DesignId =
  | "noir-mono"
  | "emerald-ledger"
  | "cobalt-swiss"
  | "violet-aurora"
  | "amber-obsidian";

export interface DesignMeta {
  id: DesignId;
  name: string;
  shortName: string;
  tagline: string;
  mode: "dark" | "light";
  isNew: boolean;
  fontSummary: string;
  layoutSummary: string;
  description: string;
  swatches: {
    bg: string;
    surface: string;
    accent: string;
    accent2: string;
    fg: string;
  };
}

export const DEFAULT_DESIGN_ID: DesignId = "noir-mono";

export const DESIGN_STORAGE_KEY = "jh10c-design";
export const DESIGN_COOKIE_KEY = "jh10c-design";

export const DESIGN_THEMES: readonly DesignMeta[] = [
  {
    id: "noir-mono",
    name: "Noir Monochrome",
    shortName: "Noir Mono",
    tagline: "Original pure black & white",
    mode: "dark",
    isNew: false,
    fontSummary: "Geist Sans + Geist Mono",
    layoutSummary: "Centered hero · 1px grid · Hairline cards",
    description:
      "The baseline monochrome architecture: pure #000000 canvas, crisp white ink, and zero colour distraction.",
    swatches: {
      bg: "#000000",
      surface: "#0a0a0a",
      accent: "#ffffff",
      accent2: "#a1a1a1",
      fg: "#ffffff",
    },
  },
  {
    id: "emerald-ledger",
    name: "Emerald Ledger",
    shortName: "Emerald Light",
    tagline: "Crisp institutional UPI fintech",
    mode: "light",
    isNew: true,
    fontSummary: "Plus Jakarta Sans + JetBrains Mono",
    layoutSummary: "Split hero + live UTR card · Soft elevated surfaces",
    description:
      "Daylight financial clarity built on mint-alabaster surfaces, deep pine ink, and verified emerald clearing accents.",
    swatches: {
      bg: "#F6FBF9",
      surface: "#FFFFFF",
      accent: "#047857",
      accent2: "#0F766E",
      fg: "#071F18",
    },
  },
  {
    id: "cobalt-swiss",
    name: "Cobalt Swiss",
    shortName: "Cobalt Swiss",
    tagline: "Architectural print & royal cobalt",
    mode: "light",
    isNew: true,
    fontSummary: "Space Grotesk + Public Sans + IBM Plex Mono",
    layoutSummary: "Asymmetric editorial hero · Sharp 4px grid & offset hover",
    description:
      "Precision Swiss grid geometry with International Cobalt primary actions, warm porcelain paper, and signal-orange live markers.",
    swatches: {
      bg: "#F7F8FC",
      surface: "#FFFFFF",
      accent: "#1D4ED8",
      accent2: "#9A3412",
      fg: "#0B132B",
    },
  },
  {
    id: "violet-aurora",
    name: "Midnight Violet Aurora",
    shortName: "Violet Aurora",
    tagline: "Deep-space glass & electric cyan",
    mode: "dark",
    isNew: true,
    fontSummary: "Outfit + DM Sans + JetBrains Mono",
    layoutSummary: "Aurora mesh spotlight · Rounded glass cards & pill CTAs",
    description:
      "Luminous midnight indigo canvas lit by dual violet-and-cyan aurora gradients, frosted glass elevation, and rounded pill geometry.",
    swatches: {
      bg: "#070815",
      surface: "#0E1022",
      accent: "#7C3AED",
      accent2: "#22D3EE",
      fg: "#F4F6FF",
    },
  },
  {
    id: "amber-obsidian",
    name: "Sovereign Amber Gold",
    shortName: "Amber Gold",
    tagline: "Luxury dark vault & champagne gold",
    mode: "dark",
    isNew: true,
    fontSummary: "Playfair Display + Manrope + JetBrains Mono",
    layoutSummary: "Editorial serif display · Bronze hairlines & warm spotlight",
    description:
      "High-craft luxury dark theme pairing Playfair Display serif headlines with brushed bronze borders and champagne-gold accents.",
    swatches: {
      bg: "#0C0A08",
      surface: "#15120E",
      accent: "#F59E0B",
      accent2: "#FBBF24",
      fg: "#FAF5EC",
    },
  },
] as const;

const DESIGN_MAP = new Map<string, DesignMeta>(DESIGN_THEMES.map((item) => [item.id, item]));

export function isValidDesignId(value: string | null | undefined): value is DesignId {
  return typeof value === "string" && DESIGN_MAP.has(value);
}

export function getDesignMeta(id: DesignId): DesignMeta {
  return DESIGN_MAP.get(id) ?? DESIGN_THEMES[0];
}
