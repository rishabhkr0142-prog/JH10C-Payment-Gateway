import { NextResponse } from "next/server";
import { requireStepUp } from "@/lib/auth/gateway-guard";
import { writeAudit } from "@/lib/models/audit";
import { findMerchantById, updateMerchant, merchantIdString } from "@/lib/models/merchants";
import { clientIp } from "@/lib/rate-limit";
import { validateWebhookUrl } from "@/lib/validation-gateway";

/**
 * PATCH /api/merchant/settings
 *
 * Currently only the webhook URL. The webhook secret is generated at signup and
 * is intentionally NOT readable through this endpoint — it is shown once on the
 * dashboard from the DB, so we keep the response free of it.
 *
 * SSRF validation (DNS + private ranges) lands in Stage 4; today we enforce
 * https-only, which is already enforced at input time.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  const guard = await requireStepUp(request);
  if (!guard.ok) return guard.response!;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const record = body as Record<string, unknown>;

  const webhook = validateWebhookUrl(record.webhookUrl);
  if (!webhook.ok) {
    return NextResponse.json({ error: webhook.error }, { status: 400 });
  }

  try {
    const merchant = await findMerchantById(guard.merchantId!);
    if (!merchant) {
      return NextResponse.json({ error: "Account not found." }, { status: 404 });
    }

    await updateMerchant(merchantIdString(merchant), { webhookUrl: webhook.value });

    await writeAudit({
      actor: merchant.discordId ?? merchant.email,
      role: "merchant",
      action: "webhook.updated",
      targetType: "webhook",
      merchantId: merchantIdString(merchant),
      outcome: "success",
      details: { hasWebhook: webhook.value.length > 0 },
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent"),
    });

    return NextResponse.json(
      { ok: true, webhookUrl: webhook.value },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("[merchant/settings] Update failed:", error);
    return NextResponse.json({ error: "Could not save settings." }, { status: 500 });
  }
}
