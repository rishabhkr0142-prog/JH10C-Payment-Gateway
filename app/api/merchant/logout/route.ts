import { NextResponse } from "next/server";
import { requireSameOrigin } from "@/lib/auth/gateway-guard";
import { MERCHANT_COOKIE_NAME } from "@/lib/auth/merchant-session";
import { STEP_UP_COOKIE_NAME } from "@/lib/auth/step-up";

/** POST /api/merchant/logout — clears the merchant session and step-up cookies. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const origin = requireSameOrigin(request);
  if (!origin.ok) return origin.response!;

  const response = NextResponse.json({ ok: true });
  response.cookies.set({
    name: MERCHANT_COOKIE_NAME,
    value: "",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  response.cookies.set({
    name: STEP_UP_COOKIE_NAME,
    value: "",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}
