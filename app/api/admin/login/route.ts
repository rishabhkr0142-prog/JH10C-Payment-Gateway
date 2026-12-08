import { NextResponse } from "next/server";
import { requireSameOrigin } from "@/lib/auth/api-guard";

/**
 * POST /api/admin/login
 *
 * Password login has been permanently removed. Admins authenticate via
 * Discord OAuth2 (`GET /api/auth/discord`) and are authorized by Discord ID
 * (`OWNER_DISCORD_IDS`).
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const origin = requireSameOrigin(request);
  if (!origin.ok) return origin.response!;

  return NextResponse.json(
    { error: "Password login has been removed. Continue with Discord at /login." },
    { status: 410 },
  );
}
