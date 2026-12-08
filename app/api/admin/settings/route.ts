import { NextResponse } from "next/server";
import { guardAdminMutation } from "@/lib/auth/api-guard";
import { log, publicError } from "@/lib/logging";
import { writeSiteSettings } from "@/lib/models/siteSettings";
import { revalidatePublicSite } from "@/lib/revalidate";
import { validateSettingsPatch } from "@/lib/validation";

/**
 * PATCH /api/admin/settings
 *
 * Accepts a partial settings patch, validates + clamps every field, writes the
 * singleton document, then revalidates `/` so the change is visible on the next
 * request instead of after the 60s ISR window.
 *
 * `testimonials` is intentionally not writable here — reviews are edited
 * directly in Atlas for now. Add it to `validateSettingsPatch` to enable.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  const guard = await guardAdminMutation(request);
  if (!guard.ok) return guard.response!;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = validateSettingsPatch(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  try {
    const saved = await writeSiteSettings(parsed.value);

    revalidatePublicSite();
    log.info("admin/settings", `Settings saved by ${guard.username} (${guard.discordId})`);

    // Never echo upiId back — the admin form already knows it.
    const { upiId: _hidden, ...safe } = saved;
    return NextResponse.json({ ok: true, settings: safe });
  } catch (error) {
    log.error("admin/settings", "Failed to save settings", error);
    return NextResponse.json({ error: publicError(error) }, { status: 500 });
  }
}
