import type { Validated } from "@/lib/validation";

/**
 * Merchant-side validation. Kept in its own module so `lib/validation.ts` (store
 * products/settings) stays untouched.
 */

export interface MerchantSignupInput {
  email: string;
  password: string;
  upiId: string;
}

export interface MerchantLoginInput {
  email: string;
  password: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
/** VPA: `name@bank`. Deliberately tolerant — banks have wildly different rules. */
const UPI_RE = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z][a-zA-Z0-9.-]{1,64}$/;

const DISPOSABLE_HINT = /^(test|admin|example|dummy)@/i;

export function normaliseEmail(value: unknown): string {
  return String(value ?? "").trim().toLowerCase();
}

export function validateSignup(raw: unknown): Validated<MerchantSignupInput> {
  if (typeof raw !== "object" || raw === null) {
    return { ok: false, error: "Invalid request body." };
  }
  const body = raw as Record<string, unknown>;

  const email = normaliseEmail(body.email);
  if (!EMAIL_RE.test(email) || email.length > 254) {
    return { ok: false, error: "Enter a valid email address." };
  }
  if (DISPOSABLE_HINT.test(email)) {
    return { ok: false, error: "Please use a real email address." };
  }

  const password = String(body.password ?? "");
  if (password.length < 10) {
    return { ok: false, error: "Password must be at least 10 characters." };
  }
  if (password.length > 200) {
    return { ok: false, error: "Password is too long." };
  }

  const upiId = String(body.upiId ?? "").trim().toLowerCase();
  if (!UPI_RE.test(upiId)) {
    return { ok: false, error: "Enter a valid UPI ID, for example 9876543210@fam." };
  }

  return { ok: true, value: { email, password, upiId } };
}

export function validateLogin(raw: unknown): Validated<MerchantLoginInput> {
  if (typeof raw !== "object" || raw === null) {
    return { ok: false, error: "Invalid request body." };
  }
  const body = raw as Record<string, unknown>;

  const email = normaliseEmail(body.email);
  const password = String(body.password ?? "");

  // Same generic error for every malformed case — no field-level probing.
  if (!EMAIL_RE.test(email) || password.length === 0) {
    return { ok: false, error: "Invalid email or password." };
  }

  return { ok: true, value: { email, password } };
}

/** Branding patch (Stage 5 edits it; validated here so the model can trust it). */
export interface BrandingInput {
  name: string;
  logoUrl: string;
  color: string;
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function validateBranding(raw: unknown): Validated<BrandingInput> {
  if (typeof raw !== "object" || raw === null) {
    return { ok: false, error: "Invalid request body." };
  }
  const body = raw as Record<string, unknown>;

  const name = String(body.name ?? "").trim().slice(0, 60);
  if (name.length < 2) return { ok: false, error: "Brand name must be at least 2 characters." };

  const logoUrl = String(body.logoUrl ?? "").trim();
  if (logoUrl && !/^https:\/\/[^\s]+$/i.test(logoUrl)) {
    return { ok: false, error: "Logo URL must start with https://" };
  }

  const color = String(body.color ?? "#ffffff").trim();
  if (!HEX_COLOR_RE.test(color)) {
    return { ok: false, error: "Colour must be a hex value like #c8ff00." };
  }

  return { ok: true, value: { name, logoUrl, color } };
}

/** Webhook URL: https only. SSRF checks land in Stage 4. */
export function validateWebhookUrl(raw: unknown): Validated<string> {
  const value = String(raw ?? "").trim();

  if (value === "") return { ok: true, value: "" };

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, error: "Enter a valid URL." };
  }

  if (url.protocol !== "https:") {
    return { ok: false, error: "Webhook URL must use https://" };
  }
  if (url.username || url.password) {
    return { ok: false, error: "Remove credentials from the URL." };
  }

  return { ok: true, value: url.toString() };
}
