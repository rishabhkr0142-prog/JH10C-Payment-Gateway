import { NextResponse } from "next/server";
import {
  NO_STORE_HEADERS,
  formatSafeAdminMerchantEmail,
  isSuperAdminId,
  requireSuperAdminStepUp,
} from "@/lib/auth/roles";
import { log, publicError } from "@/lib/logging";
import {
  deleteMerchantCompletely,
  findMerchantById,
  type DeleteStepId,
} from "@/lib/models/merchants";
import { clientIp } from "@/lib/rate-limit";
import { revalidatePublicSite } from "@/lib/revalidate";
import { validateDeleteMerchant } from "@/lib/validation-gateway";

export interface WorkflowStepResult {
  id: string;
  label: string;
  status: "pending" | "running" | "done" | "failed";
}

const STEP_DEFS: ReadonlyArray<{ id: DeleteStepId; label: string }> = [
  { id: "permission", label: "Checking permission" },
  { id: "revoke", label: "Revoking credentials & retiring inbox" },
  { id: "audit", label: "Saving audit log" },
  { id: "records", label: "Clearing orders, payments & reviews" },
  { id: "cleanup", label: "Clearing forwarding, UPI changes & rate limits" },
  { id: "merchant", label: "Removing merchant record" },
  { id: "done", label: "Done" },
];

function buildSteps(failedAt?: DeleteStepId): WorkflowStepResult[] {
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
 * POST /api/admin/merchants/[id]/delete
 *
 * Super-admin + TOTP step-up only. Revokes access immediately, retires the
 * merchant's forwarding inbox address, writes ONE `merchant.deleted` audit log
 * entry beforehand, and permanently removes the merchant record and ALL its
 * data (orders including paid, payments, reviews, UPI changes, forwarding
 * verification tokens, and signup rate limits). Never deletes `auditLogs` or
 * `bans` entries.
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
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const parsed = validateDeleteMerchant(body);
  if (!parsed.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: parsed.error,
        failedStep: "permission",
        steps: buildSteps("permission"),
      },
      { status: 400, headers: NO_STORE_HEADERS },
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
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }

    if (target.discordId && isSuperAdminId(target.discordId)) {
      return NextResponse.json(
        {
          ok: false,
          error: "Super admin merchant accounts cannot be deleted.",
          failedStep: "permission",
          steps: buildSteps("permission"),
        },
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
        {
          ok: false,
          error: "Typed email does not match this merchant's identifier.",
          failedStep: "permission",
          steps: buildSteps("permission"),
        },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const result = await deleteMerchantCompletely(id, {
      adminDiscordId: guard.discordId,
      adminUsername: guard.session.username ?? "",
      note: parsed.value.note,
      ip: clientIp(request),
    });

    if (!result.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: result.message,
          failedStep: result.failedStep ?? "revoke",
          steps: buildSteps(result.failedStep ?? "revoke"),
        },
        {
          status: result.code === "NOT_FOUND" ? 404 : result.code === "FORBIDDEN_SUPER_ADMIN" ? 403 : 409,
          headers: NO_STORE_HEADERS,
        },
      );
    }

    revalidatePublicSite();
    log.info("admin/merchants/delete", `Cleared & deleted merchant ${id} by ${guard.discordId}`);

    return NextResponse.json(
      {
        ok: true,
        removed: result.removedCounts,
        steps: buildSteps(),
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    log.error("admin/merchants/delete", "Failed to delete merchant", error);
    return NextResponse.json(
      {
        ok: false,
        error: publicError(error),
        failedStep: "records",
        steps: buildSteps("records"),
      },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
