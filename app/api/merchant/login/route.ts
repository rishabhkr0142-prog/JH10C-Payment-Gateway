/**
 * POST /api/merchant/login — permanently removed.
 * Merchants authenticate solely via Discord or Google on `/login`.
 * Does not read or verify passwords.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(): Promise<Response> {
  return Response.json(
    { error: "Email sign-in has been removed. Use Discord or Google." },
    { status: 410, headers: { "Cache-Control": "no-store" } },
  );
}
