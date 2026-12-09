import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { guardMerchantMutation } from "@/lib/auth/gateway-guard";
import { writeAudit } from "@/lib/models/audit";
import {
  isTotpEnabled,
  saveMerchantPendingTotpSecret,
} from "@/lib/models/merchants";
import { clientIp } from "@/lib/rate-limit";
import {
  TotpNotConfiguredError,
  encryptTotpSecret,
  generateTotpSetup,
  isTotpEncryptionConfigured,
} from "@/lib/security/totp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

export async function POST(request: Request) {
  const guard = await guardMerchantMutation(request);
  if (!guard.ok || !guard.merchant || !guard.merchantId) {
    return guard.response!;
  }

  if (!isTotpEncryptionConfigured()) {
    return NextResponse.json(
      {
        error: "TOTP_NOT_CONFIGURED",
        message: "Two-factor authentication is not configured on this server.",
      },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  if (isTotpEnabled(guard.merchant)) {
    return NextResponse.json(
      { error: "Two-factor authentication is already enabled." },
      { status: 409, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const { secret, otpauthUri } = generateTotpSetup(guard.merchant.email);
    const pendingSecretEnc = encryptTotpSecret(secret);
    await saveMerchantPendingTotpSecret(guard.merchantId, pendingSecretEnc);

    const qrDataUrl = await QRCode.toDataURL(otpauthUri, {
      width: 220,
      margin: 2,
      color: { dark: "#111111", light: "#ffffff" },
    });

    await writeAudit({
      actor: guard.merchant.discordId ?? guard.merchant.email,
      action: "merchant.2fa.setup_started",
      merchantId: guard.merchantId,
      details: {},
      ip: clientIp(request),
    });

    return NextResponse.json(
      { ok: true, otpauthUri, qrDataUrl, manualSecret: secret },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    if (error instanceof TotpNotConfiguredError) {
      return NextResponse.json(
        { error: "TOTP_NOT_CONFIGURED", message: "Two-factor encryption key is invalid." },
        { status: 503, headers: NO_STORE_HEADERS },
      );
    }
    console.error(
      "[dashboard/2fa/setup] Failed:",
      error instanceof Error ? error.message : "unknown",
    );
    return NextResponse.json(
      { error: "Could not start two-factor setup." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
