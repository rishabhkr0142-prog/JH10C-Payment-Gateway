import { NextResponse } from "next/server";
import { guardAdminMutation, requireAdmin } from "@/lib/auth/api-guard";
import { log, publicError } from "@/lib/logging";
import { listAuditLogs, writeAudit } from "@/lib/models/audit";
import { MERCHANT_STATUSES, type MerchantStatus } from "@/lib/models/gateway-types";
import {
  approveMerchantAccount,
  approvePendingUpiChange,
  cancelPendingUpiChange,
  findMerchantById,
  queryAdminMerchants,
  reactivateMerchantAccount,
  rejectMerchantAccount,
  suspendMerchantAccount,
  toAdminMerchantView,
} from "@/lib/models/merchants";
import { clientIp } from "@/lib/rate-limit";
import { revalidatePublicSite } from "@/lib/revalidate";
import { validateAdminMerchantAction } from "@/lib/validation-gateway";

/**
 * Admin merchants console API:
 *   GET   -> filter/search/paginate merchants OR fetch single merchant + audit history (`?detailId=`)
 *   PATCH -> approve, reject, suspend, or reactivate a merchant (CSRF origin checked + audited)
 *
 * Never exposes password hashes, API key hashes, webhook secrets, or sealed keys.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_STATUS_FILTERS = new Set<string>(["all", ...MERCHANT_STATUSES]);

export async function GET(request: Request) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return guard.response!;

  const url = new URL(request.url);
  const detailId = url.searchParams.get("detailId")?.trim();

  try {
    if (detailId) {
      const [merchant, logs] = await Promise.all([
        findMerchantById(detailId),
        listAuditLogs({ merchantId: detailId, limit: 30 }),
      ]);
      if (!merchant) {
        return NextResponse.json({ error: "Merchant not found." }, { status: 404 });
      }
      return NextResponse.json(
        {
          merchant: toAdminMerchantView(merchant),
          auditLogs: logs.map((entry) => ({
            id: entry._id.toString(),
            actor: entry.actor,
            action: entry.action,
            note: typeof entry.details?.note === "string" ? entry.details.note : "",
            ip: entry.ip,
            createdAt: entry.createdAt,
          })),
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    const rawStatus = url.searchParams.get("status") ?? "all";
    const status = (ALLOWED_STATUS_FILTERS.has(rawStatus) ? rawStatus : "all") as
      | "all"
      | MerchantStatus;
    const search = url.searchParams.get("q") ?? "";
    const page = Number(url.searchParams.get("page") ?? "1") || 1;
    const pageSize = Number(url.searchParams.get("pageSize") ?? "15") || 15;

    const result = await queryAdminMerchants({ status, search, page, pageSize });
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    log.error("admin/merchants", "Failed to load merchants", error);
    return NextResponse.json({ error: publicError(error) }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const guard = await guardAdminMutation(request);
  if (!guard.ok || !guard.discordId) return guard.response!;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = validateAdminMerchantAction(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const { merchantId, action, note } = parsed.value;
  const ip = clientIp(request);

  try {
    let result;
    if (action === "approve") {
      result = await approveMerchantAccount(merchantId, {
        adminDiscordId: guard.discordId,
        note,
      });
    } else if (action === "reject") {
      result = await rejectMerchantAccount(merchantId, {
        adminDiscordId: guard.discordId,
        note,
      });
    } else if (action === "suspend") {
      result = await suspendMerchantAccount(merchantId, {
        adminDiscordId: guard.discordId,
        note,
      });
    } else if (action === "reactivate") {
      result = await reactivateMerchantAccount(merchantId, {
        adminDiscordId: guard.discordId,
        note,
      });
    } else if (action === "approve_upi") {
      result = await approvePendingUpiChange(merchantId, {
        adminDiscordId: guard.discordId,
        note,
        ip,
      });
    } else {
      result = await cancelPendingUpiChange(merchantId, { note });
    }

    if (!result.ok) {
      return NextResponse.json(
        { error: result.message },
        { status: result.code === "NOT_FOUND" ? 404 : 409 },
      );
    }

    await writeAudit({
      actor: guard.discordId,
      action: `merchant.admin.${action}`,
      merchantId,
      details: {
        adminUsername: guard.username ?? "",
        previousStatus: result.previousStatus,
        nextStatus: result.merchant.status,
        note,
      },
      ip,
    });

    revalidatePublicSite();
    log.info(
      "admin/merchants",
      `Merchant ${merchantId} -> ${result.merchant.status} (${action}) by ${guard.discordId}`,
    );

    return NextResponse.json(
      { ok: true, merchant: result.merchant },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    log.error("admin/merchants", "Failed to update merchant status", error);
    return NextResponse.json({ error: publicError(error) }, { status: 500 });
  }
}
