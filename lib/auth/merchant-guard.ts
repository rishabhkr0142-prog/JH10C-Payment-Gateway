import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  MERCHANT_COOKIE_NAME,
  verifyMerchantToken,
  type MerchantSession,
} from "@/lib/auth/merchant-session";
import { findMerchantById, isSessionVersionValid } from "@/lib/models/merchants";

/**
 * Server-side merchant session access.
 *
 * Reads the cookie, verifies the HMAC, then re-loads the merchant from Mongo.
 * Also checks `sessionVersion` and `status !== "deleted"` so password changes
 * and soft-deletions revoke existing sessions immediately.
 */

export async function getMerchantSession(): Promise<MerchantSession | null> {
  const store = await cookies();
  return verifyMerchantToken(store.get(MERCHANT_COOKIE_NAME)?.value);
}

export async function requireMerchantSession(): Promise<MerchantSession> {
  const session = await getMerchantSession();
  if (!session) redirect("/merchant-login");
  return session;
}

/**
 * Full server-component guard: session + live merchant document + sessionVersion.
 */
export async function requireMerchant() {
  const session = await requireMerchantSession();
  const merchant = await findMerchantById(session.merchantId);
  if (!merchant || !isSessionVersionValid(merchant, session.sv)) {
    redirect("/merchant-login");
  }
  return merchant;
}
