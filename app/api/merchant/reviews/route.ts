import { NextResponse } from "next/server";
import { getAuthSession } from "@/lib/auth/guard";
import { requireMerchantCookie, requireSameOrigin } from "@/lib/auth/gateway-guard";
import { log, publicError } from "@/lib/logging";
import { findMerchantById } from "@/lib/models/merchants";
import {
  countPaidOrdersForMerchant,
  findReviewByMerchantId,
  insertReview,
  resolveMerchantAuthorName,
} from "@/lib/models/reviews";
import { clientIp, rateLimitAll } from "@/lib/rate-limit";
import { RATE_LIMITS, reviewKeyIp, reviewKeyMerchant } from "@/lib/rate-limit-policy";
import { validateReviewInput } from "@/lib/validation";

/**
 * GET /api/merchant/reviews
 *   Returns eligibility (paid order count) and existing review if already submitted.
 *
 * POST /api/merchant/reviews
 *   Allows a logged-in merchant with >= 1 real `paid` order to submit one review.
 *   New reviews always start as `pending` until approved by an admin.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const cookie = await requireMerchantCookie(request);
  if (!cookie.ok || !cookie.merchant || !cookie.merchantId) return cookie.response!;

  if ((cookie.merchant.status ?? "pending") !== "approved") {
    return NextResponse.json({ error: "Merchant account is not approved." }, { status: 403 });
  }

  try {
    const [paidCount, review] = await Promise.all([
      countPaidOrdersForMerchant(cookie.merchantId),
      findReviewByMerchantId(cookie.merchantId),
    ]);

    return NextResponse.json(
      { paidCount, eligible: paidCount >= 1 && !review, review },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    log.error("merchant/reviews", "Failed to read merchant review status", error);
    return NextResponse.json({ error: publicError(error) }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const origin = requireSameOrigin(request);
  if (!origin.ok) return origin.response!;

  const cookie = await requireMerchantCookie(request);
  if (!cookie.ok || !cookie.merchant || !cookie.merchantId) return cookie.response!;

  if ((cookie.merchant.status ?? "pending") !== "approved") {
    return NextResponse.json(
      { error: "Only approved merchants can submit a review." },
      { status: 403 },
    );
  }

  const ip = clientIp(request);
  const rl = await rateLimitAll([
    {
      key: reviewKeyIp(ip),
      limit: RATE_LIMITS.reviewSubmit.perIp.limit,
      windowSeconds: RATE_LIMITS.reviewSubmit.perIp.windowSeconds,
    },
    {
      key: reviewKeyMerchant(cookie.merchantId),
      limit: RATE_LIMITS.reviewSubmit.perMerchant.limit,
      windowSeconds: RATE_LIMITS.reviewSubmit.perMerchant.windowSeconds,
    },
  ]);

  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many review attempts. Please try again later." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = validateReviewInput(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  try {
    const merchant = await findMerchantById(cookie.merchantId);
    if (!merchant) {
      return NextResponse.json({ error: "Merchant account not found." }, { status: 404 });
    }

    const [paidCount, existing] = await Promise.all([
      countPaidOrdersForMerchant(cookie.merchantId),
      findReviewByMerchantId(cookie.merchantId),
    ]);

    if (paidCount < 1) {
      return NextResponse.json(
        { error: "At least one real paid order is required before submitting a review." },
        { status: 403 },
      );
    }

    if (existing) {
      return NextResponse.json(
        { error: "Your store has already submitted a review." },
        { status: 409 },
      );
    }

    const discordSession = await getAuthSession();
    const authorName = resolveMerchantAuthorName(
      merchant.branding?.name,
      discordSession?.username,
    );

    const review = await insertReview({
      merchantId: cookie.merchantId,
      authorName,
      rating: parsed.value.rating,
      text: parsed.value.text,
    });

    log.info("merchant/reviews", `Submitted pending review ${review.id} for merchant ${cookie.merchantId}`);
    return NextResponse.json({ ok: true, review }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && "code" in error && (error as { code?: number }).code === 11000) {
      return NextResponse.json({ error: "Your store has already submitted a review." }, { status: 409 });
    }
    log.error("merchant/reviews", "Failed to save review", error);
    return NextResponse.json({ error: publicError(error) }, { status: 500 });
  }
}
