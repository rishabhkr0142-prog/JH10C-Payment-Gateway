import { NextResponse } from "next/server";
import { getAuthSession } from "@/lib/auth/guard";
import { getRole, isAdminOrSuperRole } from "@/lib/auth/roles";
import { discordAvatarUrl } from "@/lib/auth/token";

/**
 * GET /api/auth/session
 *
 * Returns non-sensitive viewer identity (`discordId`, `username`, `avatarUrl`,
 * `role`, `systemRole`) or `{ user: null }`. Never exposes secrets or Discord tokens.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getAuthSession();

  if (!session) {
    return NextResponse.json(
      { user: null },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  const systemRole = await getRole(session);

  return NextResponse.json(
    {
      user: {
        discordId: session.discordId,
        username: session.username,
        avatar: session.avatar,
        avatarUrl: discordAvatarUrl(session.discordId, session.avatar),
        role: isAdminOrSuperRole(systemRole) ? "admin" : "user",
        systemRole,
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
