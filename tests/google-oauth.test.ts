import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import {
  buildGoogleAuthorizeUrl,
  buildGoogleSyntheticEmail,
  computeGooglePkceChallenge,
  createGoogleOAuthCookieValue,
  generateGooglePkceVerifier,
  getGoogleOAuthConfig,
  isGoogleOAuthConfigured,
  isSyntheticOAuthEmail,
  resolveAllowedGoogleReturnTo,
  verifyGoogleIdToken,
  verifyGoogleOAuthCookieValue,
} from "../lib/auth/google.ts";
import {
  createMerchantToken,
  verifyMerchantToken,
} from "../lib/auth/merchant-session.ts";
import { resolveSystemRole } from "../lib/auth/role-core.ts";
import { verifySessionToken } from "../lib/auth/token.ts";
import { ALLOWED_META_KEYS, sanitizeAuditMeta } from "../lib/audit/log-core.ts";

const TEST_AUTH_SECRET = randomBytes(32).toString("base64");

function withTempEnv<T>(
  vars: Record<string, string | undefined>,
  fn: () => Promise<T> | T,
): Promise<T> {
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

describe("Google OIDC config, PKCE & state cookie", () => {
  it("fails closed when GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET is missing", async () => {
    const req = new Request("http://localhost:3000/api/auth/google/start");

    await withTempEnv(
      { GOOGLE_CLIENT_ID: undefined, GOOGLE_CLIENT_SECRET: "secret-only" },
      () => {
        assert.equal(isGoogleOAuthConfigured(), false);
        assert.equal(getGoogleOAuthConfig(req), null);
      },
    );

    await withTempEnv(
      { GOOGLE_CLIENT_ID: "id-only", GOOGLE_CLIENT_SECRET: "   " },
      () => {
        assert.equal(isGoogleOAuthConfigured(), false);
        assert.equal(getGoogleOAuthConfig(req), null);
      },
    );

    await withTempEnv(
      {
        GOOGLE_CLIENT_ID: "google-client-123",
        GOOGLE_CLIENT_SECRET: "google-secret-456",
      },
      () => {
        assert.equal(isGoogleOAuthConfigured(), true);
        const cfg = getGoogleOAuthConfig(req);
        assert.ok(cfg);
        assert.equal(cfg.clientId, "google-client-123");
        assert.equal(cfg.redirectUri, "http://localhost:3000/api/auth/google/callback");
      },
    );
  });

  it("uses RFC 7636 S256 PKCE verifier/challenge and allowlisted returnTo paths only", () => {
    const verifier = generateGooglePkceVerifier();
    assert.ok(verifier.length >= 43);
    const challenge = computeGooglePkceChallenge(verifier);
    const expected = createHash("sha256")
      .update(verifier, "ascii")
      .digest("base64url");
    assert.equal(challenge, expected);

    const authUrl = new URL(
      buildGoogleAuthorizeUrl({
        clientId: "cid-1",
        redirectUri: "https://jh10cpay.online/api/auth/google/callback",
        state: "state-1",
        nonce: "nonce-1",
        codeChallenge: challenge,
      }),
    );
    assert.equal(authUrl.searchParams.get("scope"), "openid email profile");
    assert.equal(authUrl.searchParams.get("code_challenge_method"), "S256");
    assert.equal(authUrl.searchParams.get("code_challenge"), challenge);
    assert.equal(authUrl.searchParams.get("nonce"), "nonce-1");

    // returnTo allowlist rejects external or open-redirect values
    assert.equal(resolveAllowedGoogleReturnTo("/dashboard"), "/dashboard");
    assert.equal(resolveAllowedGoogleReturnTo("/dashboard/settings"), "/dashboard/settings");
    assert.equal(resolveAllowedGoogleReturnTo("https://evil.example"), "/dashboard");
    assert.equal(resolveAllowedGoogleReturnTo("//evil.example"), "/dashboard");
    assert.equal(resolveAllowedGoogleReturnTo("/admin"), "/dashboard");
  });

  it("rejects tampered, wrong-state, or expired OAuth state cookies", async () => {
    await withTempEnv({ AUTH_SECRET: TEST_AUTH_SECRET }, async () => {
      const cookieVal = await createGoogleOAuthCookieValue({
        state: "good-state-123",
        nonce: "good-nonce-123",
        codeVerifier: "verifier-abc",
        mode: "login",
        linkMerchantId: null,
        returnTo: "/dashboard",
        redirectUri: "http://localhost:3000/api/auth/google/callback",
      });

      const ok = await verifyGoogleOAuthCookieValue(cookieVal, "good-state-123");
      assert.ok(ok);
      assert.equal(ok.nonce, "good-nonce-123");
      assert.equal(ok.codeVerifier, "verifier-abc");

      // Wrong state
      assert.equal(await verifyGoogleOAuthCookieValue(cookieVal, "wrong-state"), null);

      // Tampered cookie payload/signature
      const [enc, sig] = cookieVal.split(".");
      assert.equal(
        await verifyGoogleOAuthCookieValue(`${enc.slice(0, -2)}AA.${sig}`, "good-state-123"),
        null,
      );

      // Expired cookie
      const expired = await createGoogleOAuthCookieValue(
        {
          state: "expired-state",
          nonce: "n",
          codeVerifier: "v",
          mode: "login",
          linkMerchantId: null,
          returnTo: "/dashboard",
          redirectUri: "http://localhost:3000/api/auth/google/callback",
        },
        -10,
      );
      assert.equal(await verifyGoogleOAuthCookieValue(expired, "expired-state"), null);
    });
  });
});

describe("Google OIDC id_token verification via jose", () => {
  it("validates signature, iss, aud, exp, nonce, and email_verified === true", async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const jwk = await exportJWK(publicKey);
    jwk.kid = "test-key-1";
    jwk.alg = "RS256";
    jwk.use = "sig";
    const localJwks = createLocalJWKSet({ keys: [jwk] });

    const clientId = "google-client-xyz.apps.googleusercontent.com";
    const expectedNonce = "nonce-secure-123";

    const sign = async (claims: Record<string, unknown>, opts?: { exp?: string | number }) =>
      new SignJWT(claims)
        .setProtectedHeader({ alg: "RS256", kid: "test-key-1" })
        .setIssuedAt()
        .setExpirationTime(opts?.exp ?? "5m")
        .sign(privateKey);

    // Valid token succeeds
    const validJwt = await sign({
      iss: "https://accounts.google.com",
      aud: clientId,
      sub: "110293847561029384756",
      nonce: expectedNonce,
      email: "Founder@Store.com",
      email_verified: true,
      name: "Store Founder",
    });
    const okRes = await verifyGoogleIdToken(validJwt, {
      clientId,
      expectedNonce,
      getKey: localJwks,
    });
    assert.equal(okRes.ok, true);
    if (okRes.ok) {
      assert.equal(okRes.identity.sub, "110293847561029384756");
      assert.equal(okRes.identity.email, "founder@store.com");
      assert.equal(okRes.identity.emailVerified, true);
      assert.equal(okRes.identity.name, "Store Founder");
    }

    // Wrong nonce rejected
    const badNonce = await sign({
      iss: "https://accounts.google.com",
      aud: clientId,
      sub: "sub-1",
      nonce: "other-nonce",
      email: "a@b.com",
      email_verified: true,
    });
    assert.deepEqual(
      await verifyGoogleIdToken(badNonce, { clientId, expectedNonce, getKey: localJwks }),
      { ok: false, code: "nonce_mismatch" },
    );

    // email_verified: false rejected
    const unverified = await sign({
      iss: "https://accounts.google.com",
      aud: clientId,
      sub: "sub-1",
      nonce: expectedNonce,
      email: "a@b.com",
      email_verified: false,
    });
    assert.deepEqual(
      await verifyGoogleIdToken(unverified, { clientId, expectedNonce, getKey: localJwks }),
      { ok: false, code: "email_unverified" },
    );

    // Wrong aud rejected
    const wrongAud = await sign({
      iss: "https://accounts.google.com",
      aud: "someone-elses-client-id",
      sub: "sub-1",
      nonce: expectedNonce,
      email: "a@b.com",
      email_verified: true,
    });
    assert.deepEqual(
      await verifyGoogleIdToken(wrongAud, { clientId, expectedNonce, getKey: localJwks }),
      { ok: false, code: "invalid_id_token" },
    );

    // Wrong iss rejected
    const wrongIss = await sign({
      iss: "https://evil.example.com",
      aud: clientId,
      sub: "sub-1",
      nonce: expectedNonce,
      email: "a@b.com",
      email_verified: true,
    });
    assert.deepEqual(
      await verifyGoogleIdToken(wrongIss, { clientId, expectedNonce, getKey: localJwks }),
      { ok: false, code: "invalid_id_token" },
    );

    // Expired token rejected
    const expiredJwt = await sign(
      {
        iss: "https://accounts.google.com",
        aud: clientId,
        sub: "sub-1",
        nonce: expectedNonce,
        email: "a@b.com",
        email_verified: true,
      },
      { exp: Math.floor(Date.now() / 1000) - 120 },
    );
    assert.deepEqual(
      await verifyGoogleIdToken(expiredJwt, { clientId, expectedNonce, getKey: localJwks }),
      { ok: false, code: "invalid_id_token" },
    );
  });
});

describe("Google identity isolation, merchant tokens & audit/UI safeguards", () => {
  it("isolates Google identity via googleSub + synthetic email and never grants admin role", async () => {
    const emailA = buildGoogleSyntheticEmail("sub-alpha");
    const emailB = buildGoogleSyntheticEmail("sub-beta");
    assert.notEqual(emailA, emailB);
    assert.equal(isSyntheticOAuthEmail(emailA), true);
    assert.equal(isSyntheticOAuthEmail("owner@store.com"), false);

    // Google merchant has no Discord ID -> always resolves to "merchant", never admin/super_admin
    assert.equal(resolveSystemRole({ discordId: null, isDbAdmin: true }), "merchant");

    // Merchant session token cannot pass Discord session verification
    await withTempEnv({ AUTH_SECRET: TEST_AUTH_SECRET }, async () => {
      const mToken = await createMerchantToken("507f1f77bcf86cd799439011", emailA, 1);
      const decodedMerchant = await verifyMerchantToken(mToken);
      assert.ok(decodedMerchant);
      assert.equal(decodedMerchant.merchantId, "507f1f77bcf86cd799439011");
      assert.equal(await verifySessionToken(mToken), null);
    });
  });

  it("keeps tokens, codes, state, and client secrets out of Google OAuth routes and audit meta", () => {
    const startSrc = readFileSync(
      path.resolve(process.cwd(), "app/api/auth/google/start/route.ts"),
      "utf8",
    );
    const cbSrc = readFileSync(
      path.resolve(process.cwd(), "app/api/auth/google/callback/route.ts"),
      "utf8",
    );

    assert.equal(startSrc.includes("console.log"), false);
    assert.equal(cbSrc.includes("console.log"), false);
    assert.equal(cbSrc.includes("findMerchantByEmail"), false);
    assert.equal(cbSrc.includes("createSessionToken"), false);
    assert.equal(cbSrc.includes("SESSION_COOKIE_NAME"), false);
    assert.equal(cbSrc.includes("findMerchantByGoogleSub"), true);
    assert.equal(cbSrc.includes("MERCHANT_COOKIE_NAME"), true);
    assert.equal(startSrc.includes("evaluateStepUpRequirement"), true);

    const linkedRouteSrc = readFileSync(
      path.resolve(process.cwd(), "app/api/dashboard/connected-accounts/google/route.ts"),
      "utf8",
    );
    assert.equal(linkedRouteSrc.includes("requireStepUp"), true);
    assert.equal(linkedRouteSrc.includes("unlinkGoogleIdentityFromMerchant"), true);

    assert.equal(ALLOWED_META_KEYS.has("method"), true);
    assert.equal(ALLOWED_META_KEYS.has("provider"), true);

    const safeMeta = sanitizeAuditMeta({
      method: "google",
      provider: "google",
      id_token: "eyJhbGciOiJSUzI1NiJ9.secret",
      codeVerifier: "pkce-secret",
      state: "state-secret",
      code: "auth-code",
    });
    assert.deepEqual(safeMeta, { method: "google", provider: "google" });
  });
});
