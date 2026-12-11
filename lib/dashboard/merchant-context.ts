import { redirect } from "next/navigation";
import { getMerchantSession } from "@/lib/auth/merchant-guard";
import { getAuthSession } from "@/lib/auth/guard";
import type { AdminBanView } from "@/lib/models/gateway-types";
import { findActiveBan } from "@/lib/models/bans";
import {
  findMerchantByDiscordId,
  findMerchantById,
  isSessionVersionValid,
  resolveMerchantStatus,
  syncMerchantPendingUpi,
  type MerchantDocumentWithId,
} from "@/lib/models/merchants";
import type { AuthSession } from "@/lib/auth/token";

export interface DashboardContext {
  merchant: MerchantDocumentWithId | null;
  discordSession: AuthSession | null;
  activeBan: AdminBanView | null;
}

/**
 * Loads the merchant record (verifying `sessionVersion` on `upg_merchant` or
 * linked Discord ID), checks active identity bans fail-closed, and lazily
 * activates expired UPI changes.
 */
export async function loadDashboardContext(nextPath: string): Promise<DashboardContext> {
  const [merchantSession, discordSession] = await Promise.all([
    getMerchantSession(),
    getAuthSession(),
  ]);

  let merchant: MerchantDocumentWithId | null = null;
  if (merchantSession) {
    const candidate = await findMerchantById(merchantSession.merchantId);
    if (
      candidate &&
      (resolveMerchantStatus(candidate) === "banned" ||
        isSessionVersionValid(candidate, merchantSession.sv))
    ) {
      merchant = candidate;
    }
  }
  if (!merchant && discordSession) {
    merchant = await findMerchantByDiscordId(discordSession.discordId);
  }

  if (!merchant && !discordSession) {
    redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  }

  const activeBan =
    discordSession && (!merchant || resolveMerchantStatus(merchant) !== "banned")
      ? await findActiveBan({ discordId: discordSession.discordId })
      : null;

  if (merchant) {
    merchant = await syncMerchantPendingUpi(merchant);
  }

  return { merchant, discordSession, activeBan };
}
