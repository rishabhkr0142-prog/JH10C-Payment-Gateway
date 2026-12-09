import { NextResponse } from "next/server";
import {
  generateApiKey,
} from "@/lib/auth/gateway-crypto";
import { requireStepUp } from "@/lib/auth/gateway-guard";
import { writeAudit } from "@/lib/models/audit";
import { findMerchantById, rotateMerchantApiKey, merchantIdString } from "@/lib/models/merchants";
import { clientIp } from "@/lib/rate-limit";

/**
 * POST /api/merchant/api-key  → rotate the merchant's API key.
 *
 * The new key is returned exactly once in this response. Only the hash is
 * persisted, so a rotated-away key stops working on the very next request.
 *
 * Rotation also switches the key's mode prefix to the merchant's current mode,
 * which keeps `upg_test_…` / `upg_live_…` meaningful.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const guard = await requireStepUp(request);
  if (!guard.ok) return guard.response!;

  try {
    const merchant = await findMerchantById(guard.merchantId!);
    if (!merchant) {
      return NextResponse.json({ error: "Account not found." }, { status: 404 });
    }

    const apiKey = generateApiKey(merchant.mode);
    await rotateMerchantApiKey(merchantIdString(merchant), apiKey.prefix, apiKey.hash);

    await writeAudit({
      actor: merchant.discordId ?? merchant.email,
      role: "merchant",
      action: "api_key.regenerated",
      targetType: "api_key",
      merchantId: merchantIdString(merchant),
      outcome: "success",
      details: { prefix: apiKey.prefix },
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent"),
    });

    return NextResponse.json(
      {
        ok: true,
        apiKey: apiKey.key,
        apiKeyPrefix: apiKey.prefix,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("[merchant/api-key] Rotation failed:", error);
    return NextResponse.json({ error: "Could not rotate the API key." }, { status: 500 });
  }
}
