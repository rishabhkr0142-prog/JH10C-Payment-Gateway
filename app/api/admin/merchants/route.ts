import { NextResponse } from "next/server";
import { guardAdminMutation, requireAdmin } from "@/lib/auth/api-guard";
import { NO_STORE_HEADERS, requireSuperAdminStepUp } from "@/lib/auth/roles";
import { maskIp, sanitizeActorId } from "@/lib/audit/log-core";
import { log, publicError } from "@/lib/logging";
import { listAuditLogs, writeAuditNonBlocking } from "@/lib/models/audit";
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
import { createStepTimer } from "@/lib/perf/timing";
import { clientIp } from "@/lib/rate-limit";
import { revalidatePublicSite } from "@/lib/revalidate";
import { validateAdminMerchantAction } from "@/lib/validation-gateway";

/**
 * Admin merchants console API:
 *   GET   -> filter/search/paginate merchants OR fetch single merchant + audit history (`?detailId=`)
 *   PATCH -> approve, reject, suspend, or reactivate a merchant (single-pass auth/step-up + non-blocking audit)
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
            actor: sanitizeActorId(entry.actorId ?? entry.actor),
            action: entry.action,
            note: typeof entry.details?.note === "string" ? sanitizeActorId(entry.details.note) : "",
            ip: entry.ipMasked ?? maskIp(entry.ip),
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
    return NextResponse.json(
      { ...result, viewerRole: guard.role ?? "admin" },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    log.error("admin/merchants", "Failed to load merchants", error);
    return NextResponse.json({ error: publicError(error) }, { status: 500, headers: NO_STORE_HEADERS });
  }
}

export async function PATCH(request: Request) {
  const timer = createStepTimer("PATCH /api/admin/merchants");

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const parsed = validateAdminMerchantAction(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400, headers: NO_STORE_HEADERS });
  }
  timer.mark("validate");

  const { merchantId, action, note } = parsed.value;
  let discordId: string;
  let username: string;
  let role: "super_admin" | "admin";

  // Single auth/role/step-up pass: suspend & reactivate require super_admin + TOTP step-up directly
  // instead of running guardAdminMutation() and then re-running role checks inside requireSuperAdminStepUp().
  if (action === "suspend" || action === "reactivate") {
    const stepUp = await requireSuperAdminStepUp(request);
    timer.mark("authAndStepUp");
    if (!stepUp.ok) return stepUp.response;
    discordId = stepUp.discordId;
    username = stepUp.session.username;
    role = stepUp.role;
  } else {
    const guard = await guardAdminMutation(request);
    timer.mark("authRole");
    if (!guard.ok || !guard.discordId || !guard.role) return guard.response!;
    discordId = guard.discordId;
    username = guard.username ?? "";
    role = guard.role;
  }

  const ip = clientIp(request);

  try {
    let result;
    if (action === "approve") {
      result = await approveMerchantAccount(merchantId, {
        adminDiscordId: discordId,
        note,
      });
    } else if (action === "reject") {
      result = await rejectMerchantAccount(merchantId, {
        adminDiscordId: discordId,
        note,
      });
    } else if (action === "suspend") {
      result = await suspendMerchantAccount(merchantId, {
        adminDiscordId: discordId,
        note,
      });
    } else if (action === "reactivate") {
      result = await reactivateMerchantAccount(merchantId, {
        adminDiscordId: discordId,
        note,
      });
    } else if (action === "approve_upi") {
      result = await approvePendingUpiChange(merchantId, {
        adminDiscordId: discordId,
        note,
        ip,
      });
    } else {
      result = await cancelPendingUpiChange(merchantId, { note });
    }
    timer.mark("dbWrite");

    if (!result.ok) {
      timer.flush({ status: result.code === "NOT_FOUND" ? 404 : 409 });
      return NextResponse.json(
        { error: result.message },
        { status: result.code === "NOT_FOUND" ? 404 : 409, headers: NO_STORE_HEADERS },
      );
    }

    // Best-effort non-blocking audit write so DB round-trip never stalls the response.
    writeAuditNonBlocking({
      actor: discordId,
      actorId: discordId,
      role,
      action: `merchant.admin.${action}`,
      targetId: merchantId,
      merchantId,
      details: {
        adminUsername: username,
        previousStatus: result.previousStatus,
        nextStatus: result.merchant.status,
        note,
      },
      ip,
    });

    revalidatePublicSite();
    timer.mark("enqueueAuditAndRevalidate");
    timer.flush({ status: 200 });

    return NextResponse.json(
      { ok: true, merchant: result.merchant, previousStatus: result.previousStatus },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    log.error("admin/merchants", "Failed to update merchant status", error);
    return NextResponse.json({ error: publicError(error) }, { status: 500, headers: NO_STORE_HEADERS });
  }
}
