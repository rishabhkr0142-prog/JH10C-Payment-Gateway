import { redirect } from "next/navigation";
import { getMerchantSession } from "@/lib/auth/merchant-guard";
import { getAuthSession } from "@/lib/auth/guard";
import {
  findMerchantByDiscordId,
  findMerchantById,
  type MerchantDocumentWithId,
} from "@/lib/models/merchants";
import type { AuthSession } from "@/lib/auth/token";

export interface DashboardContext {
  merchant: MerchantDocumentWithId | null;
  discordSession: AuthSession | null;
}

/**
 * Loads the merchant record (from `upg_merchant` cookie or linked Discord ID)
 * and Discord session for `/dashboard/*` routes. Middleware already guards
 * `/dashboard/*`, and this provides server defence-in-depth.
 */
export async function loadDashboardContext(nextPath: string): Promise<DashboardContext> {
  const [merchantSession, discordSession] = await Promise.all([
    getMerchantSession(),
    getAuthSession(),
  ]);

  let merchant = merchantSession ? await findMerchantById(merchantSession.merchantId) : null;
  if (!merchant && discordSession) {
    merchant = await findMerchantByDiscordId(discordSession.discordId);
  }

  if (!merchant && !discordSession) {
    redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  }

  return { merchant, discordSession };
}
