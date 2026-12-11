/**
 * Rate-limit policy in one place, so the numbers are reviewable and no route
 * invents its own thresholds.
 *
 * Windows are intentionally short for login (brute force) and longer for signup
 * (mass account creation).
 */

export const RATE_LIMITS = {
  login: {
    perIp: { limit: 10, windowSeconds: 15 * 60 },
    perEmail: { limit: 5, windowSeconds: 15 * 60 },
  },
  signup: {
    perIp: { limit: 5, windowSeconds: 60 * 60 },
    perDiscord: { limit: 3, windowSeconds: 60 * 60 },
    perEmail: { limit: 3, windowSeconds: 60 * 60 },
  },
  /** Stage 4 uses these. */
  verify: {
    perOrder: { limit: 5, windowSeconds: 30 * 60 },
    perIp: { limit: 10, windowSeconds: 60 * 60 },
  },
  /** Stage 2 order creation per merchant key and per IP. */
  createOrder: {
    perMerchant: { limit: 60, windowSeconds: 60 },
    perIp: { limit: 120, windowSeconds: 60 },
  },
  /** Stage 2 public checkout status polling per IP. */
  payStatus: {
    perIp: { limit: 60, windowSeconds: 60 },
  },
  /** Stage 2 public customer UTR submission anti-abuse limits per order and per IP. */
  payUtr: {
    perOrder: { limit: 40, windowSeconds: 60 * 60 },
    perIp: { limit: 120, windowSeconds: 60 * 60 },
    cooldownSeconds: 3,
  },
  /** Discord OAuth2 callback protection per IP. */
  oauthCallback: {
    perIp: { limit: 20, windowSeconds: 15 * 60 },
  },
  /** Merchant review submission rate limits. */
  reviewSubmit: {
    perIp: { limit: 5, windowSeconds: 60 * 60 },
    perMerchant: { limit: 5, windowSeconds: 60 * 60 },
  },
  /** Password and UPI change limits. */
  changePassword: {
    perIp: { limit: 10, windowSeconds: 15 * 60 },
    perMerchant: { limit: 5, windowSeconds: 15 * 60 },
  },
  changeUpi: {
    perIp: { limit: 8, windowSeconds: 60 * 60 },
    perMerchant: { limit: 5, windowSeconds: 60 * 60 },
  },
  adminPurge: {
    perIp: { limit: 15, windowSeconds: 60 * 60 },
    perAdmin: { limit: 15, windowSeconds: 60 * 60 },
  },
  /** Stage 3 inbound email ingestion cap per merchant. */
  inboundIngestion: {
    perMerchant: { limit: 600, windowSeconds: 60 * 60 },
  },
  /** Forwarding address rotation cap per merchant and IP. */
  rotateForwarding: {
    perMerchant: { limit: 10, windowSeconds: 60 * 60 },
    perIp: { limit: 15, windowSeconds: 60 * 60 },
  },
  /** Google OIDC start & callback caps per IP. */
  googleStart: {
    perIp: { limit: 30, windowSeconds: 10 * 60 },
  },
  googleCallback: {
    perIp: { limit: 30, windowSeconds: 10 * 60 },
  },
} as const;

export function loginKeyIp(ip: string): string {
  return `login:ip:${ip}`;
}

export function loginKeyEmail(email: string): string {
  return `login:email:${email.toLowerCase()}`;
}

export function signupKeyIp(ip: string): string {
  return `signup:ip:${ip}`;
}

export function signupKeyDiscord(discordId: string): string {
  return `signup:discord:${discordId}`;
}

export function signupKeyEmail(email: string): string {
  return `signup:email:${email.toLowerCase()}`;
}

export function oauthCallbackKeyIp(ip: string): string {
  return `oauth:discord:ip:${ip}`;
}

export function googleOAuthStartKeyIp(ip: string): string {
  return `oauth:google:start:ip:${ip}`;
}

export function googleOAuthCallbackKeyIp(ip: string): string {
  return `oauth:google:callback:ip:${ip}`;
}

export function reviewKeyIp(ip: string): string {
  return `review:ip:${ip}`;
}

export function reviewKeyMerchant(merchantId: string): string {
  return `review:merchant:${merchantId}`;
}

export function passwordChangeKeyIp(ip: string): string {
  return `pwchange:ip:${ip}`;
}

export function passwordChangeKeyMerchant(merchantId: string): string {
  return `pwchange:merchant:${merchantId}`;
}

export function upiChangeKeyIp(ip: string): string {
  return `upichange:ip:${ip}`;
}

export function upiChangeKeyMerchant(merchantId: string): string {
  return `upichange:merchant:${merchantId}`;
}

export function adminPurgeKeyIp(ip: string): string {
  return `adminpurge:ip:${ip}`;
}

export function adminPurgeKeyAdmin(adminDiscordId: string): string {
  return `adminpurge:admin:${adminDiscordId}`;
}

export function createOrderKeyMerchant(merchantId: string): string {
  return `ordercreate:merchant:${merchantId}`;
}

export function createOrderKeyIp(ip: string): string {
  return `ordercreate:ip:${ip}`;
}

export function payStatusKeyIp(ip: string): string {
  return `paystatus:ip:${ip}`;
}

export function payUtrKeyOrder(orderId: string): string {
  return `payutr:order:${orderId}`;
}

export function payUtrKeyIp(ip: string): string {
  return `payutr:ip:${ip}`;
}

export function inboundIngestionKeyMerchant(merchantId: string): string {
  return `inbound:merchant:${merchantId}`;
}

export function rotateForwardingKeyMerchant(merchantId: string): string {
  return `forwardingrotate:merchant:${merchantId}`;
}

export function rotateForwardingKeyIp(ip: string): string {
  return `forwardingrotate:ip:${ip}`;
}
