import { BRAND } from "../brand.ts";

/**
 * Pure merchant setup guide helpers: base URL resolution, onboarding progress
 * calculation, API code snippets, and secret-free AI integration/deploy prompts.
 *
 * Security invariants:
 * - Kept free of `"server-only"` and DB imports so Node unit tests can validate
 *   every prompt and state transition offline.
 * - Never embeds real API keys, webhook secrets, encryption keys, or merchant
 *   inbound addresses in generated prompts.
 */

export interface MerchantSetupProgressInput {
  upiId?: string | null;
  hasApiKey?: boolean;
  inboxId?: string | null;
  totpEnabled?: boolean;
  paidOrdersCount?: number;
}

export interface MerchantSetupProgress {
  hasUpiId: boolean;
  hasApiKey: boolean;
  hasInboxAddress: boolean;
  hasTotpEnabled: boolean;
  hasPaidOrder: boolean;
  step1Done: boolean;
  step2Done: boolean;
  step3Done: boolean;
  completedChecklistCount: number;
  totalChecklistCount: number;
}

export function resolvePublicBaseUrl(options?: {
  envSiteUrl?: string | null;
  forwardedProto?: string | null;
  host?: string | null;
}): string {
  const configured = (options?.envSiteUrl ?? "").trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, "");
  }

  const host = (options?.host ?? "").trim();
  if (host) {
    const rawProto = (options?.forwardedProto ?? "").split(",")[0]?.trim().toLowerCase();
    const proto =
      rawProto === "http" || rawProto === "https"
        ? rawProto
        : host.startsWith("localhost") || host.startsWith("127.0.0.1")
          ? "http"
          : "https";
    return `${proto}://${host}`.replace(/\/+$/, "");
  }

  return "http://localhost:3000";
}

export function computeSetupProgress(input: MerchantSetupProgressInput): MerchantSetupProgress {
  const hasUpiId = Boolean(input.upiId && input.upiId.trim().length > 0);
  const hasApiKey = Boolean(input.hasApiKey);
  const hasInboxAddress = Boolean(input.inboxId && input.inboxId.trim().length > 0);
  const hasTotpEnabled = Boolean(input.totpEnabled);
  const hasPaidOrder = (input.paidOrdersCount ?? 0) > 0;

  const step1Done = hasUpiId && hasApiKey && hasTotpEnabled;
  const step2Done = hasInboxAddress;
  const step3Done = hasPaidOrder;

  const checks = [hasUpiId, hasApiKey, hasInboxAddress, hasTotpEnabled, hasPaidOrder];
  const completedChecklistCount = checks.filter(Boolean).length;

  return {
    hasUpiId,
    hasApiKey,
    hasInboxAddress,
    hasTotpEnabled,
    hasPaidOrder,
    step1Done,
    step2Done,
    step3Done,
    completedChecklistCount,
    totalChecklistCount: checks.length,
  };
}

export interface IntegrationSnippets {
  nodeNext: string;
  htmlPopup: string;
  reactPopup: string;
  php: string;
  python: string;
}

export function buildIntegrationSnippets(baseUrl: string): IntegrationSnippets {
  const cleanBase = resolvePublicBaseUrl({ envSiteUrl: baseUrl });

  const nodeNext = `// Server-only helper (Next.js App Router / Node 18+)
const BASE_URL = process.env.UPI_PAYGATE_BASE_URL || "${cleanBase}";
const API_KEY = process.env.UPI_PAYGATE_API_KEY!; // PASTE_YOUR_API_KEY in .env

export async function createGatewayOrder(input: {
  amountPaise: number; // integer paise only (Rs 1 = 100, Rs 300 = 30000; range 100..10000000)
  externalOrderId: string; // 1-64 chars [A-Za-z0-9_-]
  description?: string; // optional plain-text summary shown to buyer (max 140 chars)
  items?: Array<{
    name: string;
    category?: string;
    quantity: number;
    unitAmountPaise: number;
  }>;
  returnUrl?: string;
  customerNote?: string;
}) {
  const res = await fetch(\`\${BASE_URL}/api/orders\`, {
    method: "POST",
    headers: {
      "Authorization": \`Bearer \${API_KEY}\`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(input),
    cache: "no-store",
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || \`Order creation failed (\${res.status})\`);
  return data as {
    orderId: string;
    externalOrderId: string;
    amountPaise: number;
    status: "pending" | "paid" | "expired";
    expiresAt: string;
    checkoutUrl: string;
  };
}

export async function getGatewayOrderStatus(orderId: string) {
  const res = await fetch(\`\${BASE_URL}/api/orders/\${encodeURIComponent(orderId)}\`, {
    headers: { "Authorization": \`Bearer \${API_KEY}\` },
    cache: "no-store",
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || \`Order lookup failed (\${res.status})\`);
  return data as {
    orderId: string;
    externalOrderId: string;
    amountPaise: number;
    status: "pending" | "paid" | "expired";
    expiresAt: string;
    paidAt: string | null;
    utr?: string | null; // present only when status === "paid"
  };
}`;

  const php = `<?php
// Server-side PHP helper (cURL) — keep UPI_PAYGATE_API_KEY strictly in server env
$baseUrl = getenv('UPI_PAYGATE_BASE_URL') ?: '${cleanBase}';
$apiKey  = getenv('UPI_PAYGATE_API_KEY'); // PASTE_YOUR_API_KEY

function createGatewayOrder(string $baseUrl, string $apiKey, array $payload): array {
    // $payload['amountPaise'] must be integer paise (Rs 300 = 30000; min 100, max 10000000)
    $ch = curl_init($baseUrl . '/api/orders');
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => [
            'Authorization: Bearer ' . $apiKey,
            'Content-Type: application/json',
        ],
        CURLOPT_POSTFIELDS => json_encode($payload, JSON_THROW_ON_ERROR),
        CURLOPT_TIMEOUT => 15,
    ]);
    $raw = curl_exec($ch);
    $status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    $data = json_decode($raw ?: '{}', true);
    if ($status < 200 || $status >= 300) {
        throw new RuntimeException($data['error'] ?? ('Order error HTTP ' . $status));
    }
    return $data; // contains orderId, checkoutUrl, expiresAt, status, amountPaise
}

function getGatewayOrderStatus(string $baseUrl, string $apiKey, string $orderId): array {
    $ch = curl_init($baseUrl . '/api/orders/' . rawurlencode($orderId));
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $apiKey],
        CURLOPT_TIMEOUT => 15,
    ]);
    $raw = curl_exec($ch);
    $status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    $data = json_decode($raw ?: '{}', true);
    if ($status !== 200) {
        throw new RuntimeException($data['error'] ?? ('Lookup error HTTP ' . $status));
    }
    return $data; // verify status === 'paid' AND amountPaise === expectedAmountPaise
}`;

  const python = `# Server-side Python helper (requests) — keep API key strictly in server env
import os
import requests

BASE_URL = os.environ.get("UPI_PAYGATE_BASE_URL", "${cleanBase}").rstrip("/")
API_KEY = os.environ["UPI_PAYGATE_API_KEY"]  # PASTE_YOUR_API_KEY

def create_gateway_order(amount_paise: int, external_order_id: str, return_url: str | None = None):
    payload = {
        "amountPaise": int(amount_paise),  # integer paise only: Rs 1 = 100, Rs 300 = 30000 (100..10000000)
        "externalOrderId": external_order_id,  # 1-64 chars [A-Za-z0-9_-]
    }
    if return_url:
        payload["returnUrl"] = return_url

    resp = requests.post(
        f"{BASE_URL}/api/orders",
        headers={
            "Authorization": f"Bearer {API_KEY}",
            "Content-Type": "application/json",
        },
        json=payload,
        timeout=15,
    )
    data = resp.json()
    if not resp.ok:
        raise RuntimeError(data.get("error", f"Order creation failed ({resp.status_code})"))
    return data  # includes orderId, checkoutUrl, status, expiresAt, amountPaise

def get_gateway_order_status(order_id: str):
    resp = requests.get(
        f"{BASE_URL}/api/orders/{order_id}",
        headers={"Authorization": f"Bearer {API_KEY}"},
        timeout=15,
    )
    data = resp.json()
    if not resp.ok:
        raise RuntimeError(data.get("error", f"Order lookup failed ({resp.status_code})"))
    return data  # verify status == "paid" and amountPaise matches expectedAmountPaise`;

  const htmlPopup = `<!-- Include once on your checkout page -->
<script src="${cleanBase}/checkout.js" defer></script>

<!-- Customer-visible order summary (never show internal field names or debug values) -->
<section aria-label="Order summary">
  <h2>Order Summary</h2>
  <ul>
    <li>Pro Plan × 1 — Rs 300.00</li>
  </ul>
  <p><strong>Total: Rs 300.00</strong></p>
</section>

<button id="pay-btn" type="button" disabled aria-disabled="true">Pay Now</button>

<div>
  <input id="consent-terms" type="checkbox" />
  <label for="consent-terms">
    I agree to the <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>
  </label>
</div>
<div>
  <input id="consent-exact" type="checkbox" />
  <label for="consent-exact">
    I understand I must pay the exact amount shown; a different amount will not be matched
  </label>
</div>

<script>
  const payBtn = document.getElementById("pay-btn");
  const termsBox = document.getElementById("consent-terms");
  const exactBox = document.getElementById("consent-exact");

  function syncPayButton() {
    const ready = Boolean(termsBox.checked && exactBox.checked);
    payBtn.disabled = !ready;
    payBtn.setAttribute("aria-disabled", String(!ready));
  }

  termsBox.addEventListener("change", syncPayButton);
  exactBox.addEventListener("change", syncPayButton);
  syncPayButton();

  payBtn.addEventListener("click", async function () {
    if (!termsBox.checked || !exactBox.checked) return;

    // 1. Send both consent flags; your backend verifies consent, stores consentAt,
    // computes Rs 300 = 30000 on the server, and sends description + items to POST /api/orders.
    const orderRes = await fetch("/create-order", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        productId: "pro_plan",
        acceptedTerms: termsBox.checked,
        acceptedExactAmount: exactBox.checked
      })
    });
    const order = await orderRes.json(); // { orderId, checkoutUrl }
    if (!orderRes.ok) return;

    // 2. Open Razorpay-style popup on desktop (full-page redirect automatically on mobile)
    window.JH10CPay.open({
      orderId: order.orderId,
      checkoutUrl: order.checkoutUrl,
      onSuccess: async function (result) {
        // UI HINT ONLY: confirm on your server (GET /api/orders/:orderId) before fulfilling
        const confirmRes = await fetch("/confirm-order?orderId=" + encodeURIComponent(result.orderId));
        const confirmData = await confirmRes.json();
        if (confirmData.paid) window.location.assign("/thank-you");
      },
      onClose: function () {
        console.log("Checkout closed by user");
      },
      onFailure: function (err) {
        console.warn("Checkout not completed:", err && err.reason);
      }
    });
  });
</script>`;

  const reactPopup = `"use client";
import Script from "next/script";

declare global {
  interface Window {
    JH10CPay?: {
      open: (opts: {
        orderId?: string;
        checkoutUrl?: string;
        onSuccess?: (result: { orderId: string }) => void;
        onClose?: () => void;
        onFailure?: (result: { orderId?: string; reason?: string }) => void;
      }) => void;
    };
  }
}

export function CheckoutButton({ productId }: { productId: string }) {
  async function startCheckout() {
    // 1. Create gateway order strictly on your server (price comes from DB, never client)
    const res = await fetch("/create-order", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productId }),
    });
    const order = (await res.json()) as { orderId: string; checkoutUrl: string };

    // 2. Open popup modal on desktop (auto-navigates to checkoutUrl on mobile)
    window.JH10CPay?.open({
      orderId: order.orderId,
      checkoutUrl: order.checkoutUrl,
      onSuccess: async ({ orderId }) => {
        // UI HINT ONLY: verify on your own backend before unlocking access
        await fetch("/confirm-order", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderId }),
        });
      },
      onClose: () => {
        /* user dismissed checkout */
      },
      onFailure: () => {
        /* expired or failed */
      },
    });
  }

  return (
    <>
      <Script src="${cleanBase}/checkout.js" strategy="afterInteractive" />
      <button type="button" onClick={startCheckout}>
        Pay with UPI
      </button>
    </>
  );
}`;

  return { nodeNext, htmlPopup, reactPopup, php, python };
}

export function buildAiIntegrationPrompt(baseUrl: string): string {
  const cleanBase = resolvePublicBaseUrl({ envSiteUrl: baseUrl });

  // Note: UPI_PAYGATE_* merchant env var names are preserved intentionally for backwards compatibility.
  return `You are integrating ${BRAND.name} payments into my website repository using the popup modal flow.
First read my existing project files carefully, identify the framework, package manager, and database, and follow the project's existing conventions.

REAL ${BRAND.name} API & POPUP CONTRACT (use ONLY these verified endpoints and fields — do not invent any others):
- Base URL: ${cleanBase}
- Browser popup script: ${cleanBase}/checkout.js (exposes window.JH10CPay.open)
- Auth header on merchant server calls: Authorization: Bearer <UPI_PAYGATE_API_KEY>
- AMOUNT UNIT & DECIMALS RULE (CRITICAL):
  - All amounts use integer paise (` + "`amountPaise`" + `). Decimals, floats, and numeric strings are rejected with 400.
  - Conversion: 1 rupee = 100 paise. Concrete examples: Rs 1 = 100, Rs 300 = 30000.
  - Allowed range: integer from 100 (Rs 1) to 10000000 (Rs 100,000).
  - Never convert units by guessing or floating-point math. Store catalog prices in integer paise (or multiply integer rupees by 100 cleanly with Math.round only if inputs are validated).
- Create Order: POST ${cleanBase}/api/orders
  Request JSON (strict — unknown fields return 400):
    {
      "amountPaise": <integer, 100 to 10000000; example Rs 300 = 30000>,
      "externalOrderId": "<string, 1-64 chars matching ^[A-Za-z0-9_-]+$>",
      "description": "<optional plain text order summary, max 140 chars>",
      "items": [
        {
          "name": "<plain text, max 80 chars>",
          "category": "<optional plain text, max 40 chars>",
          "quantity": <integer 1-999>,
          "unitAmountPaise": <integer >= 0>
        }
      ],
      "returnUrl": "<optional https URL (http allowed only for localhost)>",
      "customerNote": "<optional string, max 100 chars>"
    }
  Note on items: items are optional (max 20) and display-only; amountPaise remains the source of truth and any items sum exceeding amountPaise returns 400.
  Responses:
    - 201 Created (or 200 OK on idempotent retry with identical externalOrderId and identical amountPaise):
      { "orderId", "externalOrderId", "amountPaise", "status", "expiresAt", "checkoutUrl" }
    - 400 validation error (non-integer, out of range, unknown field, invalid URL)
    - 401 missing/invalid API key
    - 403 merchant account suspended or not approved
    - 409 externalOrderId already exists with a different amountPaise
    - 429 rate limit exceeded (60/min per merchant, 120/min per IP)
- Check Order Status (server-to-server): GET ${cleanBase}/api/orders/{orderId}
  Responses:
    - 200 OK: { "orderId", "externalOrderId", "amountPaise", "status": "pending" | "paid" | "expired", "expiresAt", "paidAt", "utr" (present only when status === "paid") }
    - 404 Not Found (also returned for orders belonging to another merchant)
- Trigger Verification Re-check (optional helper): POST ${cleanBase}/api/orders/{orderId}/verify
  Returns { "orderId", "status", "paidAt" } (rate limited).
- Hosted Checkout Page returned by create order: ${cleanBase}/pay/{orderId}
  - Orders expire automatically after 15 minutes ("expired").
  - Customers must pay the exact amount shown on checkout. Payment matching requires UTR + exact amount + valid payment time window — any different amount will not match the order.
  - Customers can submit their 12-digit UTR at most 3 times per order (4th returns 429).
  - Signed outbound webhooks (Stage 4b) are COMING SOON and not live yet — always confirm payment from your server using GET ${cleanBase}/api/orders/{orderId}.

TASKS TO IMPLEMENT IN MY PROJECT:
1. Inspect the codebase and tell me which framework, package manager, and database you detected.
2. Add/update .env.example (verify .env* is in .gitignore and never commit real secrets) with:
   UPI_PAYGATE_BASE_URL="${cleanBase}"
   UPI_PAYGATE_API_KEY="PASTE_YOUR_API_KEY"
   UPI_PAYGATE_WEBHOOK_SECRET="PASTE_WEBHOOK_SECRET" # Coming soon in Stage 4b
   SITE_URL="https://YOUR_DOMAIN"
3. Build a clean server-side payment helper library (createOrder, getOrderStatus) using integer paise only (Rs 300 = 30000) and keeping UPI_PAYGATE_API_KEY strictly on the server (never NEXT_PUBLIC_*, never exposed to browser bundles or logs).
4. Build our checkout UI and consent rules (MANDATORY):
   - Render a clean customer order summary showing item name, quantity, unit price, and order total in rupees (never show internal field names like ` + "`amountPaise`" + `, database IDs, or developer debug text to buyers).
   - Place two unticked checkboxes below the "Pay Now" button with properly linked <label for="..."> elements (keyboard accessible):
     1) "I agree to the Terms and Privacy Policy" (linking to our own Terms and Privacy Policy pages)
     2) "I understand I must pay the exact amount shown; a different amount will not be matched"
   - Keep the "Pay Now" button disabled (` + "`disabled`" + ` and ` + "`aria-disabled=\"true\"`" + `) until BOTH checkboxes are ticked.
5. Create/update our server checkout endpoint:
   - Require BOTH consent flags (` + "`acceptedTerms === true`" + ` and ` + "`acceptedExactAmount === true`" + `) on the server and return 400 if either is missing (never rely only on client-side disabled buttons). Store a UTC ` + "`consentAt`" + ` timestamp on our local order record.
   - Look up product or plan prices and line items strictly on the server from our database or catalog. NEVER accept price, item amounts, or amount from the client browser.
   - Before calling the gateway, create/store our local order record containing our externalOrderId, productId, expectedAmountPaise, consentAt, gateway orderId, and status in our database so double-clicks or retries remain idempotent and never create duplicate gateway orders for the same cart/order.
   - Call POST ${cleanBase}/api/orders passing server-fixed amountPaise, externalOrderId, description, items (with category), and returnUrl="${"$"}{SITE_URL}/payment/status?ref=<externalOrderId>", then return { orderId, checkoutUrl } to our frontend.
6. Frontend popup modal checkout (load ${cleanBase}/checkout.js):
   - Call window.JH10CPay.open({ orderId, checkoutUrl, onSuccess, onClose, onFailure }).
   - On desktop (> 640px), checkout.js opens a secure embedded modal iframe without leaving our website; on mobile, checkout.js navigates to checkoutUrl so UPI app deep links work smoothly and then returns the user to returnUrl.
   - Remind me to whitelist our exact website origin (for example https://YOUR_DOMAIN or http://localhost:3000 for local testing) in the ${BRAND.name} dashboard under Settings > Allowed website domains, otherwise the modal iframe will be blocked cleanly by CSP.
7. Server verification stays the source of truth (CRITICAL):
   - Treat the client onSuccess({ orderId }) callback strictly as a UI hint — NEVER mark an order paid in browser JavaScript.
   - Both inside our onSuccess handler (by calling our own backend verify/status route) AND on our returnUrl page (${"$"}{SITE_URL}/payment/status?ref=<externalOrderId>), our server MUST call GET ${cleanBase}/api/orders/{orderId} directly, verify BOTH status === "paid" AND amountPaise === expectedAmountPaise stored in our database, and fulfill/unlock the purchase once per order only when both match.
   - Show clear states for "pending" (with a button to re-check status), "paid", and "expired" (after 15 minutes, prompt to start a new checkout), and handle network errors, 409 conflicts, 429 rate limits, and the 3-UTR limit gracefully.
8. Never place any API key, webhook secret, or real credentials anywhere in code, logs, or git.
9. Give me a clear summary of changed files and step-by-step test instructions for BOTH:
   - Test A (Rs 1 live test): amountPaise: 100 to verify the full end-to-end payment and reconciliation flow.
   - Test B (Normal amount test with a dummy Rs 300 product): amountPaise: 30000 (Rs 300 = 30000), confirming missing consent flags return 400, tampered client prices are ignored, local order stores expectedAmountPaise = 30000 + consentAt, popup opens on desktop and triggers GET ${cleanBase}/api/orders/{orderId} verification before fulfilling, and prevents duplicate orders on retry.`;
}

export function buildVpsDeployPrompt(): string {
  return `Help me deploy my Node.js / Next.js website safely on a fresh Ubuntu VPS using production security best practices (integrated with ${BRAND.name}).

PLACEHOLDERS ONLY (do not hardcode real secrets anywhere — ask me where needed):
- Domain: YOUR_DOMAIN
- Server IP: YOUR_SERVER_IP
- App directory: /var/www/my-app
- Gateway env vars in .env: UPI_PAYGATE_BASE_URL, UPI_PAYGATE_API_KEY=PASTE_YOUR_API_KEY

PROVIDE EXACT COMMANDS AND CONFIG FILES FOR:
1. System package updates and Node.js LTS installation (Node 20 or 22 LTS).
2. Firewall setup with UFW: allow OpenSSH and Nginx Full (ports 80 and 443), deny everything else (keep Next.js port 3000 bound to 127.0.0.1 only, never exposed publicly).
3. Cloning the repository into /var/www/my-app, creating .env with locked-down file permissions (chmod 600 .env, owned by the app deploy user), running npm ci, and running npm run build.
4. Process management with PM2 (ecosystem.config.cjs running npm start on 127.0.0.1:3000), crash auto-restart, pm2 startup + pm2 save for reboot persistence, pm2-logrotate, and safe log viewing commands that never print secrets.
5. Nginx reverse proxy configuration for YOUR_DOMAIN forwarding to http://127.0.0.1:3000 (setting Host, X-Forwarded-For, X-Forwarded-Proto, HTTP/1.1 upgrade headers, and reasonable client_max_body_size), plus nginx -t syntax verification.
6. Free HTTPS SSL certificate via Certbot (certbot --nginx -d YOUR_DOMAIN) and auto-renewal timer check.
7. Clean update/deploy checklist (git pull -> npm ci -> npm run build -> pm2 reload) and database + .env encrypted/off-site backup recommendations (never store .env in git).`;
}
