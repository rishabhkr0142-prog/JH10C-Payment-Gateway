import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, it } from "node:test";

import {
  MAX_ALLOWED_ORIGINS,
  validateAllowedOrigin,
  validateAllowedOriginsList,
} from "../lib/checkout/allowed-origins.ts";
import { buildCheckoutFramingPolicy } from "../lib/checkout/embed-policy.ts";
import {
  buildCheckoutPostMessage,
  formatCheckoutDescription,
  sanitizeCheckoutStoreName,
} from "../lib/checkout/display.ts";
import { AUDIT_ACTIONS } from "../lib/audit/log-core.ts";
import { buildAiIntegrationPrompt } from "../lib/setup/guide-content.ts";

const ROOT = path.resolve(process.cwd());

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

describe("Clean payer checkout & chromeless layout", () => {
  it("strips marketing navigation and theme switcher from /pay/[id] and never shows OWNER", () => {
    const siteChromeSrc = readWorkspaceFile("components/layout/site-chrome.tsx");
    assert.match(siteChromeSrc, /isChromelessPath/);
    assert.match(siteChromeSrc, /pathname\.startsWith\("\/pay\/"\)/);

    const switcherSrc = readWorkspaceFile("components/design/design-switcher.tsx");
    assert.match(switcherSrc, /pathname\??\.startsWith\("\/pay\/"\)/);
    assert.match(switcherSrc, /return null/);

    const payCheckoutSrc = readWorkspaceFile("components/checkout/pay-checkout.tsx");
    assert.equal(payCheckoutSrc.includes("OWNER"), false);
    assert.match(payCheckoutSrc, /Secured by/);
    assert.equal(payCheckoutSrc.includes("postMessage"), true);
    // Ensure validatedParentOrigin is passed as second argument, never "*"
    assert.equal(/postMessage\([^)]*,\s*["']\*["']\s*\)/.test(payCheckoutSrc), false);

    assert.equal(
      sanitizeCheckoutStoreName(["OWNER", "owner", "Acme Store"]),
      "Acme Store",
    );
    assert.equal(
      sanitizeCheckoutStoreName(["OWNER", "Owner Account", ""], "Verified Store"),
      "Verified Store",
    );
    assert.equal(
      formatCheckoutDescription("order_101", "Pro Plan"),
      "Order order_101 — Pro Plan",
    );
    assert.equal(
      formatCheckoutDescription("order_101", "https://evil.test/phish"),
      "Order order_101",
    );
  });
});

describe("Allowed website domains validation & step-up audit enforcement", () => {
  it("enforces https-only (localhost http exception), exact origins, no wildcards, and max 10 limit", () => {
    assert.deepEqual(validateAllowedOrigin("https://shop.example.com"), {
      ok: true,
      origin: "https://shop.example.com",
    });
    assert.deepEqual(validateAllowedOrigin("https://SHOP.EXAMPLE.COM/"), {
      ok: true,
      origin: "https://shop.example.com",
    });
    assert.deepEqual(validateAllowedOrigin("http://localhost:5000"), {
      ok: true,
      origin: "http://localhost:5000",
    });

    assert.equal(validateAllowedOrigin("http://shop.example.com").ok, false);
    assert.equal(validateAllowedOrigin("https://*.example.com").ok, false);
    assert.equal(validateAllowedOrigin("https://shop.example.com/checkout").ok, false);
    assert.equal(validateAllowedOrigin("https://shop.example.com?foo=1").ok, false);
    assert.equal(validateAllowedOrigin("javascript:alert(1)").ok, false);
    assert.equal(validateAllowedOrigin("https://192.168.1.1").ok, false);

    const eleven = Array.from({ length: MAX_ALLOWED_ORIGINS + 1 }, (_, i) => `https://s${i}.example.com`);
    assert.equal(validateAllowedOriginsList(eleven).ok, false);

    const ten = eleven.slice(0, MAX_ALLOWED_ORIGINS);
    const tenCheck = validateAllowedOriginsList(ten);
    assert.equal(tenCheck.ok, true);
    if (tenCheck.ok) assert.equal(tenCheck.origins.length, 10);
  });

  it("requires step-up 2FA and emits an audit event on allowed domains updates", () => {
    assert.equal((AUDIT_ACTIONS as readonly string[]).includes("allowed_domains.updated"), true);
    const settingsRouteSrc = readWorkspaceFile("app/api/merchant/settings/route.ts");
    assert.match(settingsRouteSrc, /requireStepUp\(request\)/);
    assert.match(settingsRouteSrc, /validateAllowedOriginsList/);
    assert.match(settingsRouteSrc, /"allowed_domains\.updated"/);
  });
});

describe("Per-merchant CSP frame-ancestors & embed protection", () => {
  it("denies full-page framing and refuses embed when allowlist is empty or parent origin mismatches", () => {
    const hostedPolicy = buildCheckoutFramingPolicy({
      isEmbed: false,
      allowedOrigins: ["https://shop.example.com"],
      selfOrigin: "https://jh10cpay.online",
    });
    assert.equal(hostedPolicy.embedAllowed, false);
    assert.equal(hostedPolicy.cspHeader, "frame-ancestors 'none'");
    assert.equal(hostedPolicy.xFrameOptionsHeader, "DENY");
    assert.equal(hostedPolicy.validatedParentOrigin, null);

    const emptyAllowlistEmbed = buildCheckoutFramingPolicy({
      isEmbed: true,
      allowedOrigins: [],
      requestedParentOrigin: "https://shop.example.com",
      selfOrigin: "https://jh10cpay.online",
    });
    assert.equal(emptyAllowlistEmbed.embedAllowed, false);
    assert.equal(emptyAllowlistEmbed.cspHeader, "frame-ancestors 'none'");
    assert.equal(emptyAllowlistEmbed.xFrameOptionsHeader, "DENY");

    const rogueOriginEmbed = buildCheckoutFramingPolicy({
      isEmbed: true,
      allowedOrigins: ["https://shop.example.com"],
      requestedParentOrigin: "https://evil.example",
      selfOrigin: "https://jh10cpay.online",
    });
    assert.equal(rogueOriginEmbed.embedAllowed, false);
    assert.equal(rogueOriginEmbed.cspHeader, "frame-ancestors 'none'");
    assert.equal(rogueOriginEmbed.validatedParentOrigin, null);

    const allowedEmbed = buildCheckoutFramingPolicy({
      isEmbed: true,
      allowedOrigins: ["https://shop.example.com", "http://localhost:5000"],
      requestedParentOrigin: "https://shop.example.com",
      selfOrigin: "https://jh10cpay.online",
    });
    assert.equal(allowedEmbed.embedAllowed, true);
    assert.equal(
      allowedEmbed.cspHeader,
      "frame-ancestors 'self' https://shop.example.com http://localhost:5000",
    );
    assert.equal(allowedEmbed.xFrameOptionsHeader, null);
    assert.equal(allowedEmbed.validatedParentOrigin, "https://shop.example.com");
  });

  it("produces minimal secret-free postMessage payloads", () => {
    const msg = buildCheckoutPostMessage("success", "67a9f10b4c12ab0012345678");
    assert.deepEqual(Object.keys(msg).sort(), ["orderId", "source", "type"]);
    assert.equal(msg.source, "jh10cpay");
    assert.equal(msg.type, "success");
    assert.equal(msg.orderId, "67a9f10b4c12ab0012345678");
  });
});

describe("public/checkout.js modal lifecycle & postMessage security", () => {
  function createMockBrowserEnv(options: { innerWidth: number; userAgent?: string }) {
    const windowListeners = new Map<string, Array<(ev: unknown) => void>>();
    const docListeners = new Map<string, Array<(ev: unknown) => void>>();
    let assignedUrl: string | null = null;

    function makeElement(tagName: string): MockElement {
      const attrs = new Map<string, string>();
      const listeners = new Map<string, Array<(ev: unknown) => void>>();
      const el: MockElement = {
        tagName: tagName.toUpperCase(),
        id: "",
        className: "",
        textContent: "",
        innerHTML: "",
        src: "",
        title: "",
        type: "",
        style: { overflow: "" },
        children: [],
        parentNode: null,
        contentWindow: tagName.toLowerCase() === "iframe" ? { id: "iframe-win" } : null,
        setAttribute(k: string, v: string) {
          attrs.set(k, v);
        },
        getAttribute(k: string) {
          return attrs.get(k) ?? null;
        },
        removeAttribute(k: string) {
          attrs.delete(k);
        },
        appendChild(child: MockElement) {
          child.parentNode = el;
          el.children.push(child);
          return child;
        },
        removeChild(child: MockElement) {
          const idx = el.children.indexOf(child);
          if (idx >= 0) el.children.splice(idx, 1);
          child.parentNode = null;
          return child;
        },
        addEventListener(name: string, fn: (ev: unknown) => void) {
          const arr = listeners.get(name) ?? [];
          arr.push(fn);
          listeners.set(name, arr);
        },
        click() {
          for (const fn of listeners.get("click") ?? []) {
            fn({ target: el });
          }
        },
        focus() {
          mockDocument.activeElement = el;
        },
      };
      return el;
    }

    type MockElement = {
      tagName: string;
      id: string;
      className: string;
      textContent: string;
      innerHTML: string;
      src: string;
      title: string;
      type: string;
      style: Record<string, string>;
      children: MockElement[];
      parentNode: MockElement | null;
      contentWindow: { id: string } | null;
      setAttribute: (k: string, v: string) => void;
      getAttribute: (k: string) => string | null;
      removeAttribute: (k: string) => void;
      appendChild: (c: MockElement) => MockElement;
      removeChild: (c: MockElement) => MockElement;
      addEventListener: (n: string, fn: (ev: unknown) => void) => void;
      click: () => void;
      focus: () => void;
    };

    const head = makeElement("head");
    const body = makeElement("body");
    const openerBtn = makeElement("button");

    const mockDocument = {
      currentScript: { src: "https://jh10cpay.online/checkout.js" },
      head,
      body,
      activeElement: openerBtn as MockElement | null,
      createElement(tag: string) {
        return makeElement(tag);
      },
      getElementById(id: string) {
        return head.children.find((c) => c.id === id) ?? null;
      },
      addEventListener(name: string, fn: (ev: unknown) => void) {
        const arr = docListeners.get(name) ?? [];
        arr.push(fn);
        docListeners.set(name, arr);
      },
      removeEventListener(name: string, fn: (ev: unknown) => void) {
        const arr = docListeners.get(name) ?? [];
        docListeners.set(name, arr.filter((f) => f !== fn));
      },
    };

    const mockWindow = {
      innerWidth: options.innerWidth,
      location: {
        origin: "https://merchant-shop.example",
        assign(url: string) {
          assignedUrl = url;
        },
      },
      matchMedia() {
        return { matches: true }; // instant close animation in tests
      },
      addEventListener(name: string, fn: (ev: unknown) => void) {
        const arr = windowListeners.get(name) ?? [];
        arr.push(fn);
        windowListeners.set(name, arr);
      },
      removeEventListener(name: string, fn: (ev: unknown) => void) {
        const arr = windowListeners.get(name) ?? [];
        windowListeners.set(name, arr.filter((f) => f !== fn));
      },
      JH10CPay: undefined as undefined | { open: (opts: Record<string, unknown>) => void },
    };

    const sandbox = {
      window: mockWindow,
      document: mockDocument,
      navigator: { userAgent: options.userAgent ?? "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" },
      URL,
      encodeURIComponent,
      setTimeout,
      clearTimeout,
    };

    const checkoutJs = readWorkspaceFile("public/checkout.js");
    vm.runInNewContext(checkoutJs, sandbox);

    return {
      window: mockWindow,
      document: mockDocument,
      getAssignedUrl: () => assignedUrl,
      emitMessage(ev: { origin: string; source: unknown; data: unknown }) {
        for (const fn of [...(windowListeners.get("message") ?? [])]) {
          fn(ev);
        }
      },
      emitKeydown(key: string) {
        for (const fn of [...(docListeners.get("keydown") ?? [])]) {
          fn({
            key,
            shiftKey: false,
            preventDefault() {},
            stopPropagation() {},
          });
        }
      },
    };
  }

  it("opens desktop modal, traps scroll, ignores spoofed origin/orderId, and triggers onSuccess on valid message", async () => {
    const env = createMockBrowserEnv({ innerWidth: 1280 });
    const successCalls: Array<{ orderId: string }> = [];
    let closeCalls = 0;

    env.window.JH10CPay!.open({
      checkoutUrl: "https://jh10cpay.online/pay/order_abc12345",
      onSuccess: (res: { orderId: string }) => successCalls.push(res),
      onClose: () => {
        closeCalls += 1;
      },
    });

    assert.equal(env.document.body.style.overflow, "hidden");
    const backdrop = env.document.body.children[0];
    assert.ok(backdrop);
    const dialog = backdrop.children[0];
    assert.equal(dialog.getAttribute("role"), "dialog");
    assert.equal(dialog.getAttribute("aria-modal"), "true");

    const confirmBar = dialog.children[0];
    const iframe = dialog.children[1];
    assert.equal(
      iframe.src,
      "https://jh10cpay.online/pay/order_abc12345?embed=1&origin=https%3A%2F%2Fmerchant-shop.example",
    );

    // 1. Escape opens "Close payment?" prompt before closing
    assert.equal(confirmBar.getAttribute("data-open"), null);
    env.emitKeydown("Escape");
    assert.equal(confirmBar.getAttribute("data-open"), "true");
    assert.equal(closeCalls, 0);

    // 2. Spoofed origin ignored
    env.emitMessage({
      origin: "https://evil.example",
      source: iframe.contentWindow,
      data: { source: "jh10cpay", type: "success", orderId: "order_abc12345" },
    });
    // 3. Mismatched orderId ignored
    env.emitMessage({
      origin: "https://jh10cpay.online",
      source: iframe.contentWindow,
      data: { source: "jh10cpay", type: "success", orderId: "order_different" },
    });
    // 4. Wrong window source ignored
    env.emitMessage({
      origin: "https://jh10cpay.online",
      source: { id: "stranger-win" },
      data: { source: "jh10cpay", type: "success", orderId: "order_abc12345" },
    });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(successCalls.length, 0);
    assert.equal(env.document.body.children.length, 1);

    // 5. Genuine message closes modal, restores scroll, and calls onSuccess
    env.emitMessage({
      origin: "https://jh10cpay.online",
      source: iframe.contentWindow,
      data: { source: "jh10cpay", type: "success", orderId: "order_abc12345" },
    });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(successCalls.length, 1);
    assert.equal(successCalls[0].orderId, "order_abc12345");
    assert.equal(env.document.body.children.length, 0);
    assert.equal(env.document.body.style.overflow, "");
  });

  it("navigates full-page on mobile viewports for native UPI deep links", () => {
    const env = createMockBrowserEnv({
      innerWidth: 390,
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)",
    });

    env.window.JH10CPay!.open({
      orderId: "order_mob_998877",
    });

    assert.equal(
      env.getAssignedUrl(),
      "https://jh10cpay.online/pay/order_mob_998877",
    );
    assert.equal(env.document.body.children.length, 0);
  });
});

describe("Setup guide popup prompt integration", () => {
  it("keeps verified endpoints, Rs 300 = 30000 example, checkout.js open flow, and allowed domains note", () => {
    const prompt = buildAiIntegrationPrompt("https://jh10cpay.online");
    assert.match(prompt, /checkout\.js/);
    assert.match(prompt, /JH10CPay\.open/);
    assert.match(prompt, /Allowed website domains/);
    assert.match(prompt, /Rs 300 = 30000/);
    assert.match(prompt, /POST https:\/\/jh10cpay\.online\/api\/orders/);
    assert.match(prompt, /GET https:\/\/jh10cpay\.online\/api\/orders\/\{orderId\}/);
  });
});
