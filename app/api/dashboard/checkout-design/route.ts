import { NextResponse, after } from "next/server";
import { logEvent } from "@/lib/audit/log";
import { requireMerchantCookie, requireStepUp } from "@/lib/auth/gateway-guard";
import { getAuthSession } from "@/lib/auth/guard";
import { NO_STORE_HEADERS, getRole } from "@/lib/auth/roles";
import {
  BRANDING_COOLDOWN_HOURS,
  computeBrandingCooldown,
  diffBrandingChangedFields,
  resolveMerchantCheckoutBranding,
  validateCheckoutBrandingPayload,
} from "@/lib/checkout/branding";
import { sanitizeCheckoutStoreName } from "@/lib/checkout/display";
import {
  merchantIdString,
  resolveMerchantStatus,
  updateMerchantCheckoutBrandingAtomic,
} from "@/lib/models/merchants";
import { clientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function enqueueAudit(fn: () => Promise<void>): void {
  try {
    after(fn);
  } catch {
    void fn();
  }
}

async function resolveSuperAdminStatus(merchantDiscordId: string | null | undefined): Promise<{
  isSuperAdmin: boolean;
  actorRole: "super_admin" | "admin" | "merchant";
}> {
  const discordSession = await getAuthSession();
  if (!discordSession) {
    return { isSuperAdmin: false, actorRole: "merchant" };
  }
  const role = await getRole(discordSession);
  const linkedMatches = !merchantDiscordId || merchantDiscordId === discordSession.discordId;
  if (role === "super_admin" && linkedMatches) {
    return { isSuperAdmin: true, actorRole: "super_admin" };
  }
  return {
    isSuperAdmin: false,
    actorRole: role === "admin" ? "admin" : "merchant",
  };
}

/**
 * GET /api/dashboard/checkout-design
 *
 * Returns current resolved checkout branding and 72-hour cooldown state
 * for the authenticated approved merchant session only (`no-store`).
 */
export async function GET(request: Request) {
  const guard = await requireMerchantCookie(request);
  if (!guard.ok || !guard.merchant || !guard.merchantId) {
    const res = guard.response!;
    res.headers.set("Cache-Control", "no-store");
    return res;
  }

  const merchant = guard.merchant;
  if (resolveMerchantStatus(merchant) !== "approved") {
    return NextResponse.json(
      { error: "Merchant account is not approved." },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }

  const { isSuperAdmin } = await resolveSuperAdminStatus(merchant.discordId);
  const branding = resolveMerchantCheckoutBranding(merchant);
  const cooldown = computeBrandingCooldown(merchant.lastBrandingChangeAt, isSuperAdmin);

  return NextResponse.json(
    {
      ok: true,
      checkoutBranding: branding,
      lastBrandingChangeAt: merchant.lastBrandingChangeAt
        ? new Date(merchant.lastBrandingChangeAt).toISOString()
        : null,
      nextChangeAt: cooldown.nextChangeAt,
      inCooldown: cooldown.inCooldown,
      isSuperAdmin,
      cooldownHours: BRANDING_COOLDOWN_HOURS,
    },
    { headers: NO_STORE_HEADERS },
  );
}

/**
 * PUT /api/dashboard/checkout-design
 *
 * Updates checkout appearance (`storeName`, `logoUrl`, `brandColor`, `mode`,
 * `supportLine`, or `{ reset: true }`). Protected by TOTP 2FA step-up and
 * an atomic 72-hour cooldown filter (super admin exempt).
 */
export async function PUT(request: Request) {
  const guard = await requireStepUp(request);
  if (!guard.ok || !guard.merchant || !guard.merchantId) {
    return guard.response!;
  }

  const merchant = guard.merchant;
  const merchantId = merchantIdString(merchant);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const fallbackStoreName = sanitizeCheckoutStoreName(
    [merchant.discordUsername, merchant.businessName, merchant.branding?.name],
    "Verified Store",
  );
  const validated = validateCheckoutBrandingPayload(body, fallbackStoreName);
  if (!validated.ok) {
    return NextResponse.json(
      { error: validated.error },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const { isSuperAdmin, actorRole } = await resolveSuperAdminStatus(merchant.discordId);
  const prevBranding = resolveMerchantCheckoutBranding(merchant);
  const nowDate = new Date();

  try {
    const result = await updateMerchantCheckoutBrandingAtomic({
      merchantId,
      checkoutBranding: {
        storeName: validated.value.storeName,
        logoUrl: validated.value.logoUrl,
        brandColor: validated.value.brandColor,
        mode: validated.value.mode,
        supportLine: validated.value.supportLine,
        updatedAt: nowDate.toISOString(),
      },
      cooldownBypassed: isSuperAdmin,
      nowDate,
    });

    if (!result.ok) {
      if (result.code === "COOLDOWN") {
        const nextMs = result.nextChangeAt ? new Date(result.nextChangeAt).getTime() : nowDate.getTime() + 3600_000;
        const retryAfterSeconds = Math.max(1, Math.ceil((nextMs - nowDate.getTime()) / 1000));
        return NextResponse.json(
          {
            error: "COOLDOWN",
            message: `Checkout design can only be changed once every ${BRANDING_COOLDOWN_HOURS} hours.`,
            nextChangeAt: result.nextChangeAt ?? null,
          },
          {
            status: 429,
            headers: {
              ...NO_STORE_HEADERS,
              "Retry-After": String(retryAfterSeconds),
            },
          },
        );
      }

      if (result.code === "NOT_APPROVED") {
        return NextResponse.json(
          { error: "Merchant account is not approved." },
          { status: 403, headers: NO_STORE_HEADERS },
        );
      }

      return NextResponse.json(
        { error: "Account not found." },
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }

    const changedFields = diffBrandingChangedFields(prevBranding, validated.value);
    const ip = clientIp(request);
    const userAgent = request.headers.get("user-agent");

    enqueueAudit(async () => {
      await logEvent({
        actorId: merchant.discordId ?? merchantId,
        actorRole,
        merchantId,
        action: "checkout_design.updated",
        targetType: "merchant",
        targetId: merchantId,
        outcome: "success",
        ip,
        userAgent,
        meta: {
          changedFields: changedFields.join(","),
          cooldownBypassed: isSuperAdmin,
          mode: validated.value.mode,
        },
      });
    });

    const savedBranding = resolveMerchantCheckoutBranding(result.merchant);
    const cooldown = computeBrandingCooldown(
      result.lastBrandingChangeAt,
      isSuperAdmin,
      nowDate.getTime(),
    );

    return NextResponse.json(
      {
        ok: true,
        checkoutBranding: savedBranding,
        lastBrandingChangeAt: result.lastBrandingChangeAt.toISOString(),
        nextChangeAt: cooldown.nextChangeAt,
        inCooldown: cooldown.inCooldown,
        isSuperAdmin,
        cooldownHours: BRANDING_COOLDOWN_HOURS,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    console.error(
      "[dashboard/checkout-design] Save failed:",
      error instanceof Error ? error.message : "unknown",
    );
    return NextResponse.json(
      { error: "Could not save checkout design." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
