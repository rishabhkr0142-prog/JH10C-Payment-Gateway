import type { NextConfig } from "next";

/**
 * Baseline security headers. Kept intentionally free of a strict CSP so that
 * Next's inline bootstrap scripts keep working without a nonce dance.
 */
const baseSecurityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const frameOptionsHeaders = [
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  compress: true,
  images: {
    formats: ["image/avif", "image/webp"],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: baseSecurityHeaders,
      },
      {
        // Apply X-Frame-Options outside /pay/*; checkout framing headers are
        // enforced dynamically per order/merchant in middleware.ts.
        source: "/((?!pay(?:/|$)).*)",
        headers: frameOptionsHeaders,
      },
    ];
  },
};

export default nextConfig;
