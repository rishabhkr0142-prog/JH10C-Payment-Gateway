import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { BRAND, normalizeLegacyBrandText } from "../lib/brand.ts";
import {
  buildAiIntegrationPrompt,
  buildVpsDeployPrompt,
} from "../lib/setup/guide-content.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

function walkFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (/\.(ts|tsx|md)$/i.test(entry)) {
      results.push(full);
    }
  }
  return results;
}

describe("JH10CPAY.ONLINE brand rebrand", () => {
  it("defines central brand constants and logo assets in public/", () => {
    assert.equal(BRAND.name, "JH10CPAY.ONLINE");
    assert.equal(BRAND.domain, "jh10cpay.online");
    assert.equal(BRAND.productionUrl, "https://jh10cpay.online");
    assert.equal(BRAND.logoPath, "/logo.png");
    assert.equal(BRAND.iconPath, "/icon.png");
    assert.equal(BRAND.logoAlt, "JH10CPAY.ONLINE logo");

    assert.equal(existsSync(path.join(REPO_ROOT, "public", "logo.png")), true);
    assert.equal(existsSync(path.join(REPO_ROOT, "public", "icon.png")), true);
  });

  it("removes user-facing 'UPI PAYGATE' / 'Paygate' prose across pages, components, and README", () => {
    const files = [
      ...walkFiles(path.join(REPO_ROOT, "app")),
      ...walkFiles(path.join(REPO_ROOT, "components")),
      path.join(REPO_ROOT, "lib", "defaults.ts"),
      path.join(REPO_ROOT, "lib", "setup", "guide-content.ts"),
      path.join(REPO_ROOT, "README.md"),
    ];

    for (const file of files) {
      const content = readFileSync(file, "utf8");
      const filteredLines = content
        .split(/\r?\n/)
        .filter((line) => !line.includes("UPI_PAYGATE_"));
      const text = filteredLines.join("\n");
      assert.equal(
        /\bUPI\s*PAYGATE\b/i.test(text) || /\bPaygate\b/i.test(text),
        false,
        `Unexpected legacy brand string in ${path.relative(REPO_ROOT, file)}`,
      );
      assert.equal(
        /vercel\.app/i.test(text),
        false,
        `Unexpected vercel.app URL in ${path.relative(REPO_ROOT, file)}`,
      );
    }
  });

  it("wires central brand config into Logo, header, checkout, and root layout metadata", () => {
    const logoSrc = readFileSync(path.join(REPO_ROOT, "components/ui/logo.tsx"), "utf8");
    assert.match(logoSrc, /from "@\/lib\/brand"/);
    assert.match(logoSrc, /from "next\/image"/);
    assert.match(logoSrc, /BRAND\.logoPath/);
    assert.match(logoSrc, /BRAND\.logoAlt/);

    const headerSrc = readFileSync(path.join(REPO_ROOT, "components/layout/site-header.tsx"), "utf8");
    assert.match(headerSrc, /<Logo\b/);

    const checkoutSrc = readFileSync(
      path.join(REPO_ROOT, "components/checkout/pay-checkout.tsx"),
      "utf8",
    );
    assert.match(checkoutSrc, /<Logo\b/);

    const rootLayoutSrc = readFileSync(path.join(REPO_ROOT, "app/layout.tsx"), "utf8");
    assert.match(rootLayoutSrc, /from "@\/lib\/brand"/);
    assert.match(rootLayoutSrc, /template:\s*`%s · \$\{siteName\}`/);
    assert.match(rootLayoutSrc, /BRAND\.iconPath/);
    assert.match(rootLayoutSrc, /BRAND\.logoPath/);
  });

  it("rebrands generated AI prompts while keeping endpoints, Rs 300 = 30000, and UPI_PAYGATE_* env names", () => {
    const integration = buildAiIntegrationPrompt(BRAND.productionUrl);
    const vps = buildVpsDeployPrompt();

    assert.equal(integration.includes("JH10CPAY.ONLINE"), true);
    assert.equal(vps.includes("JH10CPAY.ONLINE"), true);

    assert.equal(/\bUPI\s*PAYGATE\b/i.test(integration), false);
    assert.equal(/\bUPI\s*PAYGATE\b/i.test(vps), false);

    assert.equal(integration.includes("POST https://jh10cpay.online/api/orders"), true);
    assert.equal(integration.includes("GET https://jh10cpay.online/api/orders/{orderId}"), true);
    assert.equal(integration.includes("Rs 300 = 30000"), true);
    assert.equal(integration.includes("UPI_PAYGATE_BASE_URL"), true);
    assert.equal(integration.includes("UPI_PAYGATE_API_KEY"), true);
    assert.equal(integration.includes("UPI_PAYGATE_WEBHOOK_SECRET"), true);
  });

  it("normalizes legacy brand prose without touching env vars", () => {
    assert.equal(normalizeLegacyBrandText("What is UPI PAYGATE?"), "What is JH10CPAY.ONLINE?");
    assert.equal(normalizeLegacyBrandText("UPI_PAYGATE_API_KEY"), "UPI_PAYGATE_API_KEY");
  });
});
