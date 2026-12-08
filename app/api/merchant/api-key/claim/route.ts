import { NextResponse } from "next/server";
import { guardMerchantMutation } from "@/lib/auth/gateway-guard";
import { writeAudit } from "@/lib/models/audit";
import { claimInitialApiKey, merchantIdString } from "@/lib/models/merchants";
import { clientIp } from "@/lib/rate-limit";

/**
 * POST /api/merchant/api-key/claim
 *
 * Atomically reveals the initial API key generated at approval time exactly
 * once, wiping the transient sealed copy immediately on the server.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const guard = await guardMerchantMutation(request);
  if (!guard.ok || !guard.merchant) return guard.response!;

  try {
    const merchantId = merchantIdString(guard.merchant);
    const claimed = await claimInitialApiKey(merchantId);

    if (!claimed) {
      return NextResponse.json(
        { error: "Initial API key has already been revealed. Rotate your key to generate a new one." },
        { status: 404 },
      );
    }

    await writeAudit({
      actor: guard.merchant.discordId ?? guard.merchant.email,
      action: "merchant.api_key.claimed_initial",
      merchantId,
      details: { prefix: claimed.apiKeyPrefix },
      ip: clientIp(request),
    });

    return NextResponse.json(
      { ok: true, apiKey: claimed.apiKey, apiKeyPrefix: claimed.apiKeyPrefix },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("[merchant/api-key/claim] Failed:", error);
    return NextResponse.json({ error: "Could not reveal API key." }, { status: 500 });
  }
}
