import "server-only";

import { revalidatePath } from "next/cache";

/**
 * On-demand ISR. The landing page revalidates every 60s on its own, but admins
 * expect instant changes. Call this after every successful write.
 *
 * Safe to call repeatedly — `revalidatePath` is idempotent within a request.
 */
export function revalidatePublicSite(): void {
  revalidatePath("/", "page");
  revalidatePath("/api/site");
  revalidatePath("/admin", "layout");
}

/** Phase 2 uses this after an order changes state. */
export function revalidateOrder(reference: string): void {
  revalidatePath("/dashboard", "page");
  revalidatePath(`/pay/${reference}`, "page");
}
