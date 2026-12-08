import type { Validated } from "@/lib/validation";

/**
 * Merchant-side validation. Kept in its own module so `lib/validation.ts` (store
 * products/settings) stays untouched.
 */

export interface MerchantSignupInput {
  email: string;
  password: string;
  upiId: string;
  businessName: string;
  requestReason: string;
}

export type AdminMerchantAction =
  | "approve"
  | "reject"
  | "suspend"
  | "reactivate"
  | "approve_upi"
  | "cancel_upi";

export interface ChangePasswordInput {
  currentPassword: string;
  newPassword: string;
}

export interface ChangeUpiInput {
  newUpiId: string;
  currentPassword: string;
}

export interface DeleteMerchantInput {
  confirmEmail: string;
  confirmations: [true, true, true];
  note: string;
}

export interface PurgeMerchantInput extends DeleteMerchantInput {
  forcePurgeRecords: boolean;
  confirmPurgeWord: string;
}

export interface AdminMerchantActionInput {
  merchantId: string;
  action: AdminMerchantAction;
  note: string;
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

  const confirmPassword = String(body.confirmPassword ?? "");
  if (password !== confirmPassword) {
    return { ok: false, error: "Passwords do not match." };
  }

  const upiId = String(body.upiId ?? "").trim().toLowerCase();
  if (!UPI_RE.test(upiId)) {
    return { ok: false, error: "Enter a valid UPI ID, for example 9876543210@fam." };
  }

  const confirmUpiId = String(body.confirmUpiId ?? "").trim().toLowerCase();
  if (upiId !== confirmUpiId) {
    return { ok: false, error: "UPI IDs do not match." };
  }

  const businessName = String(body.businessName ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (businessName.length > 80) {
    return { ok: false, error: "Business name must be 80 characters or fewer." };
  }

  const requestReason = String(body.requestReason ?? "").trim();
  if (requestReason.length > 300) {
    return { ok: false, error: "Access reason must be 300 characters or fewer." };
  }

  return {
    ok: true,
    value: { email, password, upiId, businessName, requestReason },
  };
}

const VALID_ADMIN_MERCHANT_ACTIONS = new Set<AdminMerchantAction>([
  "approve",
  "reject",
  "suspend",
  "reactivate",
  "approve_upi",
  "cancel_upi",
]);

export function validateChangePassword(raw: unknown): Validated<ChangePasswordInput> {
  if (typeof raw !== "object" || raw === null) {
    return { ok: false, error: "Invalid request body." };
  }
  const body = raw as Record<string, unknown>;

  const currentPassword = String(body.currentPassword ?? "");
  const newPassword = String(body.newPassword ?? "");
  const confirmNewPassword = String(body.confirmNewPassword ?? "");

  if (!currentPassword) {
    return { ok: false, error: "Enter your current password." };
  }
  if (newPassword.length < 10) {
    return { ok: false, error: "New password must be at least 10 characters." };
  }
  if (newPassword.length > 200) {
    return { ok: false, error: "New password is too long." };
  }
  if (newPassword !== confirmNewPassword) {
    return { ok: false, error: "New passwords do not match." };
  }
  if (newPassword === currentPassword) {
    return { ok: false, error: "New password must be different from your current password." };
  }

  return { ok: true, value: { currentPassword, newPassword } };
}

export function validateChangeUpi(raw: unknown): Validated<ChangeUpiInput> {
  if (typeof raw !== "object" || raw === null) {
    return { ok: false, error: "Invalid request body." };
  }
  const body = raw as Record<string, unknown>;

  const newUpiId = String(body.newUpiId ?? "").trim().toLowerCase();
  const confirmNewUpiId = String(body.confirmNewUpiId ?? "").trim().toLowerCase();
  const currentPassword = String(body.currentPassword ?? "");

  if (!UPI_RE.test(newUpiId)) {
    return { ok: false, error: "Enter a valid UPI ID, for example 9876543210@fam." };
  }
  if (newUpiId !== confirmNewUpiId) {
    return { ok: false, error: "UPI IDs do not match." };
  }
  if (!currentPassword) {
    return { ok: false, error: "Enter your current password." };
  }

  return { ok: true, value: { newUpiId, currentPassword } };
}

export function validateDeleteMerchant(raw: unknown): Validated<DeleteMerchantInput> {
  if (typeof raw !== "object" || raw === null) {
    return { ok: false, error: "Invalid request body." };
  }
  const body = raw as Record<string, unknown>;

  const confirmEmail = normaliseEmail(body.confirmEmail);
  const note = String(body.note ?? "").replace(/\r\n/g, "\n").trim();
  const confirmations = body.confirmations;

  if (
    !Array.isArray(confirmations) ||
    confirmations.length !== 3 ||
    confirmations.some((v) => v !== true)
  ) {
    return { ok: false, error: "All three confirmation checkboxes are required." };
  }
  if (!confirmEmail) {
    return { ok: false, error: "Type the merchant email address to confirm deletion." };
  }
  if (note.length > 400) {
    return { ok: false, error: "Note must be 400 characters or fewer." };
  }

  return {
    ok: true,
    value: { confirmEmail, confirmations: [true, true, true], note },
  };
}

export function validatePurgeMerchant(raw: unknown): Validated<PurgeMerchantInput> {
  const base = validateDeleteMerchant(raw);
  if (!base.ok) return base;

  const body = raw as Record<string, unknown>;
  const forcePurgeRecords = body.forcePurgeRecords === true;
  const confirmPurgeWord = String(body.confirmPurgeWord ?? "").trim();

  if (forcePurgeRecords && confirmPurgeWord !== "PURGE") {
    return {
      ok: false,
      error: "Type PURGE in uppercase to force-remove paid records.",
    };
  }

  return {
    ok: true,
    value: {
      ...base.value,
      forcePurgeRecords,
      confirmPurgeWord,
    },
  };
}

export function validateAdminMerchantAction(
  raw: unknown,
): Validated<AdminMerchantActionInput> {
  if (typeof raw !== "object" || raw === null) {
    return { ok: false, error: "Invalid request body." };
  }
  const body = raw as Record<string, unknown>;

  const merchantId = String(body.merchantId ?? "").trim();
  if (!/^[a-f0-9]{24}$/i.test(merchantId)) {
    return { ok: false, error: "Invalid merchant ID." };
  }

  const action = String(body.action ?? "").trim() as AdminMerchantAction;
  if (!VALID_ADMIN_MERCHANT_ACTIONS.has(action)) {
    return { ok: false, error: "Invalid action." };
  }

  const note = String(body.note ?? "")
    .replace(/\r\n/g, "\n")
    .trim();
  if (note.length > 400) {
    return { ok: false, error: "Note must be 400 characters or fewer." };
  }
  if ((action === "reject" || action === "suspend") && note.length < 3) {
    return {
      ok: false,
      error: `Please enter a brief reason (at least 3 characters) before you ${action} this merchant.`,
    };
  }

  return { ok: true, value: { merchantId, action, note } };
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
