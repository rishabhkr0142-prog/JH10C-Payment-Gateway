import { NextResponse } from "next/server";
import { NO_STORE_HEADERS, formatSafeAdminMerchantEmail, requireSuperAdminStepUp } from "@/lib/auth/roles";
import { log, publicError } from "@/lib/logging";
import { writeAuditNonBlocking } from "@/lib/models/audit";
import {
  findMerchantById,
  softDeleteMerchantAccount,
} from "@/lib/models/merchants";
import { clientIp } from "@/lib/rate-limit";
import { revalidatePublicSite } from "@/lib/revalidate";
import { validateDeleteMerchant } from "@/lib/validation-gateway";

export type SoftDeleteStepId = "permission" | "revoke" | "orders" | "audit" | "done";

export interface WorkflowStepResult {
  id: string;
  label: string;
  status: "pending" | "running" | "done" | "failed";
}

const STEP_DEFS: ReadonlyArray<{ id: SoftDeleteStepId; label: string }> = [
  { id: "permission", label: "Checking permission" },
  { id: "revoke", label: "Revoking API key and login" },
  { id: "orders", label: "Expiring pending orders" },
  { id: "audit", label: "Saving audit log" },
  { id: "done", label: "Done" },
];

function buildSteps(failedAt?: SoftDeleteStepId): WorkflowStepResult[] {
  if (!failedAt) {
    return STEP_DEFS.map((step) => ({ ...step, status: "done" }));
  }
  const failIndex = STEP_DEFS.findIndex((s) => s.id === failedAt);
  return STEP_DEFS.map((step, index) => ({
    ...step,
    status: index < failIndex ? "done" : index === failIndex ? "failed" : "pending",
  }));
}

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
      { status: 400 },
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

    const result = await softDeleteMerchantAccount(id, {
      adminDiscordId: guard.discordId,
      note: parsed.value.note,
    });

    if (!result.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: result.message,
          failedStep: "revoke",
          steps: buildSteps("revoke"),
        },
        { status: result.code === "NOT_FOUND" ? 404 : 409 },
      );
    }

    writeAuditNonBlocking({
      actor: guard.discordId,
      actorId: guard.discordId,
      role: "super_admin",
      action: "merchant.delete",
      targetId: id,
      merchantId: id,
      details: {
        adminUsername: guard.session.username ?? "",
        note: parsed.value.note,
        expiredOrders: result.expiredOrders,
      },
      ip: clientIp(request),
    });

    revalidatePublicSite();
    log.info("admin/merchants/delete", `Soft-deleted merchant ${id} by ${guard.discordId}`);

    return NextResponse.json(
      {
        ok: true,
        merchant: result.merchant,
        expiredOrders: result.expiredOrders,
        steps: buildSteps(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    log.error("admin/merchants/delete", "Failed to delete merchant", error);
    return NextResponse.json(
      {
        ok: false,
        error: publicError(error),
        failedStep: "orders",
        steps: buildSteps("orders"),
      },
      { status: 500 },
    );
  }
}
