import "server-only";

import { existsSync } from "node:fs";
import path from "node:path";

/**
 * Checks whether the optional official SVG mark exists in `public/auth/google.svg`.
 * We never fabricate a Google logo in inline JSX; when absent, UI renders plain
 * generic icon or text only.
 */
export function hasOfficialGoogleSvg(): boolean {
  try {
    return existsSync(path.join(process.cwd(), "public", "auth", "google.svg"));
  } catch {
    return false;
  }
}
