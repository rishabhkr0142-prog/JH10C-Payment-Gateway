import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, it } from "node:test";
import {
  COMPACT_ITEMS_LIMIT,
  DESKTOP_POPUP_MAX_WIDTH_PX,
  DESKTOP_TWO_COLUMN_MIN_WIDTH_PX,
  MOBILE_QR_COLLAPSE_BELOW_PX,
  getCheckoutLayoutMode,
  getDefaultQrExpanded,
  sliceCompactOrderItems,
} from "../lib/checkout/responsive-layout.ts";

const ROOT = path.resolve(process.cwd());

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

describe("Responsive checkout breakpoints, compact items, QR toggle & sticky UTR bar", () => {
  it("switches to two columns at >= 760px and single column under 760px", () => {
    assert.equal(DESKTOP_POPUP_MAX_WIDTH_PX, 820);
    assert.equal(DESKTOP_TWO_COLUMN_MIN_WIDTH_PX, 760);
    assert.equal(MOBILE_QR_COLLAPSE_BELOW_PX, 640);

    assert.equal(getCheckoutLayoutMode(760), "two-column");
    assert.equal(getCheckoutLayoutMode(820), "two-column");
    assert.equal(getCheckoutLayoutMode(759), "single-column");
    assert.equal(getCheckoutLayoutMode(360), "single-column");

    const paySrc = readWorkspaceFile("components/checkout/pay-checkout.tsx");
    assert.match(paySrc, /min-\[760px\]:grid-cols-2/);
    assert.match(paySrc, /sticky bottom-0/);
  });

  it("collapses QR by default under 640px and expands at >= 640px with aria-expanded toggle", () => {
    assert.equal(getDefaultQrExpanded(360), false);
    assert.equal(getDefaultQrExpanded(639), false);
    assert.equal(getDefaultQrExpanded(640), true);
    assert.equal(getDefaultQrExpanded(820), true);

    const paySrc = readWorkspaceFile("components/checkout/pay-checkout.tsx");
    assert.match(paySrc, /const \[qrOpen, setQrOpen\] = useState\(false\)/);
    assert.match(paySrc, /matchMedia\("\(min-width: 640px\)"\)/);
    assert.match(paySrc, /aria-expanded=\{qrOpen\}/);
    assert.match(paySrc, /Show QR code/);
    assert.match(paySrc, /min-\[640px\]:flex/);
    assert.match(paySrc, /min-\[640px\]:hidden/);
  });

  it("compacts item summary after 3 items and keeps 16px+ input, 44px touch targets & fixed elements", () => {
    assert.equal(COMPACT_ITEMS_LIMIT, 3);
    const items = ["A", "B", "C", "D", "E"];
    assert.deepEqual(sliceCompactOrderItems(items, false), {
      visibleItems: ["A", "B", "C"],
      hiddenCount: 2,
    });
    assert.deepEqual(sliceCompactOrderItems(items, true), {
      visibleItems: items,
      hiddenCount: 0,
    });

    const paySrc = readWorkspaceFile("components/checkout/pay-checkout.tsx");
    assert.match(paySrc, /text-\[16px\]/);
    assert.match(paySrc, /min-h-11/);
    assert.match(paySrc, /inputMode="numeric"/);
    assert.match(paySrc, /scrollIntoView/);
    assert.match(paySrc, /href=\{upiLink\}/);
    assert.match(paySrc, /Pay with UPI app/);
    assert.match(paySrc, /Pay the exact amount shown/);
    assert.match(paySrc, /Secured by \{BRAND\.name\}/);
    assert.match(paySrc, /href="\/terms"/);
    assert.match(paySrc, /href="\/privacy"/);
  });

  it("updates checkout.js modal size (~820px, max-h 100dvh) while preserving security & mobile redirect", () => {
    const scriptSrc = readWorkspaceFile("public/checkout.js");
    assert.match(scriptSrc, /width:min\(820px,95vw\)/);
    assert.match(scriptSrc, /100dvh/);

    // Execute script in clean VM to verify desktop 820px modal + security + mobile redirect
    let capturedMessageHandler: unknown = null;
    interface MockEl {
      tagName: string;
      id: string;
      className: string;
      textContent: string;
      innerHTML: string;
      style: Record<string, string>;
      attrs: Record<string, string>;
      children: unknown[];
      parentNode: unknown;
      contentWindow: { postMessage: () => void };
      focus: () => void;
      setAttribute: (k: string, v: string) => void;
      getAttribute: (k: string) => string | null;
      removeAttribute: (k: string) => void;
      appendChild: (child: { parentNode?: unknown }) => unknown;
      removeChild: (child: unknown) => void;
      addEventListener: () => void;
    }
    const appended: MockEl[] = [];
    const makeEl = (tag: string): MockEl => {
      const el: MockEl = {
        tagName: tag.toUpperCase(),
        id: "",
        className: "",
        textContent: "",
        innerHTML: "",
        style: {},
        attrs: {},
        children: [],
        parentNode: null,
        contentWindow: { postMessage: () => undefined },
        focus: () => undefined,
        setAttribute(k: string, v: string) {
          this.attrs[k] = v;
        },
        getAttribute(k: string) {
          return this.attrs[k] ?? null;
        },
        removeAttribute(k: string) {
          delete this.attrs[k];
        },
        appendChild(child: { parentNode?: unknown }) {
          child.parentNode = this;
          this.children.push(child);
          return child;
        },
        removeChild(child: unknown) {
          this.children = this.children.filter((c) => c !== child);
        },
        addEventListener: () => undefined,
      };
      appended.push(el);
      return el;
    };

    const mockWindow: Record<string, unknown> = {
      innerWidth: 1366,
      location: { origin: "https://shop.example", assign: () => undefined },
      addEventListener(type: string, fn: (ev: unknown) => void) {
        if (type === "message") capturedMessageHandler = fn;
      },
      removeEventListener: () => undefined,
    };
    const mockDocument = {
      currentScript: { src: "https://jh10cpay.online/checkout.js" },
      body: makeEl("body"),
      head: makeEl("head"),
      activeElement: null,
      getElementById: () => null,
      createElement: makeEl,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    };

    vm.runInNewContext(scriptSrc, {
      window: mockWindow,
      document: mockDocument,
      navigator: { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" },
      URL,
      encodeURIComponent,
      setTimeout,
      clearTimeout,
    });

    const api = mockWindow.JH10CPay as { open: (opts: Record<string, unknown>) => void };
    let closedCount = 0;
    api.open({
      orderId: "ord_12345678",
      checkoutUrl: "https://jh10cpay.online/pay/ord_12345678",
      onClose: () => {
        closedCount += 1;
      },
    });

    const iframeEl = appended.find((e) => e.tagName === "IFRAME");
    assert.ok(iframeEl);

    const onMessage = capturedMessageHandler as (ev: unknown) => void;
    assert.equal(typeof onMessage, "function");

    // Spoofed origin must be ignored
    onMessage({
      origin: "https://evil.test",
      source: iframeEl.contentWindow,
      data: { source: "jh10cpay", type: "closed", orderId: "ord_12345678" },
    });
    assert.equal(closedCount, 0);

    // Valid origin + orderId triggers onClose
    onMessage({
      origin: "https://jh10cpay.online",
      source: iframeEl.contentWindow,
      data: { source: "jh10cpay", type: "closed", orderId: "ord_12345678" },
    });
    assert.equal(closedCount, 1);

    // Mobile device redirects full-page instead of opening modal
    let redirectedUrl = "";
    mockWindow.innerWidth = 360;
    (mockWindow.location as { assign: (u: string) => void }).assign = (u: string) => {
      redirectedUrl = u;
    };
    api.open({ orderId: "ord_99998888", checkoutUrl: "https://jh10cpay.online/pay/ord_99998888" });
    assert.equal(redirectedUrl, "https://jh10cpay.online/pay/ord_99998888");
  });
});
