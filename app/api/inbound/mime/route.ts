import { createHmac } from "node:crypto";
import { NextResponse } from "next/server";
import { digestsMatch, parseInboxAddress } from "@/lib/auth/gateway-crypto";
import { verifyInboundDkim } from "@/lib/inbound/dkim";
import {
  parseFamAppReceiptEmail,
  parseGoogleForwardingEmail,
  parseGoogleForwardingVerificationLink,
} from "@/lib/inbound/parser";
import { logEvent } from "@/lib/audit/log";
import { writeAudit } from "@/lib/models/audit";
import {
  clearMerchantForwardingVerifications,
  saveForwardingVerification,
} from "@/lib/models/forwarding-verification";
import { runAcceptedPaymentPostProcess } from "@/lib/inbound/accepted-post-process";
import { consumeInboundReplayToken } from "@/lib/models/inbound-tokens";
import {
  findMerchantByInboxId,
  inboundDomain,
  merchantIdString,
  recordMerchantInboundOutcome,
  resolveMerchantStatus,
  saveMerchantForwardingConfirmation,
} from "@/lib/models/merchants";
import { insertInboundPayment } from "@/lib/models/payments";
import { reconcileInboundPayment } from "@/lib/models/reconcile";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { RATE_LIMITS, inboundIngestionKeyMerchant } from "@/lib/rate-limit-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 1024 * 1024; // 1 MB hard cap
const SIGNATURE_MAX_AGE_SECONDS = 5 * 60;
const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

async function readLimitedText(request: Request, maxBytes: number): Promise<string | null> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredLength = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      return null;
    }
  }

  const stream = request.body;
  if (!stream) return "";

  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;

    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }

  return Buffer.concat(chunks, totalBytes).toString("utf8");
}

function verifyMailgunSignature(options: {
  secret: string;
  timestamp: string;
  token: string;
  signature: string;
}): boolean {
  const tsRaw = options.timestamp.trim();
  const token = options.token;
  const providedSig = options.signature.trim().toLowerCase();

  if (!tsRaw || !token || !/^[a-f0-9]{64}$/.test(providedSig)) {
    return false;
  }

  if (!/^\d{9,12}$/.test(tsRaw)) {
    return false;
  }

  const tsSeconds = Number.parseInt(tsRaw, 10);
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(tsSeconds) || Math.abs(nowSeconds - tsSeconds) > SIGNATURE_MAX_AGE_SECONDS) {
    return false;
  }

  const expectedHex = createHmac("sha256", options.secret)
    .update(`${tsRaw}${token}`, "utf8")
    .digest("hex");

  return digestsMatch(expectedHex, providedSig);
}

export async function POST(request: Request) {
  const secret = (process.env.INBOUND_WEBHOOK_SECRET ?? "").trim();
  if (!secret) {
    console.error("[inbound/mime] INBOUND_WEBHOOK_SECRET is not configured.");
    return NextResponse.json(
      { error: "Inbound webhook not configured." },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  const contentType = (request.headers.get("content-type") ?? "").toLowerCase();
  if (!contentType.includes("application/x-www-form-urlencoded")) {
    return NextResponse.json(
      { error: "Unsupported content type." },
      { status: 406, headers: NO_STORE_HEADERS },
    );
  }

  const rawFormBody = await readLimitedText(request, MAX_BODY_BYTES);
  if (rawFormBody === null) {
    return NextResponse.json(
      { error: "Payload exceeds 1 MB cap." },
      { status: 413, headers: NO_STORE_HEADERS },
    );
  }

  const form = new URLSearchParams(rawFormBody);
  const timestamp = form.get("timestamp") ?? "";
  const token = form.get("token") ?? "";
  const signature = form.get("signature") ?? "";

  if (!verifyMailgunSignature({ secret, timestamp, token, signature })) {
    return NextResponse.json(
      { error: "Invalid signature." },
      { status: 406, headers: NO_STORE_HEADERS },
    );
  }

  const ip = clientIp(request);

  try {
    const freshToken = await consumeInboundReplayToken(token);
    if (!freshToken) {
      return NextResponse.json(
        { error: "Replay token rejected." },
        { status: 406, headers: NO_STORE_HEADERS },
      );
    }

    const recipient = form.get("recipient") ?? "";
    const bodyMime = form.get("body-mime") ?? "";

    if (!recipient.trim() || !bodyMime.trim()) {
      return NextResponse.json({ ok: true, outcome: "dropped" }, { headers: NO_STORE_HEADERS });
    }

    const parsedRecipient = parseInboxAddress(recipient);
    if (!parsedRecipient || parsedRecipient.domain !== inboundDomain().toLowerCase()) {
      return NextResponse.json({ ok: true, outcome: "dropped" }, { headers: NO_STORE_HEADERS });
    }

    const merchant = await findMerchantByInboxId(parsedRecipient.localPart);
    if (!merchant) {
      return NextResponse.json({ ok: true, outcome: "dropped" }, { headers: NO_STORE_HEADERS });
    }
    const merchantStatus = resolveMerchantStatus(merchant);
    if (merchantStatus === "banned") {
      return NextResponse.json(
        { error: "Merchant account is banned." },
        { status: 403, headers: NO_STORE_HEADERS },
      );
    }
    if (merchantStatus !== "approved") {
      return NextResponse.json({ ok: true, outcome: "dropped" }, { headers: NO_STORE_HEADERS });
    }

    const merchantId = merchantIdString(merchant);

    const { limit, windowSeconds } = RATE_LIMITS.inboundIngestion.perMerchant;
    const rateKey = inboundIngestionKeyMerchant(merchantId);
    const [softLimit, hardLimit] = await Promise.all([
      rateLimit(rateKey, limit, windowSeconds),
      rateLimit(`${rateKey}:hard`, limit * 5, windowSeconds),
    ]);

    if (!softLimit.allowed) {
      await recordMerchantInboundOutcome(merchantId, "rateLimited");
      const hardDropped = !hardLimit.allowed;
      await writeAudit({
        actor: "inbound:mailgun",
        action: "inbound.rate_limit_exceeded",
        merchantId,
        details: { outcome: hardDropped ? "dropped" : "continued" },
        ip,
      });
      console.warn(
        `[inbound/mime] merchant=${merchantId} action=inbound.rate_limit_exceeded hardDropped=${hardDropped}`,
      );
      if (hardDropped) {
        return NextResponse.json({ ok: true, outcome: "rate_limited" }, { headers: NO_STORE_HEADERS });
      }
    }

    const dkimResult = await verifyInboundDkim(bodyMime);
    if (!dkimResult.ok) {
      await recordMerchantInboundOutcome(merchantId, "rejected");
      await writeAudit({
        actor: "inbound:mailgun",
        action: "payment.inbound_rejected",
        merchantId,
        details: { reason: dkimResult.reason, fromDomain: dkimResult.fromDomain },
        ip,
      });
      console.warn(`[inbound/mime] merchant=${merchantId} outcome=rejected reason=${dkimResult.reason}`);
      return NextResponse.json({ ok: true, outcome: "rejected" }, { headers: NO_STORE_HEADERS });
    }

    if (dkimResult.kind === "google_forwarding") {
      const parsedGoogle = await parseGoogleForwardingEmail(bodyMime);
      if (parsedGoogle.outcome === "confirmation") {
        await saveMerchantForwardingConfirmation(merchantId, parsedGoogle.code);
        const optionalLink = await parseGoogleForwardingVerificationLink(bodyMime);
        let verificationId: string | undefined;
        if (optionalLink) {
          const savedLink = await saveForwardingVerification(merchantId, optionalLink);
          if (savedLink.saved) verificationId = savedLink.id;
        }
        await writeAudit({
          actor: "inbound:gmail_forwarding",
          action: "merchant.forwarding.confirmation_received",
          merchantId,
          details: {
            rawSha256: parsedGoogle.rawSha256,
            hasCode: true,
            hasLink: Boolean(verificationId),
            verificationId,
          },
          ip,
        });
        console.info(`[inbound/mime] merchant=${merchantId} outcome=forwarding_confirmation`);
        return NextResponse.json(
          { ok: true, outcome: "forwarding_confirmation" },
          { headers: NO_STORE_HEADERS },
        );
      }

      if (parsedGoogle.outcome === "link_confirmation") {
        const savedLink = await saveForwardingVerification(merchantId, parsedGoogle.link);
        if (!savedLink.saved) {
          await recordMerchantInboundOutcome(merchantId, "rejected");
          await writeAudit({
            actor: "inbound:gmail_forwarding",
            action: "payment.inbound_rejected",
            merchantId,
            details: { reason: "invalid_verification_link", rawSha256: parsedGoogle.rawSha256 },
            ip,
          });
          return NextResponse.json({ ok: true, outcome: "rejected" }, { headers: NO_STORE_HEADERS });
        }

        await writeAudit({
          actor: "inbound:gmail_forwarding",
          action: "merchant.forwarding.confirmation_received",
          merchantId,
          details: {
            rawSha256: parsedGoogle.rawSha256,
            hasCode: false,
            hasLink: true,
            verificationId: savedLink.id,
          },
          ip,
        });
        console.info(`[inbound/mime] merchant=${merchantId} outcome=forwarding_verification_link`);
        return NextResponse.json(
          { ok: true, outcome: "forwarding_confirmation" },
          { headers: NO_STORE_HEADERS },
        );
      }

      if (parsedGoogle.outcome === "ignored") {
        await recordMerchantInboundOutcome(merchantId, "ignored");
        return NextResponse.json({ ok: true, outcome: "ignored" }, { headers: NO_STORE_HEADERS });
      }

      await recordMerchantInboundOutcome(merchantId, "rejected");
      await writeAudit({
        actor: "inbound:gmail_forwarding",
        action: "payment.inbound_rejected",
        merchantId,
        details: { reason: parsedGoogle.reason, rawSha256: parsedGoogle.rawSha256 },
        ip,
      });
      return NextResponse.json({ ok: true, outcome: "rejected" }, { headers: NO_STORE_HEADERS });
    }

    const parsedFamApp = await parseFamAppReceiptEmail(bodyMime);
    if (parsedFamApp.outcome === "ignored") {
      await recordMerchantInboundOutcome(merchantId, "ignored");
      await writeAudit({
        actor: "inbound:famapp",
        action: "payment.inbound_ignored",
        merchantId,
        details: { reason: parsedFamApp.reason, rawSha256: parsedFamApp.rawSha256 },
        ip,
      });
      console.info(`[inbound/mime] merchant=${merchantId} outcome=ignored reason=${parsedFamApp.reason}`);
      return NextResponse.json({ ok: true, outcome: "ignored" }, { headers: NO_STORE_HEADERS });
    }

    if (parsedFamApp.outcome === "rejected") {
      await recordMerchantInboundOutcome(merchantId, "rejected");
      await writeAudit({
        actor: "inbound:famapp",
        action: "payment.inbound_rejected",
        merchantId,
        details: { reason: parsedFamApp.reason, rawSha256: parsedFamApp.rawSha256 },
        ip,
      });
      console.warn(`[inbound/mime] merchant=${merchantId} outcome=rejected reason=${parsedFamApp.reason}`);
      return NextResponse.json({ ok: true, outcome: "rejected" }, { headers: NO_STORE_HEADERS });
    }

    const insertResult = await insertInboundPayment(merchantId, parsedFamApp.payment);
    const utrLast4 = parsedFamApp.payment.utr.slice(-4);

    if (insertResult.outcome === "duplicate") {
      await recordMerchantInboundOutcome(merchantId, "duplicates");
      await writeAudit({
        actor: "inbound:famapp",
        action: "payment.inbound_duplicate",
        merchantId,
        details: {
          utrLast4,
          rawSha256: parsedFamApp.payment.rawSha256,
        },
        ip,
      });
      console.info(`[inbound/mime] merchant=${merchantId} outcome=duplicate utrLast4=${utrLast4}`);
      return NextResponse.json({ ok: true, outcome: "duplicate" }, { headers: NO_STORE_HEADERS });
    }

    await recordMerchantInboundOutcome(merchantId, "accepted");
    await writeAudit({
      actor: "inbound:famapp",
      action: "payment.ingested",
      merchantId,
      details: {
        paymentId: insertResult.paymentId,
        merchantId,
        utrLast4,
        amountPaise: parsedFamApp.payment.amountPaise,
        timeMismatch: parsedFamApp.payment.timeMismatch,
      },
      ip,
    });

    console.info(
      `[inbound/mime] merchant=${merchantId} outcome=accepted paymentId=${insertResult.paymentId} utrLast4=${utrLast4}`,
    );

    // Stage 4: settle the order that is already waiting for this UTR, if any,
    // and clear any pending Gmail forwarding verification links (both best-effort
    // so an auxiliary failure never turns an accepted payment into a 5xx retry).
    const post = await runAcceptedPaymentPostProcess({
      merchantId,
      utr: parsedFamApp.payment.utr,
      reconcile: reconcileInboundPayment,
      clearVerifications: clearMerchantForwardingVerifications,
      onError: (stage, message) => {
        console.error(`[inbound/mime] merchant=${merchantId} ${stage} failed: ${message}`);
      },
    });
    console.info(
      `[inbound/mime] merchant=${merchantId} reconcile=${post.matchOutcome} verificationCleanup=${post.verificationCleanup}`,
    );
    if (post.verificationClearedCount > 0) {
      await logEvent({
        actorId: "inbound:famapp",
        actorRole: "system",
        merchantId,
        action: "forwarding.verification_cleared",
        targetType: "forwarding_verification",
        outcome: "success",
        ip,
        meta: { source: "inbound_payment", cleared: true },
      });
    }

    return NextResponse.json(
      { ok: true, outcome: "accepted", paymentId: insertResult.paymentId },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    const safeMsg = error instanceof Error ? error.message : "unknown";
    console.error(`[inbound/mime] transient failure: ${safeMsg}`);
    return NextResponse.json(
      { error: "Temporary ingestion error." },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }
}
