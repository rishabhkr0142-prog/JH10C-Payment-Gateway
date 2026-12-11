# JH10CPAY.ONLINE — multi-merchant UPI payment gateway

A Next.js 15 app with two halves:

1. **A landing page + admin CMS** — settings editor, verified merchant review moderation, and Discord OAuth2 auth.
2. **A payment gateway for merchants** — merchant accounts, API keys, and (in later
   stages) UPI payment matching from forwarded receipt emails.

- **Next.js 15 (App Router) + TypeScript + Tailwind v4**
- **MongoDB** via the official driver (no ODM)
- **Vercel**-ready: ISR (60s) + on-demand `revalidatePath` on every admin save
- Monochrome, mobile-first

> **Build status — Stage 1 of 5.** Merchant auth, database collections/indexes, and
> the merchant dashboard are implemented. Order creation, email parsing, payment
> matching and webhooks are **not built yet**. Anything marked **UNTESTED** below is
> genuinely untested — do not treat it as working.

---

## ⚠️ Honest limitations (read this first)

- **Not an official FamPay product.** This is an independent tool. It is not
  affiliated with, endorsed by, or supported by FamPay, NPCI, or any bank.
- **Not bank-grade.** Payment confirmation will rely on forwarded receipt emails and
  DKIM signatures. Forwarding can be delayed, filtered, or broken. Always reconcile
  against your own FamPay statement.
- **The email parser does not exist yet.** Stage 3 builds it. Until then, no real
  payment can be matched, and no claim is made that any FamPay email format parses.
- **Stage 1 monetary figures are zero.** The dashboard revenue tiles read real
  aggregation queries over the `orders` collection, which nothing writes to yet.

---

## 1. File tree

New in Stage 1: everything under `merchant`, plus `lib/models/{merchants,payments,audit}.ts`,
`lib/db-index-specs.ts`, `lib/money.ts`, `lib/rate-limit*.ts`, `scripts/ensure-indexes.ts`.

```
.
├── middleware.ts                   Edge gate: /admin → Discord owner role, /dashboard → Discord or merchant cookie
├── app/
│   ├── layout.tsx                  Root layout: fonts, header, footer, metadata
│   ├── page.tsx                    Landing page (ISR 60s) + JSON-LD + disclaimer band
│   ├── docs/page.tsx               API docs & current Stage 1 / Stage 2–4 status
│   ├── designs/page.tsx            Design studio gallery (5 themes)
│   ├── globals.css                 Design tokens, card/reveal/CTA utilities
│   │
│   ├── login/page.tsx              /login — Discord OAuth2 sign-in (buyers + owners)
│   ├── merchant-login/page.tsx     /merchant-login — merchants (separate cookie)
│   ├── signup/page.tsx             /signup — merchant registration
│   ├── dashboard/
│   │   ├── layout.tsx              Dashboard shell (merchant console or Discord buyer view)
│   │   └── page.tsx                Merchant or Discord buyer overview
│   ├── pay/[orderId]/page.tsx      /pay/[orderId]  (Stage 2 placeholder)
│   │
│   ├── terms|privacy|refunds/page.tsx   Legal pages
│   │
│   ├── admin/
│   │   ├── layout.tsx              Protected shell (owner role guard runs here too)
│   │   ├── page.tsx                Overview: counts + quick links
│   │   ├── settings/page.tsx       Site settings editor
│   │   └── reviews/page.tsx        Merchant reviews moderation (approve / reject / delete)
│   │
│   └── api/
│       ├── site/route.ts           GET public settings + real stats + approved reviews
│       ├── orders/route.ts         Stage 2 scaffold (501)
│       ├── orders/[orderId]/verify/route.ts   Stage 4 scaffold (501)
│       ├── auth/
│       │   ├── discord/route.ts          GET starts Discord OAuth2 (identify scope)
│       │   ├── discord/callback/route.ts GET verifies state, exchanges code, sets session cookie
│       │   ├── logout/route.ts           POST clears Discord session cookie
│       │   └── session/route.ts          GET current Discord viewer (no secrets)
│       ├── admin/…                 logout, settings, reviews (login returns 410)
│       └── merchant/
│           ├── signup/route.ts     POST create merchant, returns API key ONCE
│           ├── login/route.ts      POST sign in (bcrypt + rate limited)
│           ├── logout/route.ts     POST clear merchant cookie
│           ├── api-key/route.ts    POST rotate API key
│           ├── reviews/route.ts    GET eligibility / POST submit review (requires >=1 paid order)
│           └── settings/route.ts   PATCH webhook URL
│
├── components/
│   ├── layout/{site-header,site-footer}.tsx
│   ├── sections/{hero,stats-strip,how-it-works,
│   │             disclaimer-note,features-grid,testimonials,
│   │             faq-accordion,faq-section,support-section}.tsx
│   ├── auth/provider-buttons.tsx   "Continue with Discord" button
│   ├── merchant/
│   │   ├── auth-shell.tsx          Shared chrome for /signup + /merchant-login
│   │   ├── signup-form.tsx         Two-step: submit → one-time secrets → dashboard
│   │   ├── login-form.tsx          Merchant sign-in
│   │   ├── merchant-nav.tsx        Dashboard tab bar + sign out
│   │   ├── stat-tile.tsx           Numeric tile
│   │   ├── credentials-panel.tsx   API key prefix + rotate
│   │   ├── forwarding-panel.tsx    inboxId@domain + status + Gmail steps
│   │   ├── webhook-panel.tsx       Webhook URL + signing secret
│   │   ├── api-key-reveal.tsx      One-time secret display
│   │   ├── copy-button.tsx         Clipboard with legacy fallback
│   │   └── review-panel.tsx        Merchant review submission (requires >=1 paid order)
│   ├── admin/{admin-nav,logout-button,form-controls,
│   │          settings-form,reviews-moderator}.tsx
│   ├── legal/legal-page.tsx
│   └── ui/{button,badge,section,reveal,logo,icons,skip-link}.tsx
│
├── lib/
│   ├── db.ts                       Cached Mongo client + COLLECTIONS
│   ├── db-index-specs.ts           EVERY index, as data (used by the script)
│   ├── data.ts                     Server data access (React cache)
│   ├── money.ts                    Integer-paise parsing/formatting (string math)
│   ├── rate-limit.ts               Mongo fixed-window limiter
│   ├── rate-limit-policy.ts        Thresholds in one place
│   ├── validation.ts               Settings & review validation
│   ├── validation-gateway.ts       Merchant signup/login/branding/webhook
│   ├── logging.ts                  Structured log + public error mapping
│   ├── revalidate.ts               revalidatePath helpers
│   ├── models/
│   │   ├── users.ts                Discord-authenticated user upserts (`users` collection)
│   │   ├── reviews.ts              Verified merchant reviews (`reviews` collection)
│   │   ├── siteSettings.ts
│   │   ├── gateway-types.ts        Merchant/Payment/Order/Audit/Webhook documents
│   │   ├── merchants.ts            Merchant CRUD + secret-stripping view
│   │   ├── payments.ts             Inbound UPI credits (written in Stage 3)
│   │   ├── orders.ts               Multi-merchant orders + revenue aggregation
│   │   └── audit.ts                Fire-and-forget audit log
│   │
│   └── auth/
│       ├── token.ts                Edge-safe HMAC Discord session + OWNER_DISCORD_IDS role check
│       ├── session.ts              Node OAuth state signing + constant-time verify
│       ├── guard.ts                getAuthSession / requireAuthSession / requireAdminSession
│       ├── api-guard.ts            Admin route auth (role=admin) + CSRF origin check
│       ├── merchant-session.ts     Edge-safe HMAC MERCHANT session (separate)
│       ├── merchant-guard.ts       Server guard for /dashboard
│       ├── gateway-crypto.ts       API keys, hashing, inbox ids, webhook secrets
│       ├── gateway-guard.ts        Bearer-key + cookie + origin guards
│       ├── client.ts               Client session fetcher + loginHref + merchantLoginHref
│       └── providers.tsx           OAuth provider registry (Discord enabled)
│
├── scripts/
│   ├── seed.ts                     Honest defaults bootstrap (npm run seed)
│   ├── cleanup-fake-data.ts        Interactive cleanup of old fake data (npm run cleanup:fake)
│   └── ensure-indexes.ts           Creates every index (npm run db:indexes)
├── .env.example                    Every env var, documented
├── next.config.ts                  Security headers
├── postcss.config.mjs              Tailwind v4
└── tsconfig.json
```

---

## 2. Database schema

### `merchants` (new in Stage 1)

| Field | Type | Notes |
| --- | --- | --- |
| `email` | string | **unique index**, lowercased |
| `passwordHash` | string | bcrypt, cost 12. Never leaves the server. |
| `upiId` | string | Merchant's FamPay VPA, e.g. `9876543210@fam` |
| `inboxId` | string | **unique index**, e.g. `m_d8d2525d` |
| `apiKeyPrefix` | string | First 12 chars, safe to display |
| `apiKeyHash` | string | SHA-256 hex of the full key. The key is never stored. |
| `webhookUrl` | string | https only, may be empty |
| `webhookSecret` | string | 32-byte hex, next to the API key on the dashboard |
| `forwardingVerified` | boolean | Set by Stage 3 when a confirmation email arrives |
| `forwardingConfirmUrl` | string | Gmail confirmation link captured in Stage 3 |
| `mode` | `"test" \| "live"` | Every merchant starts in `test` |
| `branding` | `{ name, logoUrl, color }` | `color` restricted to `#rrggbb` |
| `createdAt` / `updatedAt` | ISO string | Managed by the model layer |

### `payments` (collection + indexes now; writes start in Stage 3)

| Field | Notes |
| --- | --- |
| `merchantId`, `utr` | **unique compound index** — a UTR can only be recorded once per merchant |
| `amountPaise` | Integer paise |
| `payerUpi`, `txnId`, `paidAt`, `receivedAt` | Parsed from the receipt email |
| `dkimPass`, `dkimDomain` | Signature verdict; `dkimPass: false` never auto-approves |
| `status` | `unverified` → `unclaimed` → `claimed` |
| `claimedByOrderId` | Set exactly once, atomically, in Stage 4 |
| `source` | `"email"` or `"test"` |

### `orders` (replaced with the multi-merchant shape)

| Field | Notes |
| --- | --- |
| `merchantId` + `externalOrderId` | **unique compound index** (partial — see note below) |
| `amountPaise` | What the payer must send, including unique-amount padding |
| `baseAmountPaise` | Merchant-requested amount before padding |
| `amountLock` | 1–99 paise padding, `null` when unused |
| `status` | `pending` → `paid` \| `expired` |
| `utr` | **unique per merchant**, partial index |
| `metadata`, `testMode`, `expiresAt`, timestamps | As named |

### `auditLogs`, `webhookDeliveries`, `rateLimits`

- `auditLogs` — `{ actor, action, merchantId, details, ip, createdAt }`, indexed by
  `createdAt` and `(merchantId, createdAt)`.
- `webhookDeliveries` — `{ merchantId, orderId, eventId, url, attempt, status,
  responseCode, error, nextRetryAt }`, indexed by `(status, nextRetryAt)`.
- `rateLimits` — `{ key (unique), count, windowStart, expireAt (TTL) }`. Mongo
  deletes documents automatically when `expireAt` passes.

### Index notes that matter

1. **`orders.utr` is a PARTIAL index, not `sparse`.** A compound sparse index still
   indexes a document if *any* field exists — and `merchantId` always exists — so
   every unpaid order would be indexed with `utr: null` and the second one would
   throw a duplicate-key error. The partial filter only indexes documents that
   actually carry a string `utr`.
2. **`orders.amountLock` is partial too**, limited to `status: "pending"`. Paid or
   expired orders drop out of the index, so the same paise value is reusable.
3. **`orders.externalOrderId` is partial** so that documents left over from the old
   single-store schema (no `merchantId`) don't collide with each other.

All three are verified with real inserts — see the test plan in section 8.

---

## 3. Environment variables

Copy `.env.example` → `.env.local` for local dev. Add the same keys in
**Vercel → Project → Settings → Environment Variables** (Production + Preview).

| Variable | Required | Stage | Purpose |
| --- | --- | --- | --- |
| `MONGODB_URI` | **yes** | 1 | Atlas SRV connection string (URL-encode the password) |
| `MONGODB_DB` | no | 1 | Database name, defaults to `jh10c` |
| `NEXT_PUBLIC_SITE_URL` | **yes** | 1 | Canonical origin for metadata/OG/sitemap |
| `DISCORD_CLIENT_ID` | **yes** | 1 | Discord Application OAuth2 Client ID |
| `DISCORD_CLIENT_SECRET` | **yes** | 1 | Discord Application OAuth2 Client Secret |
| `DISCORD_REDIRECT_URI` | **yes** | 1 | Discord OAuth2 callback URL (e.g. `http://localhost:3000/api/auth/discord/callback`) |
| `OWNER_DISCORD_IDS` | **yes** | 1 | Comma-separated Discord user IDs granted `admin` role for `/admin` |
| `GOOGLE_CLIENT_ID` | no | 1 | Google OAuth2 / OIDC Client ID for merchant `"Continue with Google"` login (hidden if unset) |
| `GOOGLE_CLIENT_SECRET` | no | 1 | Google OAuth2 / OIDC Client Secret for server-side PKCE code exchange |
| `AUTH_SECRET` | **yes** | 1 | Signs the Discord session, OAuth state, and merchant cookies (32-byte base64) |
| `INBOUND_DOMAIN` | no | 1 | Suffix for `<inboxId>@<INBOUND_DOMAIN>`; defaults to `inbound.localhost` |
| `INBOUND_WEBHOOK_SECRET` | no | 3 | Shared secret the inbound-email provider must present |
| `CRON_SECRET` | no | 4 | `Authorization: Bearer` value for the cron endpoint |
| `ENABLE_TIMING_LOGS` | no | — | Set to `1` temporarily to log server step timings (zero secrets/IDs) |

> **Vercel Function Region (keep near MongoDB):** `vercel.json` does not pin a region by default (`iad1` US East). To reduce DB round-trip latency from Vercel Serverless Functions, you can pin `regions` in `vercel.json` (JSON does not allow `//` comments, so enable cleanly when ready):
> ```jsonc
> // "regions": ["sin1"]  // Singapore, or ["bom1"] Mumbai — pick the region nearest your MongoDB host
> ```

Generate secrets:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

> `AUTH_SECRET` signs both cookie types, but the two sessions are otherwise fully
> separate: different cookie names (`jh10c_session` vs `upg_merchant`), different
> payloads, independent verification paths. One can never become the other.

---

## 4. Run locally

```bash
# 1. install
npm install

# 2. configure
cp .env.example .env.local      # then edit values
#   minimum: MONGODB_URI, DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, DISCORD_REDIRECT_URI, OWNER_DISCORD_IDS, AUTH_SECRET

# 3. seed sample store content (idempotent)
npm run seed

# 4. create every database index (idempotent)
npm run db:indexes

# 5. dev server
npm run dev                     # http://localhost:3000
```

- Homepage: `http://localhost:3000`
- API docs: `http://localhost:3000/docs`
- Sign in (Discord): `http://localhost:3000/login`
- Admin panel: `http://localhost:3000/admin`
- Admin reviews: `http://localhost:3000/admin/reviews`
- **Merchant sign-up: `http://localhost:3000/signup`**
- **Merchant sign-in: `http://localhost:3000/merchant-login`**
- **Merchant dashboard: `http://localhost:3000/dashboard`**

> `npm run seed` and `npm run db:indexes` use Node 20+'s native TypeScript support —
> no `tsx` install. Node prints a `MODULE_TYPELESS_PACKAGE_JSON` warning because
> `package.json` has no `"type": "module"`. It is harmless.

Useful checks:

```bash
npm run typecheck
npm run build && npm start      # production build locally
```

---

## 5. Deploy to Vercel + MongoDB Atlas

1. Create a free **M0** cluster at <https://cloud.mongodb.com>.
2. **Database Access** → add a user with *Read and write to any database*.
   Use a password with no `@ : / ?` characters, or URL-encode it.
3. **Network Access** → add `0.0.0.0/0` (Vercel functions have no fixed IPs).
4. **Connect → Drivers** → copy the `mongodb+srv://…` string.
5. Import the repo in Vercel, framework preset **Next.js**.
6. Add every variable from section 3. Set `NEXT_PUBLIC_SITE_URL` to your domain.
7. Deploy.
8. Seed + index the production database once, locally:

   ```bash
   npm run seed      # reads .env.production.local
   npm run db:indexes
   ```

   Both are idempotent. The seed never touches live counters.

---

## 6. Security model

### Two independent gates

| Route | Cookie | Redirect on failure |
| --- | --- | --- |
| `/admin/*` | `jh10c_session` (`role === "admin"`, HMAC, 8 h) | `/login?next=…` (or `/login?error=forbidden`) |
| `/dashboard/*` | `upg_merchant` (HMAC, 7 d) or `jh10c_session` (HMAC, 8 h) | `/login?next=…` |

Both are checked in `middleware.ts` at the edge (hard 307 before render) **and** again
on the server in the layout. The merchant path additionally re-loads the merchant row,
so a deleted merchant loses access immediately despite a valid cookie.

An admin session does not open `/dashboard`, and a merchant session does not open
`/admin`. Signed-in merchants hitting `/signup` or `/merchant-login` are bounced to
`/dashboard`.

### Credentials

- **Passwords**: bcrypt, cost 12.
- **API keys**: `upg_test_…` / `upg_live_…`, 192 bits of CSPRNG entropy. Only a
  SHA-256 hash and a 12-character prefix are stored. The full key is returned
  **exactly once**, at signup or on rotation. Comparison uses `timingSafeEqual`.
- **Webhook secret**: 32 random bytes, hex.
- Nothing secret is ever logged or included in a public response. `toMerchantView()`
  is the only function that produces a merchant object for the browser.

### Other defences

- Every mutation checks `Origin` against `Host` (CSRF).
- Login and signup are rate limited **per IP and per email** (Mongo-backed
  fixed window). Email + password failures are indistinguishable: an unknown email
  still runs a bcrypt comparison against a dummy hash, so response timing does not
  reveal whether an account exists.
- The rate limiter fails **open** if Mongo is unreachable — a deliberate trade-off
  (the site stays up; auth still applies).
- `upiId` is typed out of `PublicSettings`, so no public route can return it.
- Security headers in `next.config.ts` are unchanged.

> **Known gap, fixed in Stage 4:** webhook URLs are validated as `https://` today.
> DNS resolution and private-range blocking (SSRF) are not implemented yet, because
> nothing is delivered to those URLs until Stage 4.

---

## 7. Stage plan

| Stage | Scope | Status |
| --- | --- | --- |
| **1** | Merchant auth, collections + indexes, signup/login/dashboard | **done** |
| 2 | `POST /api/v1/orders`, unique-amount mode, `/pay/[orderId]` checkout | not started |
| 3 | Inbound email adapter, DKIM check, UTR extraction | not started |
| 4 | Atomic claim, webhooks, retries, cron, SSRF hardening | not started |
| 5 | Branding editor, docs page, unclaimed-payment UI | not started |

The `orders` collection is shared with the storefront stats strip, which counts
documents in it — so the landing-page numbers keep working exactly as before.

---

## 8. Stage 1 test plan

Run these against a local dev server (`npm run dev`) with a real or in-memory Mongo.
Anything not listed here is **UNTESTED**.

### Auth and routing

| # | Action | Expected |
| --- | --- | --- |
| 1 | Open `/dashboard` while signed out | 307 → `/login?next=%2Fdashboard` |
| 2 | Open `/admin` while signed out | 307 → `/login?next=%2Fadmin` |
| 3 | Sign in as normal Discord user, then open `/admin` | Redirected to `/login?error=forbidden` |
| 4 | Sign up at `/signup` | API key + webhook secret shown once; forwarding address visible |
| 5 | Reload the dashboard | Full API key is gone; only the 12-char prefix remains |
| 6 | Sign up again with the same email | Vague 409, no confirmation that the account exists |
| 7 | Log in with a wrong password vs. an unknown email | Identical `401 Invalid email or password.` |
| 8 | 6 wrong logins for one email | 6th returns `429` with `Retry-After` |
| 9 | Rotate the API key | New key shown once; the old key stops working immediately |
| 10 | Save `http://…` as the webhook URL | `400` — https only |
| 11 | Sign out, then open `/dashboard` | Redirected again |

### Database indexes (verified with real inserts)

| # | Insert | Expected |
| --- | --- | --- |
| 12 | Two legacy order docs without `merchantId` | Both insert (partial index skips them) |
| 13 | Two pending orders with `utr: null`, same merchant | Both insert |
| 14 | Same `utr` twice for one merchant | Second rejected, `E11000` |
| 15 | Same `utr` for two different merchants | Both insert |
| 16 | Same `amountLock` twice while `pending` | Second rejected |
| 17 | Same `amountLock` where one order is `paid` | Allowed |
| 18 | 6 login attempts in one window against limit 5 | 5 allowed, 6th blocked |
| 19 | Cross a window boundary with the same key | No duplicate-key error; count resets to 1 |
| 20 | 10 concurrent hits in one window | Count is exactly 10 (no lost updates) |

### Stage 1 deliberately does NOT cover

These are in the required test list but **cannot pass yet** — the code does not exist:

- **Wrong UTR** / **duplicate UTR** / **underpaid amount** — Stage 4 (no verifier, and
  `POST /api/orders/[orderId]/verify` still returns 501).
- **Expired order** — Stage 2 (nothing creates orders, so nothing expires).
- **Double-click verify** — Stage 4 (atomic claim not implemented).
- **Two simultaneous orders in unique-amount mode** — Stage 2. The *index* that makes
  it safe (partial unique on `amountLock` pending only) is already in place and was
  tested as rows 16–17 above.

---

## 9. Design notes

- **Palette**: `#000` canvas, `#fff` ink, greys `#a1a1a1` / `#666`, borders `#222` / `#333`.
  No colour anywhere, including the animated CTA border. Merchant surfaces reuse the
  same tokens, so the gateway looks like the same product.
- **Type**: Geist Sans for prose, Geist Mono for labels, badges, keys and numbers.
- **Money**: integer paise everywhere. `lib/money.ts` parses rupee strings with
  integer arithmetic — never `parseFloat`, so `0.1 + 0.2` can never become a money bug.
- **Accessibility**: skip link, semantic landmarks, labelled sections, visible focus
  rings, `aria-expanded` accordion, 44 px touch targets, `aria-live` on async state.
- **Mobile-first**: layouts verified from 360 px up.
