import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { describe, it } from "node:test";
import { generateSync } from "otplib";
import {
  STEP_UP_TTL_SECONDS,
  createStepUpToken,
  evaluateStepUpRequirement,
} from "../lib/auth/step-up.ts";
import {
  TotpNotConfiguredError,
  decryptTotpSecret,
  encryptTotpSecret,
  generateBackupCodes,
  generateTotpSetup,
  isTotpEncryptionConfigured,
  matchBackupCodeHash,
  verifyTotpCode,
} from "../lib/security/totp.ts";

const TEST_ENC_KEY_1 = randomBytes(32).toString("base64");
const TEST_ENC_KEY_2 = randomBytes(32).toString("base64");

function withTempEnv<T>(vars: Record<string, string | undefined>, fn: () => Promise<T> | T): Promise<T> {
  const prev: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(vars)) {
    prev[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  return Promise.resolve(fn()).finally(() => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
}

describe("TOTP crypto & backup codes", () => {
  it("encrypts and decrypts secrets with AES-256-GCM and rejects tampered payloads or bad keys", () => {
    assert.equal(isTotpEncryptionConfigured(TEST_ENC_KEY_1), true);
    assert.equal(isTotpEncryptionConfigured("too-short"), false);
    assert.equal(isTotpEncryptionConfigured(""), false);

    assert.throws(
      () => encryptTotpSecret("JBSWY3DPEHPK3PXP", "not-32-bytes"),
      TotpNotConfiguredError,
    );

    const { secret, otpauthUri } = generateTotpSetup("merchant@example.com");
    assert(otpauthUri.startsWith("otpauth://totp/"));

    const sealed = encryptTotpSecret(secret, TEST_ENC_KEY_1);
    assert.equal(decryptTotpSecret(sealed, TEST_ENC_KEY_1), secret);

    // Wrong key rejects.
    assert.throws(() => decryptTotpSecret(sealed, TEST_ENC_KEY_2));

    // Tampered ciphertext rejects.
    const parts = sealed.split(":");
    const flippedCipher = Buffer.from(parts[3], "base64url");
    flippedCipher[0] ^= 0xff;
    parts[3] = flippedCipher.toString("base64url");
    assert.throws(() => decryptTotpSecret(parts.join(":"), TEST_ENC_KEY_1));

    // Tampered auth tag rejects.
    const tagParts = sealed.split(":");
    const flippedTag = Buffer.from(tagParts[2], "base64url");
    flippedTag[0] ^= 0xff;
    tagParts[2] = flippedTag.toString("base64url");
    assert.throws(() => decryptTotpSecret(tagParts.join(":"), TEST_ENC_KEY_1));
  });

  it("verifies TOTP codes within +-1 window and enforces single-use backup codes", () => {
    const { secret } = generateTotpSetup("merchant@example.com");
    const epoch = 1_765_000_000;

    const currentCode = generateSync({ secret, epoch });
    const prevStepCode = generateSync({ secret, epoch: epoch - 30 });
    const nextStepCode = generateSync({ secret, epoch: epoch + 30 });
    const tooOldCode = generateSync({ secret, epoch: epoch - 90 });

    assert.equal(verifyTotpCode(secret, currentCode, { epochSeconds: epoch }), true);
    assert.equal(verifyTotpCode(secret, prevStepCode, { epochSeconds: epoch }), true);
    assert.equal(verifyTotpCode(secret, nextStepCode, { epochSeconds: epoch }), true);
    assert.equal(verifyTotpCode(secret, tooOldCode, { epochSeconds: epoch }), false);
    assert.equal(verifyTotpCode(secret, "000000", { epochSeconds: epoch }), currentCode === "000000");

    // Backup codes: 8 generated, hashed only, single use.
    const { codes, hashes } = generateBackupCodes();
    assert.equal(codes.length, 8);
    assert.equal(hashes.length, 8);
    assert.notEqual(hashes[0], codes[0]);

    let activeHashes = [...hashes];
    const firstCode = codes[0];
    const matched = matchBackupCodeHash(firstCode.toLowerCase().replace("-", ""), activeHashes);
    assert.equal(matched, hashes[0]);

    // Simulate single-use consumption.
    activeHashes = activeHashes.filter((h) => h !== matched);
    assert.equal(matchBackupCodeHash(firstCode, activeHashes), null);
  });
});

describe("Step-up session enforcement & isolation", () => {
  const testAuthSecret = "test-auth-secret-at-least-32-chars-long";

  it("returns 2FA_REQUIRED_SETUP when disabled, STEP_UP_REQUIRED when missing/expired, and allows within 10 min", async () => {
    await withTempEnv({ AUTH_SECRET: testAuthSecret }, async () => {
      const t0 = 1_765_000_000_000;

      // 2FA not enabled yet -> 403 2FA_REQUIRED_SETUP
      const setupNeeded = await evaluateStepUpRequirement({
        merchantId: "merchant_A",
        sessionVersion: 1,
        totpEnabled: false,
        stepUpToken: null,
        nowMs: t0,
      });
      assert.deepEqual(setupNeeded, { ok: false, status: 403, error: "2FA_REQUIRED_SETUP" });

      // 2FA enabled, no step-up token -> 403 STEP_UP_REQUIRED
      const missingStepUp = await evaluateStepUpRequirement({
        merchantId: "merchant_A",
        sessionVersion: 1,
        totpEnabled: true,
        stepUpToken: null,
        nowMs: t0,
      });
      assert.deepEqual(missingStepUp, { ok: false, status: 403, error: "STEP_UP_REQUIRED" });

      // After /2fa/verify -> valid for 10 minutes
      const issued = await createStepUpToken({ merchantId: "merchant_A", sv: 1, nowMs: t0 });
      const active = await evaluateStepUpRequirement({
        merchantId: "merchant_A",
        sessionVersion: 1,
        totpEnabled: true,
        stepUpToken: issued.token,
        nowMs: t0 + (STEP_UP_TTL_SECONDS - 1) * 1000,
      });
      assert.equal(active.ok, true);

      // At/after 10 minutes -> 403 STEP_UP_REQUIRED again
      const expired = await evaluateStepUpRequirement({
        merchantId: "merchant_A",
        sessionVersion: 1,
        totpEnabled: true,
        stepUpToken: issued.token,
        nowMs: t0 + STEP_UP_TTL_SECONDS * 1000,
      });
      assert.deepEqual(expired, { ok: false, status: 403, error: "STEP_UP_REQUIRED" });
    });
  });

  it("rejects Merchant A's step-up token on Merchant B and after sessionVersion bump", async () => {
    await withTempEnv({ AUTH_SECRET: testAuthSecret }, async () => {
      const t0 = 1_765_000_000_000;
      const issuedA = await createStepUpToken({ merchantId: "merchant_A", sv: 1, nowMs: t0 });

      const crossMerchant = await evaluateStepUpRequirement({
        merchantId: "merchant_B",
        sessionVersion: 1,
        totpEnabled: true,
        stepUpToken: issuedA.token,
        nowMs: t0 + 1000,
      });
      assert.deepEqual(crossMerchant, { ok: false, status: 403, error: "STEP_UP_REQUIRED" });

      const staleSv = await evaluateStepUpRequirement({
        merchantId: "merchant_A",
        sessionVersion: 2,
        totpEnabled: true,
        stepUpToken: issuedA.token,
        nowMs: t0 + 1000,
      });
      assert.deepEqual(staleSv, { ok: false, status: 403, error: "STEP_UP_REQUIRED" });
    });
  });
});
