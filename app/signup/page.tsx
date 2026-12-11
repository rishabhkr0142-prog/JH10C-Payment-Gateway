import { permanentRedirect } from "next/navigation";

/**
 * /signup permanently redirects to /login so legacy links keep working without
 * exposing a duplicate registration surface.
 */
export const dynamic = "force-dynamic";

export default function SignupRedirectPage() {
  permanentRedirect("/login");
}
