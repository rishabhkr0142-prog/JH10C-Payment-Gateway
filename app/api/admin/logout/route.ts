import { NextResponse } from "next/server";
import { SESSION_COOKIE_NAME } from "@/lib/auth/token";
import { requireSameOrigin } from "@/lib/auth/api-guard";

/** POST /api/admin/logout — clears the session cookie (alias of /api/auth/logout). */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const origin = requireSameOrigin(request);
  if (!origin.ok) return origin.response!;

  const response = NextResponse.json({ ok: true });
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}
