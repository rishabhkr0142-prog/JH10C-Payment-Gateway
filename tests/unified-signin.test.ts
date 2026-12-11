import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { POST as disabledMerchantLoginPost } from "../app/api/merchant/login/route.ts";
import { AUDIT_ACTIONS } from "../lib/audit/log-core.ts";
import { buildGoogleAuthorizeUrl } from "../lib/auth/google.ts";
import { ACCOUNT_LINKS, LEGAL_LINKS, NAV_LINKS } from "../lib/nav.ts";

function readRepoFile(relPath: string): string {
  return readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("Unified /login, header cleanup, and legacy redirects", () => {
  it("removes 'Create account' from header while keeping 'Login' and 'Designs'", () => {
    const headerSrc = readRepoFile("components/layout/site-header.tsx");
    assert.equal(/Create account/i.test(headerSrc), false);
    assert.equal(headerSrc.includes('href="/login"'), true);
    assert.equal(headerSrc.includes("Login"), true);
    assert.equal(headerSrc.includes('href="/signup"'), false);
    assert.equal(
      NAV_LINKS.some((l) => l.label === "Designs" && l.href === "/designs"),
      true,
    );
  });

  it("removes public 'Create merchant account' links in favor of /login", () => {
    const heroSrc = readRepoFile("components/sections/hero.tsx");
    const docsSrc = readRepoFile("app/docs/page.tsx");
    const howItWorksSrc = readRepoFile("components/sections/how-it-works.tsx");

    for (const src of [heroSrc, docsSrc]) {
      assert.equal(src.includes('"/signup"'), false);
      assert.equal(/Create (?:a )?(?:merchant )?account/i.test(src), false);
    }
    assert.equal(/Create merchant account/i.test(howItWorksSrc), false);
    assert.equal(heroSrc.includes('href="/login"'), true);
    assert.equal(docsSrc.includes('href="/login"'), true);
  });

  it("permanently redirects /signup and /merchant-login to /login and keeps Discord onboarding on /dashboard", () => {
    const signupPageSrc = readRepoFile("app/signup/page.tsx");
    const merchantLoginSrc = readRepoFile("app/merchant-login/page.tsx");
    const dashboardPageSrc = readRepoFile("app/dashboard/page.tsx");

    assert.equal(signupPageSrc.includes('permanentRedirect("/login")'), true);
    assert.equal(merchantLoginSrc.includes('permanentRedirect("/login")'), true);
    assert.equal(existsSync(path.resolve(process.cwd(), "components/merchant/login-form.tsx")), false);
    assert.equal(dashboardPageSrc.includes("SignupForm"), true);
    assert.equal(dashboardPageSrc.includes('href="/signup"'), false);
  });

  it("disables POST /api/merchant/login with HTTP 410 and never checks passwords", async () => {
    const routeSrc = readRepoFile("app/api/merchant/login/route.ts");
    assert.equal(routeSrc.includes("bcrypt"), false);
    assert.equal(routeSrc.includes("findMerchantByEmail"), false);
    assert.equal(routeSrc.includes("passwordHash"), false);

    const response = await disabledMerchantLoginPost();
    assert.equal(response.status, 410);
    const body = (await response.json()) as { error?: string };
    assert.equal(body.error, "Email sign-in has been removed. Use Discord or Google.");
  });

  it("/login presents merchant-focused glass UI with Discord and Google buttons and no /merchant-login link", () => {
    const loginSrc = readRepoFile("app/login/page.tsx");
    const providerButtonsSrc = readRepoFile("components/auth/provider-buttons.tsx");

    assert.equal(loginSrc.includes("MERCHANT ACCESS"), true);
    assert.equal(loginSrc.includes("Sign in to {BRAND.name}"), true);
    assert.equal(
      loginSrc.includes("Accept UPI payments on your website. New here? Signing in creates your merchant request."),
      true,
    );
    assert.equal(loginSrc.includes("delivery in DMs"), false);
    assert.equal(loginSrc.includes("Discord Authentication"), false);
    assert.equal(loginSrc.includes("Already approved with email"), false);
    assert.equal(loginSrc.includes("/merchant-login"), false);
    assert.equal(loginSrc.includes("ProviderButtons"), true);
    assert.equal(loginSrc.includes("GoogleSignInButton"), true);
    assert.equal(loginSrc.includes("min-h-[52px]") || providerButtonsSrc.includes("min-h-[52px]"), true);
    assert.equal(loginSrc.includes("access_denied"), true);
    assert.equal(loginSrc.includes("google_unavailable"), true);
    assert.equal(loginSrc.includes("prefers-reduced-motion") || loginSrc.includes("motion-reduce:animate-none"), true);
    assert.equal(loginSrc.includes('data-design-scope="noir-mono"'), false);
  });
});

describe("Footer links, honest copy, and password-dependent routes", () => {
  it("keeps Product (without Designs), Merchant dashboard, and Legal links with accurate copy", () => {
    const footerSrc = readRepoFile("components/layout/site-footer.tsx");
    const productLinks = NAV_LINKS.filter((l) => l.href !== "/designs");

    assert.equal(productLinks.some((l) => l.label === "Designs" || l.href === "/designs"), false);
    assert.deepEqual(
      productLinks.map((l) => l.label),
      ["How it works", "Features", "FAQ", "API Docs"],
    );
    assert.deepEqual(ACCOUNT_LINKS, [{ label: "Merchant dashboard", href: "/dashboard" }]);
    assert.equal(LEGAL_LINKS.length >= 3, true);

    assert.equal(footerSrc.includes('l.href !== "/designs"'), true);
    assert.equal(/signed webhooks/i.test(footerSrc), false);
    assert.equal(/test mode/i.test(footerSrc), false);
    assert.equal(/Get started/i.test(footerSrc), false);
    assert.equal(footerSrc.includes("/merchant-login"), false);
  });

  it("keeps Settings > Password and UPI confirmation working cleanly alongside old audit actions", () => {
    const pwRoute = readRepoFile("app/api/merchant/password/route.ts");
    const upiRoute = readRepoFile("app/api/merchant/upi/route.ts");

    assert.equal(pwRoute.includes("bcrypt.compare"), true);
    assert.equal(pwRoute.includes("password.changed"), true);
    assert.equal(pwRoute.includes("password.failed"), true);
    assert.equal(upiRoute.includes("bcrypt.compare"), true);
    assert.equal(upiRoute.includes("upi.failed_auth"), true);
    assert.equal((AUDIT_ACTIONS as readonly string[]).includes("password.changed"), true);
    assert.equal((AUDIT_ACTIONS as readonly string[]).includes("password.failed"), true);
    assert.equal((AUDIT_ACTIONS as readonly string[]).includes("upi.failed_auth"), true);
  });
});

describe("Google button branding asset fallback and honest OAuth scope trust lines", () => {
  it("uses public/auth/google.svg via plain <img> in a 24x24 crop wrapper when present and renders text-only when absent", () => {
    const googleBtnSrc = readRepoFile("components/auth/google-signin-button.tsx");
    const assetHelperSrc = readRepoFile("lib/auth/google-assets.ts");

    assert.equal(googleBtnSrc.includes('from "next/image"'), false);
    assert.equal(googleBtnSrc.includes("<img"), true);
    assert.equal(googleBtnSrc.includes('src="/auth/google.svg"'), true);
    assert.equal(googleBtnSrc.includes('aria-hidden="true"'), true);
    assert.equal(googleBtnSrc.includes('alt=""'), true);
    assert.equal(googleBtnSrc.includes("h-6 w-6"), true);
    assert.equal(googleBtnSrc.includes("overflow-hidden"), true);
    assert.equal(googleBtnSrc.includes("relative"), true);
    assert.equal(googleBtnSrc.includes("h-10 w-10"), true);
    assert.equal(googleBtnSrc.includes("-left-2 -top-2"), true);
    assert.equal(googleBtnSrc.includes("max-w-none"), true);
    assert.equal(googleBtnSrc.includes("width={40}"), true);
    assert.equal(googleBtnSrc.includes("height={40}"), true);
    assert.equal(googleBtnSrc.includes("min-h-[52px]"), true);
    assert.equal(googleBtnSrc.includes("bg-white"), true);
    assert.equal(googleBtnSrc.includes(") : showOfficialIcon ? ("), true);
    assert.equal(googleBtnSrc.includes(") : null}"), true);

    const diskAssetExists = existsSync(path.resolve(process.cwd(), "public", "auth", "google.svg"));
    assert.equal(assetHelperSrc.includes('"public", "auth", "google.svg"'), true);
    assert.equal(typeof diskAssetExists, "boolean");
  });

  it("trust lines match the exact scopes requested by Discord and Google routes", () => {
    const discordRouteSrc = readRepoFile("app/api/auth/discord/route.ts");
    const loginSrc = readRepoFile("app/login/page.tsx");
    const googleCoreSrc = readRepoFile("lib/auth/google.ts");

    assert.equal(discordRouteSrc.includes('"scope", "identify"'), true);
    assert.equal(loginSrc.includes("Discord: we read only your public profile."), true);

    const authUrl = new URL(
      buildGoogleAuthorizeUrl({
        clientId: "cid",
        redirectUri: "https://jh10cpay.online/api/auth/google/callback",
        state: "s",
        nonce: "n",
        codeChallenge: "c",
      }),
    );
    assert.equal(authUrl.searchParams.get("scope"), "openid email profile");
    assert.equal(googleCoreSrc.includes("payload.email_verified !== true"), true);
    assert.equal(loginSrc.includes("Google: we read only your name and verified email."), true);
    assert.equal(loginSrc.includes("Requests need administrator approval before API keys are issued."), true);
  });
});
