import type { OrderLineItem } from "@/lib/models/gateway-types";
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

export interface BanMerchantInput {
  confirmEmail: string;
  reason: string;
}

export function validateBanMerchant(raw: unknown): Validated<BanMerchantInput> {
  if (typeof raw !== "object" || raw === null) {
    return { ok: false, error: "Invalid request body." };
  }
  const body = raw as Record<string, unknown>;
  const confirmEmail = normaliseEmail(body.confirmEmail);
  const reason = String(body.reason ?? "")
    .replace(/\r\n/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!confirmEmail) {
    return { ok: false, error: "Type the merchant identifier to confirm ban." };
  }
  if (reason.length < 3 || reason.length > 200) {
    return { ok: false, error: "Ban reason must be between 3 and 200 characters." };
  }

  return { ok: true, value: { confirmEmail, reason } };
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

export interface CreateOrderInput {
  amountPaise: number;
  externalOrderId: string;
  returnUrl: string | null;
  customerNote: string;
  description: string;
  items: OrderLineItem[];
}

export const MAX_ORDER_ITEMS = 20;
export const MAX_ORDER_DESCRIPTION_LENGTH = 140;
export const MAX_ITEM_NAME_LENGTH = 80;
export const MAX_ITEM_CATEGORY_LENGTH = 40;
export const MAX_ITEM_QUANTITY = 999;

const CREATE_ORDER_KEYS = new Set([
  "amountPaise",
  "externalOrderId",
  "returnUrl",
  "customerNote",
  "description",
  "items",
]);
const ITEM_KEYS = new Set(["name", "category", "quantity", "unitAmountPaise"]);
const EXTERNAL_ORDER_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const UTR_RE = /^\d{12}$/;

export function stripPlainTextControlChars(value: string): string {
  return value.replace(/[\x00-\x1F\x7F]/g, " ").replace(/\s+/g, " ").trim();
}

function isPrivateOrBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (!lower) return true;
  if (lower.startsWith("[")) return true; // Block all IPv6 literal hosts (::1, fe80::, fc00::, etc.)
  if (/^\d+$/.test(lower) || /^0x[0-9a-f]+$/i.test(lower)) return true; // Integer / hex IPv4
  if (lower.endsWith(".local") || lower.endsWith(".internal")) return true;

  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((n) => Number(n));
    if (octets.some((n) => n < 0 || n > 255)) return true;
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  return false;
}

export function validateSafeReturnUrl(raw: unknown): Validated<string | null> {
  if (raw === undefined || raw === null || raw === "") {
    return { ok: true, value: null };
  }
  if (typeof raw !== "string") {
    return { ok: false, error: "returnUrl must be a string URL." };
  }
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  if (trimmed.length > 500) {
    return { ok: false, error: "returnUrl must be 500 characters or fewer." };
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false, error: "returnUrl must be a valid URL." };
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { ok: false, error: "returnUrl must use https:// (or http://localhost)." };
  }
  if (url.username || url.password) {
    return { ok: false, error: "Remove credentials from returnUrl." };
  }

  const host = url.hostname.toLowerCase();
  if (url.protocol === "http:" && host !== "localhost") {
    return { ok: false, error: "http:// returnUrl is allowed only for localhost." };
  }
  if (host !== "localhost" && isPrivateOrBlockedHostname(host)) {
    return { ok: false, error: "Private IP and internal hostnames are not allowed in returnUrl." };
  }

  return { ok: true, value: url.toString() };
}

export function validateCreateOrder(raw: unknown): Validated<CreateOrderInput> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, error: "Invalid request body." };
  }
  const body = raw as Record<string, unknown>;

  for (const key of Object.keys(body)) {
    if (!CREATE_ORDER_KEYS.has(key)) {
      return { ok: false, error: `Unknown field: ${key}` };
    }
  }

  const amount = body.amountPaise;
  if (
    typeof amount !== "number" ||
    !Number.isInteger(amount) ||
    amount < 100 ||
    amount > 10_000_000
  ) {
    return {
      ok: false,
      error: "amountPaise must be an integer between 100 (Rs 1) and 10000000.",
    };
  }

  if (typeof body.externalOrderId !== "string" || !EXTERNAL_ORDER_ID_RE.test(body.externalOrderId)) {
    return {
      ok: false,
      error: "externalOrderId must be 1–64 characters matching [A-Za-z0-9_-].",
    };
  }

  const returnUrlCheck = validateSafeReturnUrl(body.returnUrl);
  if (!returnUrlCheck.ok) return returnUrlCheck;

  let customerNote = "";
  if (body.customerNote !== undefined && body.customerNote !== null) {
    if (typeof body.customerNote !== "string") {
      return { ok: false, error: "customerNote must be a string." };
    }
    customerNote = stripPlainTextControlChars(body.customerNote);
    if (customerNote.length > 100) {
      return { ok: false, error: "customerNote must be 100 characters or fewer." };
    }
  }

  let description = "";
  if (body.description !== undefined && body.description !== null) {
    if (typeof body.description !== "string") {
      return { ok: false, error: "description must be a string." };
    }
    description = stripPlainTextControlChars(body.description);
    if (description.length > MAX_ORDER_DESCRIPTION_LENGTH) {
      return {
        ok: false,
        error: `description must be ${MAX_ORDER_DESCRIPTION_LENGTH} characters or fewer.`,
      };
    }
  }

  const items: OrderLineItem[] = [];
  if (body.items !== undefined && body.items !== null) {
    if (!Array.isArray(body.items)) {
      return { ok: false, error: "items must be an array." };
    }
    if (body.items.length > MAX_ORDER_ITEMS) {
      return { ok: false, error: `items can contain at most ${MAX_ORDER_ITEMS} entries.` };
    }

    let itemsSumPaise = 0;
    for (let idx = 0; idx < body.items.length; idx += 1) {
      const rawItem = body.items[idx];
      if (typeof rawItem !== "object" || rawItem === null || Array.isArray(rawItem)) {
        return { ok: false, error: `items[${idx}] must be an object.` };
      }
      const itemObj = rawItem as Record<string, unknown>;
      for (const k of Object.keys(itemObj)) {
        if (!ITEM_KEYS.has(k)) {
          return { ok: false, error: `Unknown item field: ${k}` };
        }
      }

      if (typeof itemObj.name !== "string") {
        return { ok: false, error: `items[${idx}].name must be a string.` };
      }
      const name = stripPlainTextControlChars(itemObj.name);
      if (!name || name.length > MAX_ITEM_NAME_LENGTH) {
        return {
          ok: false,
          error: `items[${idx}].name must be 1–${MAX_ITEM_NAME_LENGTH} characters.`,
        };
      }

      let category = "";
      if (itemObj.category !== undefined && itemObj.category !== null) {
        if (typeof itemObj.category !== "string") {
          return { ok: false, error: `items[${idx}].category must be a string.` };
        }
        category = stripPlainTextControlChars(itemObj.category);
        if (category.length > MAX_ITEM_CATEGORY_LENGTH) {
          return {
            ok: false,
            error: `items[${idx}].category must be ${MAX_ITEM_CATEGORY_LENGTH} characters or fewer.`,
          };
        }
      }

      const quantity = itemObj.quantity;
      if (
        typeof quantity !== "number" ||
        !Number.isInteger(quantity) ||
        quantity < 1 ||
        quantity > MAX_ITEM_QUANTITY
      ) {
        return {
          ok: false,
          error: `items[${idx}].quantity must be an integer between 1 and ${MAX_ITEM_QUANTITY}.`,
        };
      }

      const unitAmountPaise = itemObj.unitAmountPaise;
      if (
        typeof unitAmountPaise !== "number" ||
        !Number.isInteger(unitAmountPaise) ||
        unitAmountPaise < 0 ||
        unitAmountPaise > 10_000_000
      ) {
        return {
          ok: false,
          error: `items[${idx}].unitAmountPaise must be an integer >= 0.`,
        };
      }

      itemsSumPaise += quantity * unitAmountPaise;
      items.push({ name, category, quantity, unitAmountPaise });
    }

    if (itemsSumPaise > amount) {
      return {
        ok: false,
        error: "Items total cannot exceed amountPaise.",
      };
    }
  }

  return {
    ok: true,
    value: {
      amountPaise: amount,
      externalOrderId: body.externalOrderId,
      returnUrl: returnUrlCheck.value,
      customerNote,
      description,
      items,
    },
  };
}

export function validateUtrInput(raw: unknown): Validated<{ utr: string }> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, error: "Invalid request body." };
  }
  const body = raw as Record<string, unknown>;
  const utr = typeof body.utr === "string" ? body.utr.trim() : "";
  if (!UTR_RE.test(utr)) {
    return { ok: false, error: "Enter a valid 12-digit UTR number." };
  }
  return { ok: true, value: { utr } };
}
