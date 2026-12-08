import { NextResponse } from "next/server";
import { guardMerchantMutation } from "@/lib/auth/gateway-guard";
import { writeAudit } from "@/lib/models/audit";
import { rotateMerchantInboxId } from "@/lib/models/merchants";
import { clientIp, rateLimitAll } from "@/lib/rate-limit";
import {
  RATE_LIMITS,
  rotateForwardingKeyIp,
  rotateForwardingKeyMerchant,
} from "@/lib/rate-limit-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const guard = await guardMerchantMutation(request);
  if (!guard.ok || !guard.merchantId || !guard.merchant) return guard.response!;

  const ip = clientIp(request);
  const limit = await rateLimitAll([
    { key: rotateForwardingKeyMerchant(guard.merchantId), ...RATE_LIMITS.rotateForwarding.perMerchant },
    { key: rotateForwardingKeyIp(ip), ...RATE_LIMITS.rotateForwarding.perIp },
  ]);

  if (!limit.allowed) {
    return NextResponse.json(
      { error: `Too many address rotations. Try again in ${limit.retryAfterSeconds}s.` },
      { status: 429, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const rotated = await rotateMerchantInboxId(guard.merchantId);

    await writeAudit({
      actor: guard.merchant.email,
      action: "merchant.forwarding.rotated",
      merchantId: guard.merchantId,
      details: { rotated: true },
      ip,
    });

    return NextResponse.json(
      { ok: true, forwardingAddress: rotated.forwardingAddress },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const safeMsg = error instanceof Error ? error.message : "unknown";
    console.error(`[merchant/forwarding/rotate] failed: ${safeMsg}`);
    return NextResponse.json(
      { error: "Could not rotate forwarding address." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
