import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { ObjectId } from "mongodb";
import {
  canPerformAdminAction,
  isSuperAdminId,
  isValidDiscordUserId,
  parseSuperAdminIds,
  resolveSystemRole,
  toSafeAdminMerchantView,
} from "../lib/auth/role-core.ts";
import {
  STEP_UP_TTL_SECONDS,
  createStepUpToken,
  evaluateStepUpRequirement,
} from "../lib/auth/step-up.ts";
import type { MerchantDocument } from "../lib/models/gateway-types.ts";

function withTempEnv<T>(
  vars: Record<string, string | undefined>,
  fn: () => Promise<T> | T,
): Promise<T> {
  const prev: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(vars)) {
    prev[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  return Promise.resolve(fn()).finally(() => {
    for (const [key, value] of Object.entries(prev)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

describe("Role resolution & fail-closed env parsing", () => {
  it("fails closed when OWNER_DISCORD_IDS is unset or empty", async () => {
    await withTempEnv({ OWNER_DISCORD_IDS: undefined }, () => {
      assert.deepEqual(parseSuperAdminIds(), []);
      assert.equal(isSuperAdminId("111111111111111111"), false);
      assert.equal(
        resolveSystemRole({ discordId: "111111111111111111", isDbAdmin: false }),
        "merchant",
      );
      assert.equal(
        resolveSystemRole({ discordId: "111111111111111111", isDbAdmin: true }),
        "admin",
      );
    });

    await withTempEnv({ OWNER_DISCORD_IDS: " ,  , \t " }, () => {
      assert.deepEqual(parseSuperAdminIds(), []);
      assert.equal(
        resolveSystemRole({ discordId: "111111111111111111", isDbAdmin: false }),
        "merchant",
      );
    });
  });

  it("resolves super_admin from comma-separated env, admin from DB, and merchant otherwise", async () => {
    await withTempEnv(
      { OWNER_DISCORD_IDS: " 111111111111111111 , , 222222222222222222 , 111111111111111111 " },
      () => {
        assert.deepEqual(parseSuperAdminIds(), [
          "111111111111111111",
          "222222222222222222",
        ]);
        assert.equal(
          resolveSystemRole({ discordId: "111111111111111111", isDbAdmin: false }),
          "super_admin",
        );
        assert.equal(
          resolveSystemRole({ discordId: "222222222222222222", isDbAdmin: true }),
          "super_admin",
        );
        assert.equal(
          resolveSystemRole({ discordId: "333333333333333333", isDbAdmin: true }),
          "admin",
        );
        assert.equal(
          resolveSystemRole({ discordId: "444444444444444444", isDbAdmin: false }),
          "merchant",
        );
        assert.equal(resolveSystemRole({ discordId: null, isDbAdmin: true }), "merchant");
      },
    );
  });

  it("validates Discord user IDs strictly", () => {
    assert.equal(isValidDiscordUserId("123456789012345678"), true);
    assert.equal(isValidDiscordUserId("not-a-snowflake"), false);
    assert.equal(isValidDiscordUserId("12345"), false);
    assert.equal(isValidDiscordUserId(""), false);
    assert.equal(isValidDiscordUserId(null), false);
  });
});

describe("RBAC permissions matrix", () => {
  it("forbids admin from creating/removing admins, deleting anything, or revoking access", () => {
    assert.equal(canPerformAdminAction("admin", "admins.manage"), false);
    assert.equal(canPerformAdminAction("admin", "merchant.delete"), false);
    assert.equal(canPerformAdminAction("admin", "merchant.purge"), false);
    assert.equal(canPerformAdminAction("admin", "merchant.revoke"), false);
    assert.equal(canPerformAdminAction("admin", "reviews.delete"), false);
  });

  it("allows admin to list merchants, grant access, and read orders/payments", () => {
    assert.equal(canPerformAdminAction("admin", "admin.read"), true);
    assert.equal(canPerformAdminAction("admin", "merchant.list"), true);
    assert.equal(canPerformAdminAction("admin", "merchant.grant"), true);
    assert.equal(canPerformAdminAction("admin", "orders.read"), true);
    assert.equal(canPerformAdminAction("admin", "payments.read"), true);
  });

  it("allows super_admin every permission and blocks merchant from every admin action", () => {
    const allPermissions = [
      "admin.read",
      "merchant.list",
      "merchant.grant",
      "merchant.revoke",
      "merchant.delete",
      "merchant.purge",
      "orders.read",
      "payments.read",
      "reviews.moderate",
      "reviews.delete",
      "settings.update",
      "admins.manage",
    ] as const;

    for (const perm of allPermissions) {
      assert.equal(canPerformAdminAction("super_admin", perm), true);
      assert.equal(canPerformAdminAction("merchant", perm), false);
    }
  });
});

describe("Secret redaction in admin merchant responses", () => {
  it("strips API keys, hashes, webhook secrets, inbox addresses, and TOTP fields", () => {
    const secretValues = {
      passwordHash: "$2b$10$secretpasswordhash",
      apiKeyPrefix: "upg_live_abcd",
      apiKeyHash: "sha256_secret_api_key_hash_999",
      webhookSecret: "whsec_very_secret_signing_key_888",
      inboxId: "m-secretinboxaddress12345",
      forwardingConfirmUrl: "https://mail.google.com/mail/vf-secret-token",
      initialApiKeySealed: "sealed:secret:ciphertext",
      totpSecretEnc: "iv:tag:totp_secret_cipher",
      backupHash: "deadbeef_backup_code_hash",
    };

    const doc: MerchantDocument & { _id: ObjectId } = {
      _id: new ObjectId(),
      email: "store@example.com",
      passwordHash: secretValues.passwordHash,
      upiId: "store@fam",
      discordId: "333333333333333333",
      discordUsername: "storeowner",
      businessName: "Demo Store",
      requestReason: "Accepting payments",
      status: "approved",
      requestedAt: "2026-12-01T00:00:00.000Z",
      reviewedAt: "2026-12-01T01:00:00.000Z",
      reviewedBy: "111111111111111111",
      reviewNote: "Approved",
      inboxId: secretValues.inboxId,
      apiKeyPrefix: secretValues.apiKeyPrefix,
      apiKeyHash: secretValues.apiKeyHash,
      webhookUrl: "https://store.example.com/webhook",
      webhookSecret: secretValues.webhookSecret,
      initialApiKeySealed: secretValues.initialApiKeySealed,
      forwardingVerified: true,
      forwardingConfirmUrl: secretValues.forwardingConfirmUrl,
      forwardingConfirmation: {
        code: "12345678",
        receivedAt: "2026-12-01T02:00:00.000Z",
      },
      totp: {
        secretEnc: secretValues.totpSecretEnc,
        enabledAt: new Date("2026-12-01T02:00:00.000Z"),
        failedAttempts: 0,
        lockedUntil: null,
      },
      backupCodes: [secretValues.backupHash],
      mode: "live",
      branding: {
        name: "Demo Store",
        logoUrl: "",
        color: "#ffffff",
      },
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T02:00:00.000Z",
    };

    const view = toSafeAdminMerchantView(doc);
    assert.equal(view.email, "store@example.com");
    assert.equal(view.hasApiKey, true);
    assert.equal(view.hasInbox, true);

    const record = view as unknown as Record<string, unknown>;
    const forbiddenKeys = [
      "passwordHash",
      "apiKeyPrefix",
      "apiKeyHash",
      "webhookSecret",
      "inboxId",
      "forwardingAddress",
      "forwardingConfirmUrl",
      "forwardingConfirmation",
      "initialApiKeySealed",
      "totp",
      "backupCodes",
    ];
    for (const key of forbiddenKeys) {
      assert.equal(Object.prototype.hasOwnProperty.call(record, key), false, `Forbidden key ${key} present`);
    }

    const serialized = JSON.stringify(view);
    for (const secret of Object.values(secretValues)) {
      assert.equal(serialized.includes(secret), false, "Secret value leaked into serialized admin view");
    }
  });
});

describe("Step-up 2FA requirement and merchant A/B isolation", () => {
  it("enforces step-up tokens per merchantId and expires after TTL", async () => {
    const authSecret = randomBytes(32).toString("hex");
    const encKey = randomBytes(32).toString("base64");
    await withTempEnv({ AUTH_SECRET: authSecret, TOTP_ENC_KEY: encKey }, async () => {
      const nowMs = 1_700_000_000_000;
      const disabledCheck = await evaluateStepUpRequirement({
        merchantId: "merchant-a",
        sessionVersion: 1,
        totpEnabled: false,
        stepUpToken: null,
        nowMs,
      });
      assert.deepEqual(disabledCheck, {
        ok: false,
        status: 403,
        error: "2FA_REQUIRED_SETUP",
      });

      const missingToken = await evaluateStepUpRequirement({
        merchantId: "merchant-a",
        sessionVersion: 1,
        totpEnabled: true,
        stepUpToken: null,
        nowMs,
      });
      assert.deepEqual(missingToken, {
        ok: false,
        status: 403,
        error: "STEP_UP_REQUIRED",
      });

      const { token } = await createStepUpToken({
        merchantId: "merchant-a",
        sv: 1,
        nowMs,
      });

      const valid = await evaluateStepUpRequirement({
        merchantId: "merchant-a",
        sessionVersion: 1,
        totpEnabled: true,
        stepUpToken: token,
        nowMs: nowMs + 60_000,
      });
      assert.equal(valid.ok, true);

      // Isolation: Merchant A token cannot satisfy Merchant B.
      const crossMerchant = await evaluateStepUpRequirement({
        merchantId: "merchant-b",
        sessionVersion: 1,
        totpEnabled: true,
        stepUpToken: token,
        nowMs: nowMs + 60_000,
      });
      assert.deepEqual(crossMerchant, {
        ok: false,
        status: 403,
        error: "STEP_UP_REQUIRED",
      });

      // Expiry: after 10 minutes + 1s, step-up is rejected.
      const expired = await evaluateStepUpRequirement({
        merchantId: "merchant-a",
        sessionVersion: 1,
        totpEnabled: true,
        stepUpToken: token,
        nowMs: nowMs + (STEP_UP_TTL_SECONDS + 1) * 1000,
      });
      assert.deepEqual(expired, {
        ok: false,
        status: 403,
        error: "STEP_UP_REQUIRED",
      });
    });
  });
});

describe("Admin API route guard wiring", () => {
  it("enforces server guards and no-store cache headers on every new and restricted route", () => {
    const repoRoot = path.resolve(import.meta.dirname, "..");

    const adminsRoute = readFileSync(path.join(repoRoot, "app/api/admin/admins/route.ts"), "utf8");
    assert.match(adminsRoute, /requireSuperAdmin\(/);
    assert.match(adminsRoute, /requireSuperAdminStepUp\(/);
    assert.match(adminsRoute, /NO_STORE_HEADERS/);

    const adminDeleteRoute = readFileSync(
      path.join(repoRoot, "app/api/admin/admins/[id]/route.ts"),
      "utf8",
    );
    assert.match(adminDeleteRoute, /requireSuperAdminStepUp\(/);
    assert.match(adminDeleteRoute, /isSuperAdminId\(/);
    assert.match(adminDeleteRoute, /NO_STORE_HEADERS/);

    const grantRoute = readFileSync(
      path.join(repoRoot, "app/api/admin/merchants/[id]/grant-access/route.ts"),
      "utf8",
    );
    assert.match(grantRoute, /requireAdminOrSuper\(/);
    assert.match(grantRoute, /NO_STORE_HEADERS/);

    const revokeRoute = readFileSync(
      path.join(repoRoot, "app/api/admin/merchants/[id]/revoke-access/route.ts"),
      "utf8",
    );
    assert.match(revokeRoute, /requireSuperAdminStepUp\(/);
    assert.match(revokeRoute, /NO_STORE_HEADERS/);

    const deleteRestRoute = readFileSync(
      path.join(repoRoot, "app/api/admin/merchants/[id]/route.ts"),
      "utf8",
    );
    assert.match(deleteRestRoute, /requireSuperAdminStepUp\(/);

    const softDeleteRoute = readFileSync(
      path.join(repoRoot, "app/api/admin/merchants/[id]/delete/route.ts"),
      "utf8",
    );
    assert.match(softDeleteRoute, /requireSuperAdminStepUp\(/);

    const purgeRoute = readFileSync(
      path.join(repoRoot, "app/api/admin/merchants/[id]/purge/route.ts"),
      "utf8",
    );
    assert.match(purgeRoute, /requireSuperAdminStepUp\(/);

    const ordersRoute = readFileSync(path.join(repoRoot, "app/api/admin/orders/route.ts"), "utf8");
    assert.match(ordersRoute, /requireAdminOrSuper\(/);
    assert.match(ordersRoute, /NO_STORE_HEADERS/);

    const paymentsRoute = readFileSync(
      path.join(repoRoot, "app/api/admin/payments/route.ts"),
      "utf8",
    );
    assert.match(paymentsRoute, /requireAdminOrSuper\(/);
    assert.match(paymentsRoute, /NO_STORE_HEADERS/);
  });
});
