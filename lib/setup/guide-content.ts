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
  php: string;
  python: string;
}

export function buildIntegrationSnippets(baseUrl: string): IntegrationSnippets {
  const cleanBase = resolvePublicBaseUrl({ envSiteUrl: baseUrl });

  const nodeNext = `// Server-only helper (Next.js App Router / Node 18+)
const BASE_URL = process.env.UPI_PAYGATE_BASE_URL || "${cleanBase}";
const API_KEY = process.env.UPI_PAYGATE_API_KEY!; // PASTE_YOUR_API_KEY in .env

export async function createGatewayOrder(input: {
  amountPaise: number; // integer paise: Rs 1 = 100, min 100, max 10000000
  externalOrderId: string; // 1-64 chars [A-Za-z0-9_-]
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
// Server-side PHP helper (cURL) — keep UPI_PAYGATE_API_KEY only in server env
$baseUrl = getenv('UPI_PAYGATE_BASE_URL') ?: '${cleanBase}';
$apiKey  = getenv('UPI_PAYGATE_API_KEY'); // PASTE_YOUR_API_KEY

function createGatewayOrder(string $baseUrl, string $apiKey, array $payload): array {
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
    return $data; // contains orderId, checkoutUrl, expiresAt, status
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
    return $data; // status: pending | paid | expired
}`;

  const python = `# Server-side Python helper (requests) — keep API key strictly in server env
import os
import requests

BASE_URL = os.environ.get("UPI_PAYGATE_BASE_URL", "${cleanBase}").rstrip("/")
API_KEY = os.environ["UPI_PAYGATE_API_KEY"]  # PASTE_YOUR_API_KEY

def create_gateway_order(amount_paise: int, external_order_id: str, return_url: str | None = None):
    payload = {
        "amountPaise": int(amount_paise),  # integer paise: Rs 1 = 100 (100..10000000)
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
    return data  # includes orderId, checkoutUrl, status, expiresAt

def get_gateway_order_status(order_id: str):
    resp = requests.get(
        f"{BASE_URL}/api/orders/{order_id}",
        headers={"Authorization": f"Bearer {API_KEY}"},
        timeout=15,
    )
    data = resp.json()
    if not resp.ok:
        raise RuntimeError(data.get("error", f"Order lookup failed ({resp.status_code})"))
    return data  # status: pending | paid | expired`;

  return { nodeNext, php, python };
}

export function buildAiIntegrationPrompt(baseUrl: string): string {
  const cleanBase = resolvePublicBaseUrl({ envSiteUrl: baseUrl });

  return `You are integrating UPI PAYGATE payments into my website repository.
First read my existing project files carefully, identify the framework/language/ORM, and follow its conventions.

REAL UPI PAYGATE API CONTRACT (use ONLY these verified endpoints and fields — do not invent any others):
- Base URL: ${cleanBase}
- Auth header on merchant server calls: Authorization: Bearer <UPI_PAYGATE_API_KEY>
- Create Order: POST ${cleanBase}/api/orders
  Request JSON (strict — unknown keys are rejected with 400):
    {
      "amountPaise": <integer, 100 to 10000000; Rs 1 = 100>,
      "externalOrderId": "<string, 1-64 chars matching ^[A-Za-z0-9_-]+$>",
      "returnUrl": "<optional https URL (http allowed only for localhost)>",
      "customerNote": "<optional string, max 100 chars>"
    }
  Responses:
    - 201 Created (or 200 OK if same externalOrderId + same amountPaise is retried idempotently):
      { "orderId", "externalOrderId", "amountPaise", "status", "expiresAt", "checkoutUrl" }
    - 400 validation error, 401 bad API key, 403 account suspended/not approved, 409 externalOrderId reused with different amount, 429 rate limited (60/min)
- Check Order Status (server-to-server): GET ${cleanBase}/api/orders/{orderId}
  Responses:
    - 200 OK: { "orderId", "externalOrderId", "amountPaise", "status": "pending" | "paid" | "expired", "expiresAt", "paidAt", "utr" (present only when status === "paid") }
    - 404 Not Found (also returned for orders belonging to another merchant)
- Hosted Checkout URL returned by create order: ${cleanBase}/pay/{orderId}
  - Orders expire after 15 minutes ("expired").
  - Customers submit their 12-digit UTR on the hosted page (max 3 submissions per order; >3 returns 429).
  - Signed outbound webhooks (Stage 4b) are COMING SOON and not active yet — always verify payment via GET ${cleanBase}/api/orders/{orderId} on the server.

TASKS TO IMPLEMENT IN MY PROJECT:
1. Inspect the codebase and tell me which framework, package manager, and database you detected.
2. Add/update .env.example (never commit .env, confirm .env* is in .gitignore) with:
   UPI_PAYGATE_BASE_URL="${cleanBase}"
   UPI_PAYGATE_API_KEY="PASTE_YOUR_API_KEY"
   UPI_PAYGATE_WEBHOOK_SECRET="PASTE_WEBHOOK_SECRET" # Coming soon in Stage 4b (not used yet)
   SITE_URL="https://YOUR_DOMAIN"
3. Build a clean server-side payment helper library (createOrder, getOrderStatus) using integer paise math only (never floats) and keeping UPI_PAYGATE_API_KEY strictly on the server (never NEXT_PUBLIC_*, never exposed to client bundles).
4. Create/update the checkout server endpoint:
   - Look up product/plan price on the server from DB/catalog (NEVER trust any price/amount sent by the browser).
   - Generate and persist our local order record first with a unique externalOrderId ([A-Za-z0-9_-]{1,64}) and store the returned gateway orderId + expiresAt + status in our DB so repeat clicks remain idempotent.
   - Call POST ${cleanBase}/api/orders and redirect the user to checkoutUrl (${cleanBase}/pay/{orderId}).
5. Build/update the return/success route (configured as returnUrl=${"$"}{SITE_URL}/payment/status?ref=<ourOrderId>):
   - NEVER trust query params or ?paid=true in the URL.
   - Always call GET ${cleanBase}/api/orders/{orderId} from the server, verify status === "paid" and amountPaise matches our DB order amount, and fulfill/grant access atomically/idempotently once per order.
   - Show clear UI states for "pending" (with refresh/re-check button), "paid", and "expired" (15-min timeout -> create new order), plus friendly error handling for network timeouts, 409 conflicts, and 429 rate limits (and note the 3 UTR submission limit on checkout).
6. Do not put any API key, secret, or real credentials in code, logs, or git.
7. At the end, give me a concise summary of changed files and exact step-by-step instructions to run a Rs 1 (amountPaise: 100) live test and confirm payment status becomes "paid".`;
}

export function buildVpsDeployPrompt(): string {
  return `Help me deploy my Node.js / Next.js website cleanly on a fresh Ubuntu VPS using production security best practices.

PLACEHOLDERS ONLY (ask me or tell me where to fill these — never hardcode real secrets):
- Domain: YOUR_DOMAIN
- Server IP: YOUR_SERVER_IP
- App directory: /var/www/my-app
- Gateway env vars in .env: UPI_PAYGATE_BASE_URL, UPI_PAYGATE_API_KEY=PASTE_YOUR_API_KEY

GIVE ME EXACT COPY-PASTE COMMANDS AND CONFIG FILES FOR:
1. System update & Node.js LTS installation (Node 20/22 LTS) + build tools if needed.
2. Uncomplicated Firewall (ufw): allow OpenSSH and Nginx Full (ports 80/443), block unused ports (do NOT expose Next.js port 3000 publicly).
3. Cloning repo into /var/www/my-app, creating .env with strict permissions (chmod 600 .env, owned by deploy user, never root-readable world-readable), installing dependencies (npm ci), and running production build (npm run build).
4. PM2 process manager setup (ecosystem.config.cjs running npm start on 127.0.0.1:3000), auto-restart on crash, pm2 startup + pm2 save for reboot persistence, and log rotation (pm2-logrotate) + commands to check logs without leaking .env secrets.
5. Nginx reverse proxy server block for YOUR_DOMAIN -> http://127.0.0.1:3000 (with proper proxy headers X-Forwarded-For, X-Forwarded-Proto, Host, websocket/HTTP1.1 support, client_max_body_size), plus nginx -t verification.
6. Free HTTPS SSL certificate using Certbot (certbot --nginx -d YOUR_DOMAIN) and auto-renewal timer verification.
7. Zero-downtime/clean update workflow (git pull -> npm ci -> npm run build -> pm2 reload) and automated backup notes for database + .env (encrypted/off-server, never in git).`;
}
