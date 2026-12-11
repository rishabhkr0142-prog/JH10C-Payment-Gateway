import "server-only";

import { NextResponse } from "next/server";
import {
  digestsMatch,
  hashApiKey,
  looksLikeApiKey,
} from "@/lib/auth/gateway-crypto";
import {
  MERCHANT_COOKIE_NAME,
  verifyMerchantToken,
} from "@/lib/auth/merchant-session";
import {
  STEP_UP_COOKIE_NAME,
  evaluateStepUpRequirement,
} from "@/lib/auth/step-up";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth/token";
import {
  findMerchantByApiKeyHash,
  findMerchantByDiscordId,
  findMerchantById,
  isSessionVersionValid,
  isTotpEnabled,
  merchantIdString,
  resolveMerchantStatus,
  syncMerchantPendingUpi,
  type MerchantDocumentWithId,
} from "@/lib/models/merchants";
import { clientIp } from "@/lib/rate-limit";
import { writeAudit } from "@/lib/models/audit";

/**
 * Two different merchant authentication paths, kept in one file so it is
 * obvious that they must never be confused:
 *
 *   requireApiKey()        → server-to-server, `Authorization: Bearer upg_...`
 *   requireMerchantCookie() → browser dashboard, signed cookie
 *
 * The cookie path re-checks the Origin header on mutations (CSRF), reusing the
 * same approach as `lib/auth/api-guard.ts` for the admin panel.
 */

export interface ApiKeyResult {
  ok: boolean;
  response?: NextResponse;
  merchant?: MerchantDocumentWithId;
}

export async function requireApiKey(request: Request): Promise<ApiKeyResult> {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const presented = match?.[1]?.trim() ?? "";

  if (!presented) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Missing API key." }, { status: 401 }),
    };
  }

  // Reject obviously malformed keys before touching the database.
  if (!looksLikeApiKey(presented)) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Invalid API key." }, { status: 401 }),
    };
  }

  const presentedHash = hashApiKey(presented);

  try {
    const merchant = await findMerchantByApiKeyHash(presentedHash);

    // Constant-time comparison even though the lookup was by hash: this guards
    // against a future refactor that fetches by prefix instead.
    if (!merchant || !merchant.apiKeyHash || !digestsMatch(merchant.apiKeyHash, presentedHash)) {
      return {
        ok: false,
        response: NextResponse.json({ error: "Invalid API key." }, { status: 401 }),
      };
    }

    const status = resolveMerchantStatus(merchant);
    if (status !== "approved") {
      await auditAuthFailure(
        request,
        `merchant.api_key.blocked_${status}`,
        merchantIdString(merchant),
      );
      return {
        ok: false,
        response: NextResponse.json(
          {
            error:
              status === "banned"
                ? "Merchant account is banned."
                : status === "suspended"
                  ? "Merchant account is suspended."
                  : "Merchant account is not approved.",
          },
          { status: 403 },
        ),
      };
    }

    const synced = await syncMerchantPendingUpi(merchant);
    return { ok: true, merchant: synced };
  } catch (error) {
    console.error("[api-key] Lookup failed:", error);
    return {
      ok: false,
      response: NextResponse.json({ error: "Authentication unavailable." }, { status: 503 }),
    };
  }
}

export interface CookieResult {
  ok: boolean;
  response?: NextResponse;
  merchantId?: string;
  merchant?: MerchantDocumentWithId;
}

function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get("cookie");
  if (!header) return undefined;

  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}

/**
 * Resolves the signed-in merchant from EITHER the `upg_merchant` cookie OR
 * the linked Discord `jh10c_session` cookie.
 */
export async function requireMerchantCookie(request: Request): Promise<CookieResult> {
  const [merchantSession, discordSession] = await Promise.all([
    verifyMerchantToken(readCookie(request, MERCHANT_COOKIE_NAME)),
    verifySessionToken(readCookie(request, SESSION_COOKIE_NAME)),
  ]);

  if (!merchantSession && !discordSession) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Not signed in." }, { status: 401 }),
    };
  }

  let merchant: MerchantDocumentWithId | null = null;
  if (merchantSession) {
    const candidate = await findMerchantById(merchantSession.merchantId);
    if (candidate) {
      if (resolveMerchantStatus(candidate) === "banned") {
        return {
          ok: false,
          response: NextResponse.json(
            { error: "Merchant account is banned." },
            { status: 403 },
          ),
        };
      }
      if (isSessionVersionValid(candidate, merchantSession.sv)) {
        merchant = candidate;
      }
    }
  }
  if (!merchant && discordSession) {
    const byDiscord = await findMerchantByDiscordId(discordSession.discordId);
    if (byDiscord) {
      const discordStatus = resolveMerchantStatus(byDiscord);
      if (discordStatus === "banned") {
        return {
          ok: false,
          response: NextResponse.json(
            { error: "Merchant account is banned." },
            { status: 403 },
          ),
        };
      }
      if (discordStatus !== "deleted") {
        merchant = byDiscord;
      }
    }
  }

  if (!merchant) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Merchant account unavailable." }, { status: 401 }),
    };
  }

  merchant = await syncMerchantPendingUpi(merchant);
  return { ok: true, merchantId: merchantIdString(merchant), merchant };
}

/** Same-origin check — identical contract to the admin guard. */
export function requireSameOrigin(request: Request): { ok: boolean; response?: NextResponse } {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");

  if (!origin || !host) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Missing origin header." }, { status: 403 }),
    };
  }

  try {
    if (new URL(origin).host !== host) {
      return {
        ok: false,
        response: NextResponse.json({ error: "Cross-origin request blocked." }, { status: 403 }),
      };
    }
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: "Invalid origin header." }, { status: 403 }),
    };
  }

  return { ok: true };
}

/** Origin first, then approved merchant check. Blocks pending/rejected/suspended accounts. */
export async function guardMerchantMutation(request: Request): Promise<CookieResult> {
  const origin = requireSameOrigin(request);
  if (!origin.ok) return origin;

  const cookie = await requireMerchantCookie(request);
  if (!cookie.ok || !cookie.merchant) return cookie;

  const status = resolveMerchantStatus(cookie.merchant);
  if (status !== "approved") {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error:
            status === "banned"
              ? "Merchant account is banned."
              : status === "suspended"
                ? "Your merchant account is suspended."
                : "Your merchant account is not approved yet.",
        },
        { status: 403 },
      ),
    };
  }

  return cookie;
}

export interface StepUpResult extends CookieResult {
  stepUpUntil?: number;
}

/**
 * Enforces an approved merchant session PLUS active 2FA step-up (10-minute window).
 * - If TOTP is not enabled on the merchant: 403 `{ error: "2FA_REQUIRED_SETUP" }`
 * - If TOTP is enabled but step-up cookie is missing/expired/mismatched: 403 `{ error: "STEP_UP_REQUIRED" }`
 */
export async function requireStepUp(request: Request): Promise<StepUpResult> {
  const guard = await guardMerchantMutation(request);
  if (!guard.ok || !guard.merchant || !guard.merchantId) {
    return guard;
  }

  const check = await evaluateStepUpRequirement({
    merchantId: guard.merchantId,
    sessionVersion: guard.merchant.sessionVersion ?? 1,
    totpEnabled: isTotpEnabled(guard.merchant),
    stepUpToken: readCookie(request, STEP_UP_COOKIE_NAME),
  });

  if (!check.ok) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: check.error },
        { status: check.status, headers: { "Cache-Control": "no-store" } },
      ),
    };
  }

  return { ...guard, stepUpUntil: check.stepUpUntil };
}

/** Records a rejected API call without leaking the key into the log. */
export async function auditAuthFailure(
  request: Request,
  action: string,
  merchantId: string | null = null,
): Promise<void> {
  await writeAudit({
    actor: "anonymous",
    action,
    merchantId,
    details: { path: new URL(request.url).pathname, method: request.method },
    ip: clientIp(request),
  });
}
