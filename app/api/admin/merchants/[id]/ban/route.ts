import { NextResponse } from "next/server";
import { logEvent } from "@/lib/audit/log";
import {
  NO_STORE_HEADERS,
  formatSafeAdminMerchantEmail,
  isSuperAdminId,
  requireSuperAdminStepUp,
} from "@/lib/auth/roles";
import { log, publicError } from "@/lib/logging";
import { banMerchantAccount, findMerchantById } from "@/lib/models/merchants";
import { clientIp } from "@/lib/rate-limit";
import { revalidatePublicSite } from "@/lib/revalidate";
import { validateBanMerchant } from "@/lib/validation-gateway";

/**
 * POST /api/admin/merchants/[id]/ban
 *
 * Super-admin + TOTP step-up only. Bans a merchant account and stores hashed
 * identities (Discord ID, Google Sub, non-synthetic email) in `bans` so the
 * identity remains blocked even if the merchant record is later deleted.
 * Refuses to ban `OWNER_DISCORD_IDS` super admins.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireSuperAdminStepUp(request);
  if (!guard.ok) return guard.response;

  const { id } = await params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const parsed = validateBanMerchant(body);
  if (!parsed.ok) {
    return NextResponse.json(
      { error: parsed.error },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const target = await findMerchantById(id);
    if (!target) {
      return NextResponse.json(
        { error: "Merchant not found." },
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }

    if (target.discordId && isSuperAdminId(target.discordId)) {
      return NextResponse.json(
        { error: "Super admin accounts cannot be banned." },
        { status: 403, headers: NO_STORE_HEADERS },
      );
    }

    const expectedConfirmEmail = formatSafeAdminMerchantEmail({
      id,
      email: target.email,
      googleEmail: target.googleEmail,
    })
      .trim()
      .toLowerCase();

    if (
      parsed.value.confirmEmail !== expectedConfirmEmail &&
      parsed.value.confirmEmail !== target.email.trim().toLowerCase()
    ) {
      return NextResponse.json(
        { error: "Typed identifier does not match this merchant." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const result = await banMerchantAccount(id, {
      adminDiscordId: guard.discordId,
      reason: parsed.value.reason,
    });

    if (!result.ok) {
      const status =
        result.code === "NOT_FOUND"
          ? 404
          : result.code === "FORBIDDEN_SUPER_ADMIN"
            ? 403
            : 409;
      return NextResponse.json(
        { error: result.message },
        { status, headers: NO_STORE_HEADERS },
      );
    }

    const ip = clientIp(request);
    const userAgent = request.headers.get("user-agent");
    void logEvent({
      actorId: guard.discordId,
      actorRole: "super_admin",
      merchantId: id,
      action: "merchant.banned",
      targetType: "merchant",
      targetId: id,
      outcome: "success",
      ip,
      userAgent,
      meta: {
        reason: parsed.value.reason,
        identityTypesCount: result.identityTypesCount,
        expiredOrders: result.expiredOrders,
      },
    });

    revalidatePublicSite();
    log.info("admin/merchants/ban", `Banned merchant ${id} by ${guard.discordId}`);

    return NextResponse.json(
      {
        ok: true,
        merchant: result.merchant,
        identityTypesCount: result.identityTypesCount,
        expiredOrders: result.expiredOrders,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    log.error("admin/merchants/ban", "Failed to ban merchant", error);
    return NextResponse.json(
      { error: publicError(error) },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
