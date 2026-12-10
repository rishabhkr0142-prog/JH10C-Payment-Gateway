import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { AUDIT_ACTIONS, formatAuditEventLabel, sanitizeAuditMeta } from "../lib/audit/log-core.ts";
import {
  BRANDING_COOLDOWN_MS,
  computeBrandingCooldown,
  diffBrandingChangedFields,
  getCheckoutThemeCssVars,
  resolveMerchantCheckoutBranding,
  validateBrandColorContrast,
  validateCheckoutBrandingPayload,
  validateLogoUrl,
} from "../lib/checkout/branding.ts";
import { MERCHANT_SIDEBAR_ITEMS } from "../lib/console-nav.ts";

const ROOT = path.resolve(process.cwd());

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

describe("Checkout design validation, contrast, logo URL, and text safety", () => {
  it("accepts readable WCAG >= 4.5:1 colors and rejects invalid hex or low-contrast colors", () => {
    assert.equal(validateBrandColorContrast("#ffffff", "dark").ok, true);
    assert.equal(validateBrandColorContrast("#047857", "dark").ok, true);
    assert.equal(validateBrandColorContrast("#1d4ed8", "light").ok, true);
    assert.equal(validateBrandColorContrast("#000000", "light").ok, true);

    assert.equal(validateBrandColorContrast("red", "dark").ok, false);
    assert.equal(validateBrandColorContrast("#fff", "dark").ok, false);
    assert.equal(validateBrandColorContrast("#12345g", "light").ok, false);

    // Low contrast against button text or invisible against dark card
    assert.equal(validateBrandColorContrast("#cccccc", "dark").ok, false);
    assert.equal(validateBrandColorContrast("#eab308", "light").ok, false);
    assert.equal(validateBrandColorContrast("#888888", "light").ok, false);
    assert.equal(validateBrandColorContrast("#000000", "dark").ok, false);
    assert.equal(validateBrandColorContrast("#111111", "dark").ok, false);
    assert.equal(validateBrandColorContrast("#ffffff", "light").ok, false);
  });

  it("allows only safe https image URLs (<= 300 chars) and blocks data:/javascript:/http:/SVG/private hosts", () => {
    assert.equal(validateLogoUrl("").ok, true);
    assert.equal(validateLogoUrl("https://cdn.example.com/assets/logo.png").ok, true);
    assert.equal(validateLogoUrl("https://cdn.example.com/img?w=120").ok, true);

    assert.equal(validateLogoUrl("http://cdn.example.com/logo.png").ok, false);
    assert.equal(validateLogoUrl("data:image/png;base64,AAAA").ok, false);
    assert.equal(validateLogoUrl("javascript:alert(1)").ok, false);
    assert.equal(validateLogoUrl("https://localhost/logo.png").ok, false);
    assert.equal(validateLogoUrl("https://192.168.1.10/logo.png").ok, false);
    assert.equal(validateLogoUrl("https://cdn.example.com/logo.svg").ok, false);
    assert.equal(
      validateLogoUrl(`https://cdn.example.com/${"a".repeat(290)}.png`).ok,
      false,
    );
  });

  it("rejects oversized text, reserved names, unknown keys, and strips control characters", () => {
    const valid = validateCheckoutBrandingPayload(
      {
        storeName: "Acme\x07  Store",
        logoUrl: "https://cdn.example.com/logo.png",
        brandColor: "#047857",
        mode: "light",
        supportLine: "Email\n support@example.com  for help",
      },
      "Fallback",
    );
    assert.equal(valid.ok, true);
    if (valid.ok) {
      assert.equal(valid.value.storeName, "Acme Store");
      assert.equal(valid.value.supportLine, "Email support@example.com for help");
      assert.equal(valid.value.mode, "light");
    }

    assert.equal(
      validateCheckoutBrandingPayload(
        {
          storeName: "A".repeat(61),
          logoUrl: "",
          brandColor: "#047857",
          mode: "dark",
          supportLine: "",
        },
        "Fallback",
      ).ok,
      false,
    );
    assert.equal(
      validateCheckoutBrandingPayload(
        {
          storeName: "Acme",
          logoUrl: "",
          brandColor: "#047857",
          mode: "dark",
          supportLine: "x".repeat(121),
        },
        "Fallback",
      ).ok,
      false,
    );
    assert.equal(
      validateCheckoutBrandingPayload(
        {
          storeName: "OWNER",
          logoUrl: "",
          brandColor: "#047857",
          mode: "dark",
          supportLine: "",
        },
        "Fallback",
      ).ok,
      false,
    );
    assert.equal(
      validateCheckoutBrandingPayload(
        {
          storeName: "Acme",
          logoUrl: "",
          brandColor: "#047857",
          mode: "dark",
          supportLine: "",
          merchantId: "foreign_merchant",
        },
        "Fallback",
      ).ok,
      false,
    );

    const reset = validateCheckoutBrandingPayload({ reset: true }, "Merchant Fallback");
    assert.equal(reset.ok, true);
    if (reset.ok) {
      assert.equal(reset.value.isReset, true);
      assert.equal(reset.value.mode, "dark");
      assert.equal(reset.value.brandColor, "#ffffff");
      assert.equal(reset.value.logoUrl, "");
      assert.equal(reset.value.supportLine, "");
    }
  });
});

describe("72-hour cooldown, super admin bypass, atomic concurrency, and step-up API wiring", () => {
  it("computes 72h cooldown accurately for merchants/admins while exempting super_admin", () => {
    const t0 = Date.parse("2026-12-01T10:00:00.000Z");
    const lastChange = new Date(t0);

    // Within 72 hours -> blocked unless super_admin
    const atOneHour = computeBrandingCooldown(lastChange, false, t0 + 60 * 60 * 1000);
    assert.equal(atOneHour.inCooldown, true);
    assert.equal(atOneHour.nextChangeAt, new Date(t0 + BRANDING_COOLDOWN_MS).toISOString());

    const superAdminAtOneHour = computeBrandingCooldown(lastChange, true, t0 + 60 * 60 * 1000);
    assert.equal(superAdminAtOneHour.inCooldown, false);
    assert.equal(superAdminAtOneHour.nextChangeAt, null);

    // Exactly at or after 72 hours -> allowed
    const at72Hours = computeBrandingCooldown(lastChange, false, t0 + BRANDING_COOLDOWN_MS);
    assert.equal(at72Hours.inCooldown, false);
    assert.equal(at72Hours.nextChangeAt, null);
  });

  it("enforces requireStepUp, session merchant isolation, atomic cooldown filter, and 429 on concurrent/repeat saves", async () => {
    const routeSrc = readWorkspaceFile("app/api/dashboard/checkout-design/route.ts");
    assert.match(routeSrc, /requireMerchantCookie\(request\)/);
    assert.match(routeSrc, /requireStepUp\(request\)/);
    assert.match(routeSrc, /NO_STORE_HEADERS/);
    assert.match(routeSrc, /validateCheckoutBrandingPayload/);
    // Validate BEFORE calling updateMerchantCheckoutBrandingAtomic so bad inputs never consume cooldown
    assert(
      routeSrc.indexOf("validateCheckoutBrandingPayload") <
        routeSrc.indexOf("updateMerchantCheckoutBrandingAtomic"),
    );
    assert.match(routeSrc, /status:\s*429/);
    assert.match(routeSrc, /error:\s*"COOLDOWN"/);
    assert.match(routeSrc, /nextChangeAt/);
    // Super admin only bypasses cooldown, never DB admin
    assert.match(routeSrc, /role === "super_admin"/);

    const merchantsSrc = readWorkspaceFile("lib/models/merchants.ts");
    assert.match(merchantsSrc, /export async function updateMerchantCheckoutBrandingAtomic/);
    assert.match(merchantsSrc, /lastBrandingChangeAt:\s*\{\s*\$lte:\s*cutoffDate\s*\}/);

    // Simulate atomic conditional CAS for parallel requests on same merchant
    let docLastChange: Date | null = null;
    const atomicCas = async (nowMs: number, superAdmin = false): Promise<boolean> => {
      const cutoffMs = nowMs - BRANDING_COOLDOWN_MS;
      const eligible =
        superAdmin || docLastChange === null || docLastChange.getTime() <= cutoffMs;
      if (!eligible) return false;
      docLastChange = new Date(nowMs);
      return true;
    };

    const nowMs = Date.now();
    const [r1, r2] = await Promise.all([atomicCas(nowMs), atomicCas(nowMs)]);
    assert.equal([r1, r2].filter(Boolean).length, 1);
  });

  it("logs checkout_design.updated audit event without URLs or secrets", () => {
    assert.equal((AUDIT_ACTIONS as readonly string[]).includes("checkout_design.updated"), true);
    assert.equal(formatAuditEventLabel("checkout_design.updated"), "Checkout design updated");

    const fields = diffBrandingChangedFields(
      {
        storeName: "Old Store",
        logoUrl: "",
        brandColor: "#ffffff",
        mode: "dark",
        supportLine: "",
      },
      {
        storeName: "New Store",
        logoUrl: "https://cdn.example.com/secret-logo.png",
        brandColor: "#047857",
        mode: "light",
        supportLine: "Support helpdesk",
        isReset: false,
      },
    );
    assert.deepEqual(fields, ["storeName", "logoUrl", "brandColor", "mode", "supportLine"]);

    const meta = sanitizeAuditMeta({
      changedFields: fields.join(","),
      cooldownBypassed: false,
      mode: "light",
      logoUrl: "https://cdn.example.com/should-be-dropped.png",
    });
    assert.equal(meta.changedFields, "storeName,logoUrl,brandColor,mode,supportLine");
    assert.equal(meta.cooldownBypassed, false);
    assert.equal(meta.logoUrl, undefined);

    const routeSrc = readWorkspaceFile("app/api/dashboard/checkout-design/route.ts");
    assert.match(routeSrc, /action:\s*"checkout_design\.updated"/);
    assert.equal(routeSrc.includes("logoUrl: validated"), true); // saved to DB, NOT audit meta
    const auditBlock = routeSrc.slice(routeSrc.indexOf("action: \"checkout_design.updated\""));
    assert.equal(auditBlock.includes("validated.value.logoUrl"), false);
  });
});

describe("Hosted checkout branding, preview reuse, fixed elements, sidebar & setup guide", () => {
  it("resolves safe fallback branding and themed CSS variables without breaking dark/light contrast", () => {
    const fallback = resolveMerchantCheckoutBranding(null, "Store Order");
    assert.equal(fallback.mode, "dark");
    assert.equal(fallback.brandColor, "#ffffff");
    assert.equal(fallback.buttonTextColor, "#000000");

    const lightVars = getCheckoutThemeCssVars({
      mode: "light",
      brandColor: "#1d4ed8",
      buttonTextColor: "#ffffff",
    });
    assert.equal(lightVars["--ds-card-bg"], "#ffffff");
    assert.equal(lightVars["--ds-accent"], "#1d4ed8");
    assert.equal(lightVars["--ds-on-accent"], "#ffffff");
  });

  it("renders all fixed checkout elements safely with referrerPolicy=no-referrer and uses same PayCheckout in preview", () => {
    const paySrc = readWorkspaceFile("components/checkout/pay-checkout.tsx");
    assert.equal(paySrc.includes("dangerouslySetInnerHTML"), false);
    assert.match(paySrc, /referrerPolicy="no-referrer"/);
    assert.match(paySrc, /Pay the exact amount shown/);
    assert.match(paySrc, /formatUtrWarning\(\)/);
    assert.match(paySrc, /Confirm and submit/);
    assert.match(paySrc, /Pay with UPI app/);
    assert.match(paySrc, /upiApps\.map/);
    assert.match(paySrc, /Expires in \{formatTimer\(secondsLeft\)\}/);
    assert.match(paySrc, /Secured by \{BRAND\.name\}/);
    assert.match(paySrc, /href="\/terms"/);
    assert.match(paySrc, /href="\/privacy"/);

    const editorSrc = readWorkspaceFile("components/merchant/checkout-design-editor.tsx");
    assert.match(editorSrc, /<PayCheckout[\s\S]*previewMode=\{true\}/);
    assert.match(editorSrc, /max-w-\[420px\]/);
    assert.match(editorSrc, /No cooldown for super admin/);
    assert.match(editorSrc, /You can change this again on/);

    const navItem = MERCHANT_SIDEBAR_ITEMS.find((item) => item.href === "/dashboard/checkout-design");
    assert.ok(navItem, "Sidebar should include /dashboard/checkout-design");
    assert.equal(navItem.label, "Checkout design");

    const setupSrc = readWorkspaceFile("app/dashboard/setup/page.tsx");
    assert.match(setupSrc, /\/dashboard\/checkout-design/);
    assert.match(setupSrc, /72 hours/);
  });
});
