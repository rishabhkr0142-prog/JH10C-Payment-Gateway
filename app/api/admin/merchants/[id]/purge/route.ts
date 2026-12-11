import { NextResponse } from "next/server";
import { NO_STORE_HEADERS, formatSafeAdminMerchantEmail, requireSuperAdminStepUp } from "@/lib/auth/roles";
import { log, publicError } from "@/lib/logging";
import {
  findMerchantById,
  purgeMerchant,
  type PurgeStepId,
} from "@/lib/models/merchants";
import { clientIp, rateLimitAll } from "@/lib/rate-limit";
import {
  RATE_LIMITS,
  adminPurgeKeyAdmin,
  adminPurgeKeyIp,
} from "@/lib/rate-limit-policy";
import { revalidatePublicSite } from "@/lib/revalidate";
import { validatePurgeMerchant } from "@/lib/validation-gateway";

export interface PurgeStepResult {
  id: PurgeStepId;
  label: string;
  status: "pending" | "running" | "done" | "failed";
}

const STEP_DEFS: ReadonlyArray<{ id: PurgeStepId; label: string }> = [
  { id: "permission", label: "Checking permission" },
  { id: "audit", label: "Saving audit log" },
  { id: "records", label: "Removing orders and payments" },
  { id: "cleanup", label: "Removing reviews and rate-limit keys" },
  { id: "merchant", label: "Removing merchant record" },
  { id: "done", label: "Done" },
];

function buildSteps(failedAt?: PurgeStepId): PurgeStepResult[] {
  if (!failedAt) {
    return STEP_DEFS.map((step) => ({ ...step, status: "done" }));
  }
  const failIndex = STEP_DEFS.findIndex((s) => s.id === failedAt);
  return STEP_DEFS.map((step, index) => ({
    ...step,
    status: index < failIndex ? "done" : index === failIndex ? "failed" : "pending",
  }));
}

/**
 * POST /api/admin/merchants/[id]/purge
 *
 * Permanently removes an already soft-deleted merchant, its non-paid orders,
 * unmatched payments, reviews, and signup/rate-limit keys, freeing both email
 * and discordId for future signup. Writes ONE `merchant.purged` audit log
 * entry beforehand and never deletes audit logs.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireSuperAdminStepUp(request);
  if (!guard.ok) {
    const authPayload = (await guard.response.clone().json().catch(() => ({}))) as { error?: string };
    return NextResponse.json(
      {
        ok: false,
        error: authPayload.error ?? "Forbidden.",
        failedStep: "permission",
        steps: buildSteps("permission"),
      },
      { status: guard.response.status, headers: NO_STORE_HEADERS },
    );
  }

  const ip = clientIp(request);
  const limit = await rateLimitAll([
    { key: adminPurgeKeyIp(ip), ...RATE_LIMITS.adminPurge.perIp },
    { key: adminPurgeKeyAdmin(guard.discordId), ...RATE_LIMITS.adminPurge.perAdmin },
  ]);

  if (!limit.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: "Too many purge attempts. Please try again later.",
        failedStep: "permission",
        steps: buildSteps("permission"),
      },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  const { id } = await params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        ok: false,
        error: "Invalid JSON body.",
        failedStep: "permission",
        steps: buildSteps("permission"),
      },
      { status: 400 },
    );
  }

  const parsed = validatePurgeMerchant(body);
  if (!parsed.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: parsed.error,
        failedStep: "permission",
        steps: buildSteps("permission"),
      },
      { status: 400 },
    );
  }

  try {
    const target = await findMerchantById(id);
    if (!target) {
      return NextResponse.json(
        {
          ok: false,
          error: "Merchant not found.",
          failedStep: "permission",
          steps: buildSteps("permission"),
        },
        { status: 404 },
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
        {
          ok: false,
          error: "Typed email does not match this merchant's email address.",
          failedStep: "permission",
          steps: buildSteps("permission"),
        },
        { status: 400 },
      );
    }

    const result = await purgeMerchant(id, {
      adminDiscordId: guard.discordId,
      adminUsername: guard.session.username,
      note: parsed.value.note,
      ip,
      forcePurgeRecords: parsed.value.forcePurgeRecords,
    });

    if (!result.ok) {
      const status =
        result.code === "NOT_FOUND"
          ? 404
          : result.code === "NOT_SOFT_DELETED" || result.code === "HAS_PAID_RECORDS"
            ? 409
            : 500;
      return NextResponse.json(
        {
          ok: false,
          error: result.message,
          failedStep: result.failedStep,
          paidOrders: result.paidOrders,
          claimedPayments: result.claimedPayments,
          steps: buildSteps(result.failedStep),
        },
        { status },
      );
    }

    revalidatePublicSite();
    log.info("admin/merchants/purge", `Permanently purged merchant ${id} by ${guard.discordId}`);

    return NextResponse.json(
      {
        ok: true,
        removedCounts: result.removedCounts,
        steps: buildSteps(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    log.error("admin/merchants/purge", "Failed to purge merchant", error);
    return NextResponse.json(
      {
        ok: false,
        error: publicError(error),
        failedStep: "merchant",
        steps: buildSteps("merchant"),
      },
      { status: 500 },
    );
  }
}
