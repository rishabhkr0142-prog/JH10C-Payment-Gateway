/**
 * Per-merchant appearance. `color` must stay monochrome-friendly: the checkout
 * page renders it as an accent on pure black, so only very light values look
 * correct. Accepted as `#rrggbb`.
 */
export interface MerchantBranding {
  name: string;
  logoUrl: string;
  color: string;
}

export const MERCHANT_STATUSES = ["pending", "approved", "rejected", "suspended"] as const;
export type MerchantStatus = (typeof MERCHANT_STATUSES)[number];

export interface MerchantDocument {
  email: string;
  passwordHash: string;
  upiId: string;
  /** Linked Discord user ID (nullable only for pre-migration legacy rows). */
  discordId: string | null;
  discordUsername: string;
  businessName: string;
  requestReason: string;
  status: MerchantStatus;
  requestedAt: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
  reviewNote: string;
  /** Local part of the forwarding address, e.g. `m_ab12cd34` (assigned on approval). */
  inboxId: string | null;
  /** First 12 characters of the API key, safe to show in the dashboard (empty until approved). */
  apiKeyPrefix: string;
  /** SHA-256 (hex) of the full API key. The key itself is never stored (`null` until approved). */
  apiKeyHash: string | null;
  webhookUrl: string;
  webhookSecret: string;
  /** AES-256-GCM sealed initial API key held only until claimed once on `/dashboard`. */
  initialApiKeySealed?: string | null;
  forwardingVerified: boolean;
  /** Gmail forwarding confirmation link captured from the verification email. */
  forwardingConfirmUrl: string;
  mode: "test" | "live";
  branding: MerchantBranding;
  createdAt: string;
  updatedAt: string;
}

/** Public shape sent to the merchant's own UI. Never contains secrets. */
export interface MerchantView {
  id: string;
  email: string;
  upiId: string;
  discordId: string | null;
  discordUsername: string;
  businessName: string;
  status: MerchantStatus;
  requestedAt: string;
  reviewedAt: string | null;
  reviewNote: string;
  inboxId: string | null;
  forwardingAddress: string;
  apiKeyPrefix: string;
  webhookUrl: string;
  forwardingVerified: boolean;
  forwardingConfirmUrl: string;
  mode: "test" | "live";
  branding: MerchantBranding;
  createdAt: string;
}

/** Admin list/detail projection. Strictly excludes passwordHash, apiKeyHash, webhookSecret, and sealed keys. */
export interface AdminMerchantView {
  id: string;
  discordId: string | null;
  discordUsername: string;
  email: string;
  upiId: string;
  businessName: string;
  requestReason: string;
  status: MerchantStatus;
  requestedAt: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
  reviewNote: string;
  mode: "test" | "live";
  apiKeyPrefix: string;
  inboxId: string | null;
  forwardingVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

export const PAYMENT_STATUSES = ["unverified", "unclaimed", "claimed"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export interface PaymentDocument {
  merchantId: string;
  /** 12-digit UPI reference. Matching happens on this, never on txnId. */
  utr: string;
  amountPaise: number;
  payerUpi: string;
  txnId: string;
  paidAt: string;
  receivedAt: string;
  dkimPass: boolean;
  /** Domain that produced the DKIM signature (e.g. `famapp.in`). */
  dkimDomain: string;
  status: PaymentStatus;
  claimedByOrderId: string | null;
  source: "email" | "test";
}

export const ORDER_STATUSES = ["pending", "paid", "expired"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export interface OrderDocument {
  merchantId: string;
  externalOrderId: string;
  /** Exact amount the payer must send, including any unique-amount padding. */
  amountPaise: number;
  /** Merchant-requested amount before padding. */
  baseAmountPaise: number;
  /** Present only in unique-amount mode while the order is pending. */
  amountLock: number | null;
  status: OrderStatus;
  expiresAt: string;
  createdAt: string;
  paidAt: string | null;
  utr: string | null;
  paymentId: string | null;
  metadata: Record<string, string>;
  /** True when the order was flipped to paid via the dashboard test button. */
  testMode: boolean;
}

export interface AuditLogDocument {
  actor: string;
  action: string;
  merchantId: string | null;
  details: Record<string, unknown>;
  ip: string;
  createdAt: string;
}

export const WEBHOOK_STATUSES = ["pending", "success", "failed"] as const;
export type WebhookStatus = (typeof WEBHOOK_STATUSES)[number];

export interface WebhookDeliveryDocument {
  merchantId: string;
  orderId: string;
  /** Stable event id so retries can be de-duplicated by the receiver. */
  eventId: string;
  url: string;
  attempt: number;
  status: WebhookStatus;
  responseCode: number | null;
  error: string | null;
  nextRetryAt: string | null;
  createdAt: string;
}
