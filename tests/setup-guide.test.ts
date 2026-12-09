import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildAiIntegrationPrompt,
  buildIntegrationSnippets,
  buildVpsDeployPrompt,
  computeSetupProgress,
  resolvePublicBaseUrl,
} from "../lib/setup/guide-content.ts";

describe("Dashboard setup guide prompts & progress", () => {
  it("never embeds API keys, 32-byte base64 secrets, webhook hex secrets, or inbound m-... addresses in prompts or snippets", () => {
    const baseUrl = "https://pay.example.in";
    const aiPrompt = buildAiIntegrationPrompt(baseUrl);
    const vpsPrompt = buildVpsDeployPrompt();
    const snippets = buildIntegrationSnippets(baseUrl);

    const generatedTexts = [
      aiPrompt,
      vpsPrompt,
      snippets.nodeNext,
      snippets.php,
      snippets.python,
    ];

    for (const text of generatedTexts) {
      // No real gateway API keys
      assert.equal(/upg_(?:test|live)_[A-Za-z0-9_-]{8,}/.test(text), false);
      // No 32-byte base64 secret values (e.g. TOTP_ENC_KEY / AUTH_SECRET)
      assert.equal(/[A-Za-z0-9+/]{43}=/.test(text), false);
      // No 64-char hex webhook secrets
      assert.equal(/\b[a-f0-9]{64}\b/i.test(text), false);
      // No merchant inbound inbox addresses
      assert.equal(/m-[a-z0-9]{20}/i.test(text), false);
    }

    assert(aiPrompt.includes("PASTE_YOUR_API_KEY"));
    assert(aiPrompt.includes("PASTE_WEBHOOK_SECRET"));
    assert(aiPrompt.includes(baseUrl));
    assert(vpsPrompt.includes("YOUR_DOMAIN"));
    assert(vpsPrompt.includes("YOUR_SERVER_IP"));
    assert(vpsPrompt.includes("chmod 600 .env"));
  });

  it("references only verified existing API routes in the AI integration prompt", () => {
    const baseUrl = "https://pay.example.in";
    const prompt = buildAiIntegrationPrompt(baseUrl);

    const apiMatches = prompt.match(/\/api\/[A-Za-z0-9_/{}-]+/g) ?? [];
    const allowedApiPaths = new Set(["/api/orders", "/api/orders/{orderId}"]);

    assert(apiMatches.length > 0);
    for (const matchedPath of apiMatches) {
      assert.equal(
        allowedApiPaths.has(matchedPath),
        true,
        `Unexpected non-existent API path in prompt: ${matchedPath}`,
      );
    }
    assert(prompt.includes(`${baseUrl}/pay/{orderId}`));
  });

  it("computes setup completion ticks independently per merchant without cross-leakage", () => {
    const merchantA = computeSetupProgress({
      upiId: "storea@fam",
      hasApiKey: true,
      inboxId: "m-abcdefghijklmnop1234",
      totpEnabled: true,
      paidOrdersCount: 3,
    });

    const merchantB = computeSetupProgress({
      upiId: "",
      hasApiKey: false,
      inboxId: null,
      totpEnabled: false,
      paidOrdersCount: 0,
    });

    assert.equal(merchantA.step1Done, true);
    assert.equal(merchantA.step2Done, true);
    assert.equal(merchantA.step3Done, true);
    assert.equal(merchantA.completedChecklistCount, 5);

    assert.equal(merchantB.hasUpiId, false);
    assert.equal(merchantB.hasApiKey, false);
    assert.equal(merchantB.hasInboxAddress, false);
    assert.equal(merchantB.hasTotpEnabled, false);
    assert.equal(merchantB.hasPaidOrder, false);
    assert.equal(merchantB.step1Done, false);
    assert.equal(merchantB.step2Done, false);
    assert.equal(merchantB.step3Done, false);
    assert.equal(merchantB.completedChecklistCount, 0);
  });

  it("resolves public base URL cleanly from env or request host headers", () => {
    assert.equal(
      resolvePublicBaseUrl({ envSiteUrl: "https://gateway.example.com/" }),
      "https://gateway.example.com",
    );
    assert.equal(
      resolvePublicBaseUrl({ forwardedProto: "https", host: "demo.vercel.app" }),
      "https://demo.vercel.app",
    );
    assert.equal(resolvePublicBaseUrl({}), "http://localhost:3000");
  });
});
