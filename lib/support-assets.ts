import "server-only";

import { existsSync } from "node:fs";
import path from "node:path";

/**
 * Checks whether an official WhatsApp icon exists at `public/brand/whatsapp.svg`.
 * We never recreate the WhatsApp trademark SVG in JSX; when absent, UI uses a
 * neutral generic chat bubble icon alongside `"WhatsApp support"`.
 */
export function hasOfficialWhatsAppSvg(): boolean {
  try {
    return existsSync(path.join(process.cwd(), "public", "brand", "whatsapp.svg"));
  } catch {
    return false;
  }
}
