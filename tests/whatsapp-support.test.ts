import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  DEFAULT_SUPPORT_MESSAGE,
  MAX_SUPPORT_MESSAGE_LENGTH,
  SUPPORT_WHATSAPP_E164,
  buildCheckoutPayerSupportMessage,
  buildDashboardSupportMessage,
  buildErrorSupportMessage,
  buildForwardingSupportMessage,
  buildOrderSupportMessage,
  buildPageSupportMessage,
  buildUnmatchedPaymentSupportMessage,
  buildWhatsAppLink,
} from "../lib/support.ts";

function readRepoFile(relPath: string): string {
  return readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

function listCodeFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...listCodeFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

describe("Central WhatsApp support config, length cap, and secret redaction", () => {
  it("builds wa.me/18259247058 URLs with encoded text capped at 300 characters", () => {
    assert.equal(SUPPORT_WHATSAPP_E164, "18259247058");

    const url = new URL(buildWhatsAppLink(DEFAULT_SUPPORT_MESSAGE));
    assert.equal(url.origin, "https://wa.me");
    assert.equal(url.pathname, "/18259247058");
    assert.equal(url.searchParams.get("text"), DEFAULT_SUPPORT_MESSAGE);

    // Strip control chars and cap oversized inputs at 300 chars
    const longUrl = new URL(buildWhatsAppLink(`Hi\n\r\t ${"A".repeat(450)}`));
    const decodedLong = longUrl.searchParams.get("text") ?? "";
    assert.ok(decodedLong.length <= MAX_SUPPORT_MESSAGE_LENGTH);
    assert.equal(/[\r\n\t]/.test(decodedLong), false);
  });

  it("never leaks UTRs, API keys, emails, or internal ObjectIds across any message builder", () => {
    const fakeKey = "upg_live_secretKeyValue1234567890";
    const fakeUtr = "299064507101";
    const fakeEmail = "secret-merchant@example.com";
    const fakeObjectId = "67a9f10b4c12ab0012345678";

    const samples = [
      buildDashboardSupportMessage(`Store ${fakeEmail} ${fakeKey}`),
      buildOrderSupportMessage({
        externalOrderId: `ord_${fakeObjectId}`,
        amountPaise: 30000,
        status: "pending",
      }),
      buildUnmatchedPaymentSupportMessage({
        amountPaise: 15050,
        paymentTime: `11 Dec ${fakeUtr}`,
      }),
      buildForwardingSupportMessage(`Shop ${fakeUtr}`),
      buildPageSupportMessage("API key", `Key ${fakeKey}`),
      buildPageSupportMessage("Setup guide", fakeEmail),
      buildPageSupportMessage("Settings", "Acme"),
      buildCheckoutPayerSupportMessage({
        externalOrderId: "",
        orderId: fakeObjectId,
        amountPaise: 49900,
      }),
      buildErrorSupportMessage(`Failed ${fakeEmail} ${fakeKey}`),
    ];

    for (const msg of samples) {
      assert.ok(msg.length <= MAX_SUPPORT_MESSAGE_LENGTH);
      assert.equal(msg.includes(fakeKey), false);
      assert.equal(msg.includes(fakeUtr), false);
      assert.equal(msg.includes(fakeEmail), false);
      assert.equal(msg.includes(fakeObjectId), false);
    }

    const checkoutMsg = buildCheckoutPayerSupportMessage({
      externalOrderId: "",
      orderId: fakeObjectId,
      amountPaise: 30000,
    });
    assert.equal(checkoutMsg, "Hi, I need help with my payment. Order: 345678, Amount: Rs 300.");
  });

  it("centralizes the WhatsApp number strictly inside lib/support.ts", () => {
    const files = [
      ...listCodeFiles(path.resolve(process.cwd(), "app")),
      ...listCodeFiles(path.resolve(process.cwd(), "components")),
      ...listCodeFiles(path.resolve(process.cwd(), "lib")),
    ];
    for (const file of files) {
      const normalized = file.replace(/\\/g, "/");
      if (normalized.endsWith("/lib/support.ts")) continue;
      const contents = readFileSync(file, "utf8");
      assert.equal(
        contents.includes("18259247058"),
        false,
        `Unexpected hardcoded WhatsApp number in ${normalized}`,
      );
    }
  });
});

describe("WhatsAppSupportLink wiring across footer, public pages, dashboard, and checkout", () => {
  it("renders a plain external anchor with 44px mobile target and fallback generic icon", () => {
    const linkSrc = readRepoFile("components/ui/whatsapp-support-link.tsx");
    assert.equal(linkSrc.includes("target=\"_blank\""), true);
    assert.equal(linkSrc.includes("rel=\"noopener noreferrer\""), true);
    assert.equal(linkSrc.includes("GenericChatIcon"), true);
    assert.equal(linkSrc.includes("/brand/whatsapp.svg"), true);
    assert.equal(linkSrc.includes("min-h-11"), true);
  });

  it("wires footer, homepage, FAQ, docs, legal pages, and login error/help to WhatsAppSupportLink", () => {
    const footerSrc = readRepoFile("components/layout/site-footer.tsx");
    const supportSecSrc = readRepoFile("components/sections/support-section.tsx");
    const faqSrc = readRepoFile("components/sections/faq-section.tsx");
    const docsSrc = readRepoFile("app/docs/page.tsx");
    const legalSrc = readRepoFile("components/legal/legal-page.tsx");
    const loginSrc = readRepoFile("app/login/page.tsx");

    assert.equal(footerSrc.includes("WhatsAppSupportLink"), true);
    assert.equal(footerSrc.includes("discordLink"), true);
    assert.equal(footerSrc.includes("supportEmail"), true);
    assert.equal(supportSecSrc.includes("WhatsAppSupportLink"), true);
    assert.equal(faqSrc.includes("WhatsAppSupportLink"), true);
    assert.equal(docsSrc.includes("WhatsAppSupportLink"), true);
    assert.equal(legalSrc.includes("WhatsAppSupportLink"), true);
    assert.equal(loginSrc.includes("buildErrorSupportMessage"), true);
  });

  it("wires all merchant dashboard pages and preserves checkout custom supportLine precedence", () => {
    const dashboardPages = [
      "app/dashboard/page.tsx",
      "app/dashboard/orders/page.tsx",
      "components/merchant/orders-table.tsx",
      "components/merchant/order-detail-view.tsx",
      "app/dashboard/unmatched/page.tsx",
      "app/dashboard/forwarding/page.tsx",
      "app/dashboard/api-key/page.tsx",
      "app/dashboard/settings/page.tsx",
      "app/dashboard/setup/page.tsx",
      "components/merchant/merchant-status-card.tsx",
    ];
    for (const rel of dashboardPages) {
      assert.equal(readRepoFile(rel).includes("WhatsAppSupportLink"), true, `Missing in ${rel}`);
    }

    const unmatchedSrc = readRepoFile("app/dashboard/unmatched/page.tsx");
    assert.equal(unmatchedSrc.includes("buildUnmatchedPaymentSupportMessage"), true);
    const unmatchedCalls = [
      ...unmatchedSrc.matchAll(/buildUnmatchedPaymentSupportMessage\(\{([^}]*)\}\)/g),
    ];
    assert.equal(unmatchedCalls.length, 2);
    for (const match of unmatchedCalls) {
      assert.equal(match[1].includes("utr"), false);
    }

    const payPageSrc = readRepoFile("app/pay/[orderId]/page.tsx");
    assert.equal(payPageSrc.includes("Checkout embedding unavailable"), true);
    assert.equal(payPageSrc.includes("WhatsAppSupportLink"), true);

    const payCheckoutSrc = readRepoFile("components/checkout/pay-checkout.tsx");
    assert.equal(payCheckoutSrc.includes("Payment problem? WhatsApp support"), true);
    assert.equal(payCheckoutSrc.includes("{!effectiveSupportLine ? ("), true);
    assert.equal(payCheckoutSrc.includes("buildCheckoutPayerSupportMessage"), true);
    assert.equal(payCheckoutSrc.includes("Order expired ("), true);
  });
});
