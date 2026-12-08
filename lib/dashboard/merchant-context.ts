import { redirect } from "next/navigation";
import { getMerchantSession } from "@/lib/auth/merchant-guard";
import { getAuthSession } from "@/lib/auth/guard";
import { findMerchantById, type MerchantDocumentWithId } from "@/lib/models/merchants";
import type { AuthSession } from "@/lib/auth/token";

export interface DashboardContext {
  merchant: MerchantDocumentWithId | null;
  discordSession: AuthSession | null;
}

/**
 * Loads the merchant record (if signed in via merchant cookie) and Discord
 * session for `/dashboard/*` sub-routes. Middleware already guards `/dashboard/*`,
 * and this acts as server defence-in-depth.
 */
export async function loadDashboardContext(nextPath: string): Promise<DashboardContext> {
  const [merchantSession, discordSession] = await Promise.all([
    getMerchantSession(),
    getAuthSession(),
  ]);

  const merchant = merchantSession ? await findMerchantById(merchantSession.merchantId) : null;

  if (!merchant && !discordSession) {
    redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  }

  return { merchant, discordSession };
}
