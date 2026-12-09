import { NextResponse } from "next/server";
import { logEvent } from "@/lib/audit/log";
import { requireMerchantCookie, requireSameOrigin } from "@/lib/auth/gateway-guard";
import {
  clearMerchantForwardingVerifications,
  listActiveForwardingVerifications,
} from "@/lib/models/forwarding-verification";
import { resolveMerchantStatus } from "@/lib/models/merchants";
import { clientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

export async function GET(request: Request) {
  const guard = await requireMerchantCookie(request);
  if (!guard.ok || !guard.merchantId || !guard.merchant) {
    const response = guard.response!;
    response.headers.set("Cache-Control", "no-store");
    return response;
  }

  if (resolveMerchantStatus(guard.merchant) !== "approved") {
    return NextResponse.json(
      { error: "Merchant account is not approved." },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const verifications = await listActiveForwardingVerifications(guard.merchantId);
    return NextResponse.json({ verifications }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error(
      "[dashboard/forwarding-verification] Failed to load:",
      error instanceof Error ? error.message : "unknown",
    );
    return NextResponse.json(
      { error: "Could not load forwarding verification status." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}

export async function DELETE(request: Request) {
  const origin = requireSameOrigin(request);
  if (!origin.ok) {
    const response = origin.response!;
    response.headers.set("Cache-Control", "no-store");
    return response;
  }

  const guard = await requireMerchantCookie(request);
  if (!guard.ok || !guard.merchantId || !guard.merchant) {
    const response = guard.response!;
    response.headers.set("Cache-Control", "no-store");
    return response;
  }

  if (resolveMerchantStatus(guard.merchant) !== "approved") {
    return NextResponse.json(
      { error: "Merchant account is not approved." },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }

  try {
    await clearMerchantForwardingVerifications(guard.merchantId);
    await logEvent({
      actorId: guard.merchant.discordId ?? guard.merchant.email,
      actorRole: "merchant",
      merchantId: guard.merchantId,
      action: "forwarding.verification_cleared",
      targetType: "forwarding_verification",
      outcome: "success",
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent"),
      meta: { source: "manual_dismiss", cleared: true },
    });
    return NextResponse.json({ ok: true, cleared: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error(
      "[dashboard/forwarding-verification] Failed to clear:",
      error instanceof Error ? error.message : "unknown",
    );
    return NextResponse.json(
      { error: "Could not clear forwarding verification status." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
