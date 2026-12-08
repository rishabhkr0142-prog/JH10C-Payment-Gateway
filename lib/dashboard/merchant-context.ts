import { redirect } from "next/navigation";
import { getMerchantSession } from "@/lib/auth/merchant-guard";
import { getAuthSession } from "@/lib/auth/guard";
import {
  findMerchantByDiscordId,
  findMerchantById,
  isSessionVersionValid,
  syncMerchantPendingUpi,
  type MerchantDocumentWithId,
} from "@/lib/models/merchants";
import type { AuthSession } from "@/lib/auth/token";

export interface DashboardContext {
  merchant: MerchantDocumentWithId | null;
  discordSession: AuthSession | null;
}

/**
 * Loads the merchant record (verifying `sessionVersion` on `upg_merchant` or
 * linked Discord ID) and lazily activates expired UPI changes.
 */
export async function loadDashboardContext(nextPath: string): Promise<DashboardContext> {
  const [merchantSession, discordSession] = await Promise.all([
    getMerchantSession(),
    getAuthSession(),
  ]);

  let merchant: MerchantDocumentWithId | null = null;
  if (merchantSession) {
    const candidate = await findMerchantById(merchantSession.merchantId);
    if (candidate && isSessionVersionValid(candidate, merchantSession.sv)) {
      merchant = candidate;
    }
  }
  if (!merchant && discordSession) {
    merchant = await findMerchantByDiscordId(discordSession.discordId);
  }

  if (!merchant && !discordSession) {
    redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  }

  if (merchant) {
    merchant = await syncMerchantPendingUpi(merchant);
  }

  return { merchant, discordSession };
}
