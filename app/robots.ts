import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

/**
 * robots.txt (metadata route).
 *
 * Kept declarative — Next serialises this, so there is no chance of a malformed
 * `User-agent` line. Private surfaces are disallowed here and also carry a
 * `noindex` meta tag on the page itself.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/admin",
          "/admin/",
          "/dashboard",
          "/pay/",
          "/api/",
          "/login",
          "/merchant-login",
          "/signup",
        ],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
