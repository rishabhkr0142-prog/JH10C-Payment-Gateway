import "server-only";

import { NextResponse } from "next/server";
import {
  digestsMatch,
  hashApiKey,
  looksLikeApiKey,
} from "@/lib/auth/gateway-crypto";
import { MERCHANT_COOKIE_NAME, verifyMerchantToken } from "@/lib/auth/merchant-session";
import { findMerchantByApiKeyHash, type MerchantDocumentWithId } from "@/lib/models/merchants";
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
    if (!merchant || !digestsMatch(merchant.apiKeyHash, presentedHash)) {
      return {
        ok: false,
        response: NextResponse.json({ error: "Invalid API key." }, { status: 401 }),
      };
    }

    return { ok: true, merchant };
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

export async function requireMerchantCookie(request: Request): Promise<CookieResult> {
  const session = await verifyMerchantToken(readCookie(request, MERCHANT_COOKIE_NAME));

  if (!session) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Not signed in." }, { status: 401 }),
    };
  }

  return { ok: true, merchantId: session.merchantId };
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

/** Origin first, then the cookie session. For dashboard mutations. */
export async function guardMerchantMutation(request: Request): Promise<CookieResult> {
  const origin = requireSameOrigin(request);
  if (!origin.ok) return origin;
  return requireMerchantCookie(request);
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
