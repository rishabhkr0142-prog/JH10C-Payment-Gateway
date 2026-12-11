import { NextResponse } from "next/server";
import { logEvent } from "@/lib/audit/log";
import { requireStepUp } from "@/lib/auth/gateway-guard";
import { isGoogleOAuthConfigured } from "@/lib/auth/google";
import { unlinkGoogleIdentityFromMerchant } from "@/lib/models/merchants";
import { clientIp } from "@/lib/rate-limit";

/**
 * Connected accounts endpoint for Google OIDC linking & unlinking.
 * - POST   -> preflight step-up check before redirecting to `/api/auth/google/start?mode=link`
 * - DELETE -> unlinks `googleSub` after step-up verification (blocked if only login method)
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  if (!isGoogleOAuthConfigured()) {
    return NextResponse.json(
      { error: "Google sign-in is not configured." },
      { status: 503, headers: NO_STORE },
    );
  }

  const guard = await requireStepUp(request);
  if (!guard.ok) return guard.response!;

  return NextResponse.json(
    { startUrl: "/api/auth/google/start?mode=link" },
    { headers: NO_STORE },
  );
}

export async function DELETE(request: Request) {
  const guard = await requireStepUp(request);
  if (!guard.ok || !guard.merchantId) return guard.response!;

  const ip = clientIp(request);
  const userAgent = request.headers.get("user-agent") ?? "";
  const result = await unlinkGoogleIdentityFromMerchant(guard.merchantId);

  if (!result.ok) {
    await logEvent({
      actorId: guard.merchantId,
      actorRole: "merchant",
      merchantId: guard.merchantId,
      action: "google.unlinked",
      targetType: "merchant",
      targetId: guard.merchantId,
      outcome: "failure",
      ip,
      userAgent,
      meta: { provider: "google", reason: result.code },
    });

    const status = result.code === "NO_OTHER_LOGIN" ? 409 : 400;
    return NextResponse.json({ error: result.message }, { status, headers: NO_STORE });
  }

  await logEvent({
    actorId: guard.merchantId,
    actorRole: "merchant",
    merchantId: guard.merchantId,
    action: "google.unlinked",
    targetType: "merchant",
    targetId: guard.merchantId,
    outcome: "success",
    ip,
    userAgent,
    meta: { provider: "google" },
  });

  return NextResponse.json({ unlinked: true }, { headers: NO_STORE });
}
