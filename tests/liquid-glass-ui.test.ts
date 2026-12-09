import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { createRequire } from "node:module";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  applyOtpChange,
  applyOtpKeyDown,
  applyOtpPaste,
  computeLockSecondsRemaining,
  createEmptyOtpDigits,
  formatLockCountdown,
  getOtpMotionClasses,
  resolveOtpOutcomeTransition,
} from "../lib/ui/otp-fusion-state.ts";
import {
  LIQUID_COPY_RESET_MS,
  executeLiquidCopyAction,
  getCopyAnnouncementText,
  getCopyMotionClasses,
} from "../lib/ui/liquid-copy-state.ts";
import {
  applyRatingKeyDown,
  getRatingMotionClasses,
} from "../lib/ui/liquid-rating-state.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const require = createRequire(import.meta.url);

/**
 * Lightweight in-memory loader for compiling client `.tsx` UI components cleanly
 * inside `node --test` without needing a separate DOM test framework.
 */
function loadTsxComponent<T = Record<string, unknown>>(relPath: string): T {
  const fullPath = path.join(REPO_ROOT, relPath);
  const source = readFileSync(fullPath, "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: fullPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  });

  const mod: { exports: Record<string, unknown> } = { exports: {} };
  const customRequire = (specifier: string): unknown => {
    if (specifier.startsWith("@/")) {
      const target = path.join(REPO_ROOT, specifier.slice(2));
      if (target.endsWith(".tsx")) {
        return loadTsxComponent(specifier.slice(2));
      }
      if (specifier === "@/lib/utils") {
        return {
          cn: (...vals: Array<string | false | null | undefined>) =>
            vals.filter(Boolean).join(" "),
        };
      }
      if (specifier.startsWith("@/components/ui/button")) {
        return {
          Button: ({ children, ...rest }: { children?: React.ReactNode }) =>
            React.createElement("button", rest, children),
        };
      }
      if (specifier === "@/components/admin/form-controls") {
        return { inputClass: "ds-input" };
      }
      return require(`${target}.ts`);
    }
    return require(specifier);
  };

  const fn = new Function("exports", "require", "module", outputText);
  fn(mod.exports, customRequire, mod);
  return mod.exports as T;
}

const { OtpFusion } = loadTsxComponent<{
  OtpFusion: React.ComponentType<{
    onSubmit: (code: string) => Promise<{ ok: boolean; error?: string; lockedUntil?: string }>;
    length?: number;
    disabled?: boolean;
    initialLockedUntil?: string | null;
    reducedMotion?: boolean;
  }>;
}>("components/ui/otp-fusion.tsx");

const { LiquidCopy } = loadTsxComponent<{
  LiquidCopy: React.ComponentType<{
    value: string;
    label?: string;
    copiedLabel?: string;
    reducedMotion?: boolean;
  }>;
}>("components/ui/liquid-copy.tsx");

const { LiquidRating } = loadTsxComponent<{
  LiquidRating: React.ComponentType<{
    value: number;
    onChange: (rating: number) => void;
    disabled?: boolean;
    reducedMotion?: boolean;
  }>;
}>("components/ui/liquid-rating.tsx");

describe("OTP Fusion state, keyboard/paste navigation, and rendering", () => {
  it("fills all 6 tiles on paste and returns the full 6-digit string for submission", () => {
    const empty = createEmptyOtpDigits(6);
    const pasted = applyOtpPaste(empty, 0, " 482-910 ", 6);
    assert.deepEqual(pasted.nextDigits, ["4", "8", "2", "9", "1", "0"]);
    assert.equal(pasted.completedCode, "482910");
    assert.equal(pasted.focusIndex, 5);
  });

  it("ignores non-digits on single input and supports backspace and arrow navigation", () => {
    let digits = createEmptyOtpDigits(6);
    const ignored = applyOtpChange(digits, 0, "abc", 6);
    assert.deepEqual(ignored.nextDigits, ["", "", "", "", "", ""]);
    assert.equal(ignored.completedCode, null);

    digits = applyOtpChange(digits, 0, "7", 6).nextDigits;
    digits = applyOtpChange(digits, 1, "3", 6).nextDigits;

    // Backspace on filled tile 1 clears tile 1 cleanly.
    const bs1 = applyOtpKeyDown(digits, 1, "Backspace", 6);
    assert.deepEqual(bs1.nextDigits, ["7", "", "", "", "", ""]);
    assert.equal(bs1.focusIndex, 1);

    // Backspace on empty tile 1 clears tile 0 and moves focus back to 0.
    const bs2 = applyOtpKeyDown(bs1.nextDigits, 1, "Backspace", 6);
    assert.deepEqual(bs2.nextDigits, ["", "", "", "", "", ""]);
    assert.equal(bs2.focusIndex, 0);

    // Arrow keys + Home + End move across tiles cleanly.
    assert.equal(applyOtpKeyDown(digits, 2, "ArrowRight", 6).focusIndex, 3);
    assert.equal(applyOtpKeyDown(digits, 2, "ArrowLeft", 6).focusIndex, 1);
    assert.equal(applyOtpKeyDown(digits, 4, "Home", 6).focusIndex, 0);
    assert.equal(applyOtpKeyDown(digits, 1, "End", 6).focusIndex, 5);
  });

  it("transitions to success ONLY when server confirms ok:true; clears tiles on error and locks on lockedUntil", async () => {
    let submitCount = 0;
    const onSubmit = async (code: string) => {
      submitCount += 1;
      if (code === "123456") return { ok: true };
      return { ok: false, error: "Invalid authenticator code." };
    };

    // Filling all 6 digits invokes onSubmit once with the exact 6-digit string.
    let digits = createEmptyOtpDigits(6);
    for (const [idx, ch] of ["1", "2", "3", "4", "5", "6"].entries()) {
      const step = applyOtpChange(digits, idx, ch, 6);
      digits = step.nextDigits;
      if (step.completedCode) {
        const res = await onSubmit(step.completedCode);
        const transition = resolveOtpOutcomeTransition(res);
        assert.equal(transition.phase, "success");
        assert.equal(transition.clearTiles, false);
      }
    }
    assert.equal(submitCount, 1);

    // Server ok:false clears tiles and returns focus to first tile (0).
    const errRes = await onSubmit("000000");
    const errTransition = resolveOtpOutcomeTransition(errRes);
    assert.equal(errTransition.phase, "error");
    assert.equal(errTransition.clearTiles, true);
    assert.equal(errTransition.focusFirstTile, true);
    assert.equal(errTransition.error, "Invalid authenticator code.");

    // Locked state disables input and formats countdown cleanly.
    const now = 1_700_000_000_000;
    const lockedUntil = new Date(now + 125_000).toISOString();
    const lockTransition = resolveOtpOutcomeTransition(
      { ok: false, error: "Locked for 15 minutes.", lockedUntil },
      now,
    );
    assert.equal(lockTransition.phase, "locked");
    assert.equal(computeLockSecondsRemaining(lockedUntil, now), 125);
    assert.equal(formatLockCountdown(125), "2m 05s");

    const lockedHtml = renderToStaticMarkup(
      React.createElement(OtpFusion, {
        onSubmit,
        initialLockedUntil: new Date(Date.now() + 60_000).toISOString(),
      }),
    );
    assert.match(lockedHtml, /disabled=""/);
    assert.match(lockedHtml, /Locked for /);
  });

  it("renders accessible tiles, goo filter, backup code toggle, and obeys reduced motion", () => {
    const html = renderToStaticMarkup(
      React.createElement(OtpFusion, {
        onSubmit: async () => ({ ok: true }),
        reducedMotion: false,
      }),
    );
    assert.match(html, /aria-label="Digit 1 of 6"/);
    assert.match(html, /aria-label="Digit 6 of 6"/);
    assert.match(html, /inputMode="numeric"/i);
    assert.match(html, /autoComplete="one-time-code"/i);
    assert.match(html, /feGaussianBlur/);
    assert.match(html, /feColorMatrix/);
    assert.match(html, /Use a backup code instead/);

    const reducedMotionState = getOtpMotionClasses("error", true);
    assert.equal(reducedMotionState.containerClass, "");
    assert.equal(reducedMotionState.tileClass, "");
    assert.equal(reducedMotionState.bubbleClass, "");
    assert.equal(reducedMotionState.useGooFilter, false);

    const reducedHtml = renderToStaticMarkup(
      React.createElement(OtpFusion, {
        onSubmit: async () => ({ ok: true }),
        reducedMotion: true,
      }),
    );
    assert.equal(reducedHtml.includes("feGaussianBlur"), false);
    assert.equal(reducedHtml.includes("lg-otp-verifying"), false);
    assert.equal(reducedHtml.includes("lg-otp-error-shake"), false);
  });
});

describe("Liquid Copy button, clipboard invocation, reset, and secret-free aria-live", () => {
  it("writes to clipboard, announces 'Copied' (never the secret), and resets cleanly after 1800ms", async () => {
    const secretValue = "upg_live_super_secret_token_998877";
    let clipboardCaptured = "";
    const phases: string[] = [];
    const resets: Array<{ cb: () => void; ms: number }> = [];

    const ok = await executeLiquidCopyAction({
      value: secretValue,
      write: async (text) => {
        clipboardCaptured = text;
        return true;
      },
      onPhase: (phase) => {
        phases.push(phase);
      },
      scheduleReset: (cb, ms) => {
        resets.push({ cb, ms });
      },
    });

    assert.equal(ok, true);
    assert.equal(clipboardCaptured, secretValue);
    assert.deepEqual(phases, ["copied"]);
    assert.equal(resets.length, 1);
    assert.equal(resets[0]?.ms, LIQUID_COPY_RESET_MS);

    // aria-live text strictly contains status only, never the copied secret.
    const announcement = getCopyAnnouncementText({ phase: "copied", copiedLabel: "Copied" });
    assert.equal(announcement, "Copied");
    assert.equal(announcement.includes(secretValue), false);

    resets[0]?.cb();
    assert.deepEqual(phases, ["copied", "idle"]);

    // Verify rendered HTML also never embeds the secret value in DOM or aria-live text.
    const html = renderToStaticMarkup(
      React.createElement(LiquidCopy, {
        value: secretValue,
        label: "Copy API key",
        copiedLabel: "Copied",
        reducedMotion: true,
      }),
    );
    assert.equal(html.includes(secretValue), false);
    assert.equal(html.includes("lg-copy-liquid"), false);
    assert.equal(getCopyMotionClasses(true).liquidLayerClass, "");
    assert.equal(getCopyMotionClasses(false).liquidLayerClass, "lg-copy-liquid");
  });
});

describe("Liquid Rating stars, radiogroup semantics, and keyboard selection", () => {
  it("updates rating from 1 to 5 via Arrow, Home, and End keys", () => {
    const selected: number[] = [];
    const onChange = (rating: number) => selected.push(rating);

    const k1 = applyRatingKeyDown(3, "ArrowRight", 5);
    if (k1.nextValue !== null) onChange(k1.nextValue);

    const k2 = applyRatingKeyDown(4, "ArrowLeft", 5);
    if (k2.nextValue !== null) onChange(k2.nextValue);

    const k3 = applyRatingKeyDown(3, "Home", 5);
    if (k3.nextValue !== null) onChange(k3.nextValue);

    const k4 = applyRatingKeyDown(1, "End", 5);
    if (k4.nextValue !== null) onChange(k4.nextValue);

    assert.deepEqual(selected, [4, 3, 1, 5]);
  });

  it("renders accessible radiogroup stars and disables wave classes under reduced motion", () => {
    const animatedHtml = renderToStaticMarkup(
      React.createElement(LiquidRating, {
        value: 4,
        onChange: () => {},
        reducedMotion: false,
      }),
    );
    assert.match(animatedHtml, /role="radiogroup"/);
    assert.match(animatedHtml, /aria-label="1 out of 5 stars"/);
    assert.match(animatedHtml, /aria-label="5 out of 5 stars"/);
    assert.match(animatedHtml, /lg-rating-wave-path/);

    const reducedHtml = renderToStaticMarkup(
      React.createElement(LiquidRating, {
        value: 4,
        onChange: () => {},
        reducedMotion: true,
      }),
    );
    assert.equal(reducedHtml.includes("lg-rating-wave-path"), false);
    assert.equal(getRatingMotionClasses(true, true).waveClass, "");
  });
});
