import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { requireStepUp } from "@/lib/auth/gateway-guard";
import { writeAudit } from "@/lib/models/audit";
import {
  cancelPendingUpiChange,
  merchantIdString,
  requestMerchantUpiChange,
} from "@/lib/models/merchants";
import {
  getUpiCooldownHours,
  listUpiChangesForMerchant,
  maskUpiId,
} from "@/lib/models/upi-changes";
import { clientIp, rateLimitAll } from "@/lib/rate-limit";
import {
  RATE_LIMITS,
  upiChangeKeyIp,
  upiChangeKeyMerchant,
} from "@/lib/rate-limit-policy";
import { validateChangeUpi } from "@/lib/validation-gateway";

/**
 * POST   /api/merchant/upi -> schedules (or immediately applies when cooldown=0) a new UPI ID
 * DELETE /api/merchant/upi -> cancels an existing pending UPI change
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const guard = await requireStepUp(request);
  if (!guard.ok || !guard.merchant || !guard.merchantId) return guard.response!;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = validateChangeUpi(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  if (parsed.value.newUpiId === guard.merchant.upiId.trim().toLowerCase()) {
    return NextResponse.json(
      { error: "New UPI ID must be different from your current UPI ID." },
      { status: 400 },
    );
  }

  const ip = clientIp(request);
  const merchantId = merchantIdString(guard.merchant);

  const limit = await rateLimitAll([
    { key: upiChangeKeyIp(ip), ...RATE_LIMITS.changeUpi.perIp },
    { key: upiChangeKeyMerchant(merchantId), ...RATE_LIMITS.changeUpi.perMerchant },
  ]);

  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many UPI change attempts. Please try again later." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  try {
    const matches = await bcrypt.compare(
      parsed.value.currentPassword,
      guard.merchant.passwordHash,
    );

    if (!matches) {
      await writeAudit({
        actor: guard.merchant.discordId ?? guard.merchant.email,
        role: "merchant",
        action: "upi.failed_auth",
        targetType: "upi",
        merchantId,
        outcome: "failure",
        details: { reason: "wrong_current_password" },
        ip,
        userAgent: request.headers.get("user-agent"),
      });
      return NextResponse.json({ error: "Current password is incorrect." }, { status: 400 });
    }

    const cooldownHours = await getUpiCooldownHours();
    const outcome = await requestMerchantUpiChange({
      merchant: guard.merchant,
      newUpi: parsed.value.newUpiId,
      ip,
      cooldownHours,
    });

    await writeAudit({
      actor: guard.merchant.discordId ?? guard.merchant.email,
      role: "merchant",
      action: outcome.appliedImmediately ? "upi.changed" : "upi.change_requested",
      targetType: "upi",
      merchantId,
      outcome: "success",
      details: {
        effectiveAt: outcome.pendingUpiChange?.effectiveAt ?? null,
      },
      ip,
      userAgent: request.headers.get("user-agent"),
    });

    const history = await listUpiChangesForMerchant(merchantId, 10);

    return NextResponse.json(
      {
        ok: true,
        appliedImmediately: outcome.appliedImmediately,
        currentMaskedUpi: maskUpiId(outcome.upiId),
        pendingUpiChange: outcome.pendingUpiChange,
        cooldownHours,
        history,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("[merchant/upi] Change failed:", error);
    return NextResponse.json({ error: "Could not update UPI ID." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const guard = await requireStepUp(request);
  if (!guard.ok || !guard.merchant) return guard.response!;

  try {
    const merchantId = merchantIdString(guard.merchant);
    const result = await cancelPendingUpiChange(merchantId);
    if (!result.ok) {
      return NextResponse.json({ error: result.message }, { status: 409 });
    }

    await writeAudit({
      actor: guard.merchant.discordId ?? guard.merchant.email,
      role: "merchant",
      action: "upi.changed",
      targetType: "upi",
      merchantId,
      outcome: "success",
      details: {},
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent"),
    });

    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[merchant/upi] Cancel failed:", error);
    return NextResponse.json({ error: "Could not cancel pending UPI change." }, { status: 500 });
  }
}
