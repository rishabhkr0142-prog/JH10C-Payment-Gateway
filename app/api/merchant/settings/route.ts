import { NextResponse, after } from "next/server";
import { requireStepUp } from "@/lib/auth/gateway-guard";
import { validateAllowedOriginsList } from "@/lib/checkout/allowed-origins";
import { writeAudit } from "@/lib/models/audit";
import { findMerchantById, merchantIdString, updateMerchant } from "@/lib/models/merchants";
import type { AutoDeleteExpiredConfig, MerchantCheckoutBranding } from "@/lib/models/gateway-types";
import { validateAutoDeleteInput } from "@/lib/orders/cleanup-core";
import { clientIp } from "@/lib/rate-limit";
import { validateWebhookUrl } from "@/lib/validation-gateway";

/**
 * PATCH /api/merchant/settings
 *
 * Updates merchant settings guarded by TOTP 2FA step-up:
 * - `webhookUrl` (https only)
 * - `allowedOrigins` (max 10 exact https:// origins, http://localhost only for dev)
 * - `storeName` (2-60 chars display name shown on checkout; "OWNER" rejected)
 * - `autoDeleteExpired` (`{ enabled, afterMinutes }`)
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function enqueueAudit(fn: () => Promise<void>): void {
  try {
    after(fn);
  } catch {
    void fn();
  }
}

export async function PATCH(request: Request) {
  const guard = await requireStepUp(request);
  if (!guard.ok) return guard.response!;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400, headers: NO_STORE });
  }

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400, headers: NO_STORE });
  }

  const record = body as Record<string, unknown>;
  const hasWebhook = Object.prototype.hasOwnProperty.call(record, "webhookUrl");
  const hasOrigins = Object.prototype.hasOwnProperty.call(record, "allowedOrigins");
  const hasStoreName = Object.prototype.hasOwnProperty.call(record, "storeName");
  const hasAutoDelete = Object.prototype.hasOwnProperty.call(record, "autoDeleteExpired");

  if (!hasWebhook && !hasOrigins && !hasStoreName && !hasAutoDelete) {
    return NextResponse.json(
      {
        error:
          "Provide webhookUrl, allowedOrigins, storeName, or autoDeleteExpired to update.",
      },
      { status: 400, headers: NO_STORE },
    );
  }

  const patch: {
    webhookUrl?: string;
    allowedOrigins?: string[];
    businessName?: string;
    branding?: { name: string; logoUrl: string; color: string };
    checkoutBranding?: MerchantCheckoutBranding;
    autoDeleteExpired?: AutoDeleteExpiredConfig;
  } = {};

  let nextWebhookUrl: string | undefined;
  let nextAllowedOrigins: string[] | undefined;
  let nextStoreName: string | undefined;
  let nextAutoDelete: AutoDeleteExpiredConfig | undefined;

  if (hasWebhook) {
    const webhook = validateWebhookUrl(record.webhookUrl);
    if (!webhook.ok) {
      return NextResponse.json({ error: webhook.error }, { status: 400, headers: NO_STORE });
    }
    nextWebhookUrl = webhook.value;
    patch.webhookUrl = webhook.value;
  }

  if (hasOrigins) {
    const originsCheck = validateAllowedOriginsList(record.allowedOrigins);
    if (!originsCheck.ok) {
      return NextResponse.json({ error: originsCheck.error }, { status: 400, headers: NO_STORE });
    }
    nextAllowedOrigins = originsCheck.origins;
    patch.allowedOrigins = originsCheck.origins;
  }

  if (hasStoreName) {
    const cleaned = String(record.storeName ?? "").replace(/\s+/g, " ").trim();
    if (cleaned.length < 2 || cleaned.length > 60) {
      return NextResponse.json(
        { error: "Store name must be between 2 and 60 characters." },
        { status: 400, headers: NO_STORE },
      );
    }
    if (/^(owner|owner account|admin)$/i.test(cleaned)) {
      return NextResponse.json(
        { error: "Choose a store name visible to buyers (reserved role names are not allowed)." },
        { status: 400, headers: NO_STORE },
      );
    }
    nextStoreName = cleaned;
  }

  if (hasAutoDelete) {
    const autoCheck = validateAutoDeleteInput(record.autoDeleteExpired);
    if (!autoCheck.ok) {
      return NextResponse.json({ error: autoCheck.error }, { status: 400, headers: NO_STORE });
    }
    nextAutoDelete = autoCheck.value;
    patch.autoDeleteExpired = autoCheck.value;
  }

  try {
    const merchant = await findMerchantById(guard.merchantId!);
    if (!merchant) {
      return NextResponse.json({ error: "Account not found." }, { status: 404, headers: NO_STORE });
    }

    if (nextStoreName !== undefined) {
      patch.businessName = nextStoreName;
      patch.branding = {
        name: nextStoreName,
        logoUrl: merchant.branding?.logoUrl ?? "",
        color: merchant.branding?.color ?? "#ffffff",
      };
      if (merchant.checkoutBranding) {
        patch.checkoutBranding = {
          ...merchant.checkoutBranding,
          storeName: nextStoreName,
        };
      }
    }

    const mId = merchantIdString(merchant);
    await updateMerchant(mId, patch);

    const ip = clientIp(request);
    const userAgent = request.headers.get("user-agent");
    const actor = merchant.discordId ?? merchant.email;

    enqueueAudit(async () => {
      if (nextWebhookUrl !== undefined) {
        await writeAudit({
          actor,
          role: "merchant",
          action: "webhook.updated",
          targetType: "webhook",
          merchantId: mId,
          outcome: "success",
          details: { hasWebhook: nextWebhookUrl.length > 0 },
          ip,
          userAgent,
        });
      }

      if (nextAllowedOrigins !== undefined) {
        await writeAudit({
          actor,
          role: "merchant",
          action: "allowed_domains.updated",
          targetType: "merchant",
          targetId: mId,
          merchantId: mId,
          outcome: "success",
          details: { count: nextAllowedOrigins.length },
          ip,
          userAgent,
        });
      }

      if (nextStoreName !== undefined) {
        await writeAudit({
          actor,
          role: "merchant",
          action: "store_profile.updated",
          targetType: "merchant",
          targetId: mId,
          merchantId: mId,
          outcome: "success",
          ip,
          userAgent,
        });
      }

      if (nextAutoDelete !== undefined) {
        await writeAudit({
          actor,
          role: "merchant",
          action: "auto_delete.updated",
          targetType: "merchant",
          targetId: mId,
          merchantId: mId,
          outcome: "success",
          details: {
            enabled: nextAutoDelete.enabled,
            afterMinutes: nextAutoDelete.afterMinutes,
          },
          ip,
          userAgent,
        });
      }
    });

    return NextResponse.json(
      {
        ok: true,
        ...(nextWebhookUrl !== undefined ? { webhookUrl: nextWebhookUrl } : {}),
        ...(nextAllowedOrigins !== undefined ? { allowedOrigins: nextAllowedOrigins } : {}),
        ...(nextStoreName !== undefined ? { storeName: nextStoreName } : {}),
        ...(nextAutoDelete !== undefined ? { autoDeleteExpired: nextAutoDelete } : {}),
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    console.error("[merchant/settings] Update failed:", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "Could not save settings." }, { status: 500, headers: NO_STORE });
  }
}
