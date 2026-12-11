import { permanentRedirect } from "next/navigation";

/**
 * /merchant-login — permanently redirects to the unified `/login` page.
 */
export const dynamic = "force-dynamic";

export default async function MerchantLoginRedirectPage({
  searchParams,
}: {
  searchParams: Promise<{ google?: string }>;
}) {
  const params = await searchParams;
  if (params?.google) {
    permanentRedirect(`/login?google=${encodeURIComponent(params.google)}`);
  }
  permanentRedirect("/login");
}
