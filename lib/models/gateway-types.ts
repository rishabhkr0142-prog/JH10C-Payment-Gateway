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

export type CheckoutThemeMode = "dark" | "light";

export interface MerchantCheckoutBranding {
  storeName: string;
  logoUrl: string;
  brandColor: string;
  mode: CheckoutThemeMode;
  supportLine: string;
  updatedAt: string | null;
}

export const MERCHANT_STATUSES = [
  "pending",
  "approved",
  "rejected",
  "suspended",
  "banned",
  "deleted",
] as const;
export type MerchantStatus = (typeof MERCHANT_STATUSES)[number];

export interface PendingUpiChange {
  newUpi: string;
  requestedAt: string;
  effectiveAt: string;
  requestedIp: string;
}

export interface UpiChangeDocument {
  merchantId: string;
  oldUpi: string;
  newUpi: string;
  changedAt: string;
  ip: string;
  reason?: "scheduled_activated" | "admin_approved" | "instant";
}

export interface ForwardingConfirmation {
  code: string;
  receivedAt: string;
}

export interface ForwardingVerificationDocument {
  merchantId: string;
  link: string;
  receivedAt: Date;
  expiresAt: Date;
}

export interface ForwardingVerificationView {
  id: string;
  link: string;
  receivedAt: string;
  expiresAt: string;
}

export interface MerchantInboundStats {
  lastReceivedAt: string | null;
  accepted: number;
  ignored: number;
  rejected: number;
  duplicates: number;
  rateLimited: number;
}

export interface MerchantTotpState {
  pendingSecretEnc?: string | null;
  pendingCreatedAt?: Date | null;
  secretEnc?: string | null;
  enabledAt?: Date | null;
  failedAttempts?: number;
  lockedUntil?: Date | null;
}

export interface AutoDeleteExpiredConfig {
  enabled: boolean;
  afterMinutes: number;
}

export interface MerchantDocument {
  email: string;
  passwordHash: string;
  upiId: string;
  /** Monotonic session counter; bumped on password change and soft delete. */
  sessionVersion?: number;
  passwordChangedAt?: string | null;
  pendingUpiChange?: PendingUpiChange | null;
  /** Linked Discord user ID (nullable only for pre-migration / Google-only rows). */
  discordId: string | null;
  discordUsername: string;
  /** Linked Google OIDC `sub` subject (verified Google account identifier). */
  googleSub?: string | null;
  /** Verified Google email address stored strictly for display in Settings. */
  googleEmail?: string | null;
  /** Timestamp when Google OIDC identity was linked. */
  googleLinkedAt?: string | null;
  businessName: string;
  requestReason: string;
  status: MerchantStatus;
  requestedAt: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
  reviewNote: string;
  deletedAt?: string | null;
  deletedBy?: string | null;
  deleteNote?: string;
  bannedAt?: string | null;
  bannedBy?: string | null;
  banReason?: string;
  banPreviousStatus?: MerchantStatus | null;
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
  forwardingConfirmUrl: string;
  forwardingConfirmation?: ForwardingConfirmation | null;
  inboundStats?: MerchantInboundStats;
  totp?: MerchantTotpState | null;
  /** Single-use backup codes stored strictly as SHA-256 hex digests. */
  backupCodes?: string[];
  /** Customer website origins allowed to embed `/pay/[orderId]?embed=1`. */
  allowedOrigins?: string[];
  /** Optional merchant setting to automatically soft-delete stale un-submitted expired orders. */
  autoDeleteExpired?: AutoDeleteExpiredConfig;
  mode: "test" | "live";
  branding: MerchantBranding;
  /** Payer checkout appearance customized via `/dashboard/checkout-design`. */
  checkoutBranding?: MerchantCheckoutBranding | null;
  /** Timestamp of last checkout branding update (72-hour cooldown gate). */
  lastBrandingChangeAt?: Date | string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MerchantView {
  id: string;
  email: string;
  upiId: string;
  discordId: string | null;
  discordUsername: string;
  discordLinked?: boolean;
  googleLinked?: boolean;
  googleEmail?: string | null;
  googleLinkedAt?: string | null;
  hasPasswordLogin?: boolean;
  businessName: string;
  status: MerchantStatus;
  requestedAt: string;
  reviewedAt: string | null;
  reviewNote: string;
  passwordChangedAt: string | null;
  pendingUpiChange: PendingUpiChange | null;
  deletedAt: string | null;
  deleteNote: string;
  inboxId: string | null;
  forwardingAddress: string;
  apiKeyPrefix: string;
  webhookUrl: string;
  forwardingVerified: boolean;
  forwardingConfirmUrl: string;
  forwardingConfirmation?: ForwardingConfirmation | null;
  inboundStats?: MerchantInboundStats;
  totpEnabled: boolean;
  totpEnabledAt: string | null;
  backupCodesRemaining: number;
  allowedOrigins: string[];
  autoDeleteExpired: AutoDeleteExpiredConfig;
  mode: "test" | "live";
  branding: MerchantBranding;
  checkoutBranding: MerchantCheckoutBranding;
  lastBrandingChangeAt: string | null;
  createdAt: string;
}

export interface AdminMerchantView {
  id: string;
  discordId: string | null;
  discordUsername: string;
  googleLinked?: boolean;
  googleEmail?: string | null;
  email: string;
  upiId: string;
  businessName: string;
  requestReason: string;
  status: MerchantStatus;
  requestedAt: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
  reviewNote: string;
  pendingUpiChange: PendingUpiChange | null;
  deletedAt: string | null;
  deletedBy: string | null;
  deleteNote: string;
  bannedAt?: string | null;
  bannedBy?: string | null;
  banReason?: string;
  banPreviousStatus?: MerchantStatus | null;
  mode: "test" | "live";
  hasApiKey: boolean;
  hasInbox: boolean;
  forwardingVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

export const BAN_IDENTITY_TYPES = ["discord", "google", "email"] as const;
export type BanIdentityType = (typeof BAN_IDENTITY_TYPES)[number];

export interface BanDocument {
  identityType: BanIdentityType;
  identityHash: string;
  displayHint: string;
  reason: string;
  bannedBy: string;
  bannedAt: string;
  merchantId: string | null;
  previousStatus: MerchantStatus | null;
}

export interface AdminBanView {
  id: string;
  identityType: BanIdentityType;
  displayHint: string;
  reason: string;
  bannedBy: string;
  bannedAt: string;
  merchantId: string | null;
  previousStatus: MerchantStatus | null;
}

export interface RetiredInboxDocument {
  inboxId: string;
  retiredAt: string;
}

export const SYSTEM_ROLES = ["super_admin", "admin", "merchant"] as const;
export type SystemRole = (typeof SYSTEM_ROLES)[number];

export interface AdminDocument {
  userId: string;
  createdBy: string;
  createdAt: string;
  disabledAt: string | null;
  disabledBy?: string | null;
}

export interface AdminView {
  id: string;
  userId: string;
  createdBy: string;
  createdAt: string;
  disabledAt: string | null;
  disabledBy: string | null;
}

export const PAYMENT_STATUSES = ["unverified", "unclaimed", "unmatched", "claimed"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export interface PaymentDocument {
  merchantId: string;
  /** 12-digit UPI reference. Matching happens on this, never on txnId. */
  utr: string;
  amountPaise: number;
  /** Authoritative payment timestamp from DKIM-signed Date header (UTC ISO-8601). */
  paymentTimeUtc?: string;
  /** FamPay transaction id, e.g. FMPIB7153921207. */
  famTransactionId?: string;
  /** SHA-256 hex digest of normalized Message-ID header. */
  messageIdHash?: string;
  /** SHA-256 hex digest of raw MIME message bytes. */
  rawSha256?: string;
  /** True when email Date header and IST body timestamp differ by > 3 minutes. */
  timeMismatch?: boolean;
  createdAt?: string;
  /** Optional legacy Stage 1 fields retained for backward compatibility. */
  payerUpi?: string;
  txnId?: string;
  paidAt?: string;
  receivedAt?: string;
  dkimPass?: boolean;
  /** Domain that produced the DKIM signature (e.g. `famapp.in`). */
  dkimDomain?: string;
  status: PaymentStatus;
  claimedByOrderId?: string | null;
  /** ISO time the payment was atomically claimed by an order (Stage 4). */
  claimedAt?: string;
  source?: "email" | "test";
}

export const ORDER_STATUSES = ["pending", "paid", "expired"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export interface OrderLineItem {
  name: string;
  category: string;
  quantity: number;
  unitAmountPaise: number;
}

export interface OrderDocument {
  merchantId: string;
  externalOrderId: string;
  /** Immutable snapshot of the merchant UPI ID used when this order was created. */
  upiIdSnapshot?: string;
  /** Snapshot of merchant display name captured at order creation. */
  merchantNameSnapshot?: string;
  /** Optional plain-text order description shown to the customer (max 140 chars). */
  description?: string;
  /** Optional display-only line items; total must not exceed `amountPaise`. */
  items?: OrderLineItem[];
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
  submittedUtr?: string | null;
  utrSubmittedAt?: string | null;
  utrSubmissionsCount?: number;
  returnUrl?: string | null;
  customerNote?: string;
  paymentId: string | null;
  metadata: Record<string, string>;
  /** True when the order was flipped to paid via the dashboard test button. */
  testMode: boolean;
  /** Soft delete timestamp (only eligible expired orders); hidden from merchant UI/stats. */
  deletedAt?: Date | null;
  deletedBy?: string | null;
}

export interface AuditLogDocument {
  actor: string;
  actorId?: string;
  actorRole?: SystemRole | "user" | "system";
  role?: SystemRole | "user" | "system";
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  merchantId: string | null;
  outcome?: "success" | "failure";
  meta?: Record<string, unknown>;
  details: Record<string, unknown>;
  ip: string;
  ipMasked?: string;
  userAgentShort?: string;
  time?: string;
  createdAt: string;
  expiresAt?: Date;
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
