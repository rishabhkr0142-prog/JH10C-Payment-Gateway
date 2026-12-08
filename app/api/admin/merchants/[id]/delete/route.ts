import { NextResponse } from "next/server";
import { guardAdminMutation } from "@/lib/auth/api-guard";
import { log, publicError } from "@/lib/logging";
import { writeAudit } from "@/lib/models/audit";
import {
  findMerchantById,
  softDeleteMerchantAccount,
} from "@/lib/models/merchants";
import { clientIp } from "@/lib/rate-limit";
import { revalidatePublicSite } from "@/lib/revalidate";
import { validateDeleteMerchant } from "@/lib/validation-gateway";

/**
 * POST /api/admin/merchants/[id]/delete
 *
 * Soft-deletes a merchant account (`status: "deleted"`), revokes API keys,
 * webhook secrets, and active sessions, expires pending orders, preserves
 * historical orders/payments/audit logs, and keeps the unique email index
 * intact. Requires `[true, true, true]` confirmations + exact email match.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await guardAdminMutation(request);
  if (!guard.ok || !guard.discordId) return guard.response!;

  const { id } = await params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = validateDeleteMerchant(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  try {
    const target = await findMerchantById(id);
    if (!target) {
      return NextResponse.json({ error: "Merchant not found." }, { status: 404 });
    }

    if (parsed.value.confirmEmail !== target.email.trim().toLowerCase()) {
      return NextResponse.json(
        { error: "Typed email does not match this merchant's email address." },
        { status: 400 },
      );
    }

    const result = await softDeleteMerchantAccount(id, {
      adminDiscordId: guard.discordId,
      note: parsed.value.note,
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: result.message },
        { status: result.code === "NOT_FOUND" ? 404 : 409 },
      );
    }

    await writeAudit({
      actor: guard.discordId,
      action: "merchant.delete",
      merchantId: id,
      details: {
        adminUsername: guard.username ?? "",
        note: parsed.value.note,
        expiredOrders: result.expiredOrders,
      },
      ip: clientIp(request),
    });

    revalidatePublicSite();
    log.info("admin/merchants/delete", `Soft-deleted merchant ${id} by ${guard.discordId}`);

    return NextResponse.json(
      { ok: true, merchant: result.merchant, expiredOrders: result.expiredOrders },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    log.error("admin/merchants/delete", "Failed to delete merchant", error);
    return NextResponse.json({ error: publicError(error) }, { status: 500 });
  }
}
