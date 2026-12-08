/**
 * Simulates a Mailgun `application/x-www-form-urlencoded` webhook POST to
 * `/api/inbound/mime` signed with `INBOUND_WEBHOOK_SECRET` from `.env.local`.
 *
 * Usage:
 *   node --env-file-if-exists=.env --env-file-if-exists=.env.local scripts/simulate-inbound.ts <recipient> <path-to-eml> [url]
 */

import { createHmac, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

async function main() {
  const recipient = process.argv[2]?.trim();
  const emlArg = process.argv[3]?.trim();
  const targetUrl = process.argv[4]?.trim() || "http://localhost:3000/api/inbound/mime";

  if (!recipient || !emlArg) {
    console.error(
      "Usage: node --env-file-if-exists=.env --env-file-if-exists=.env.local scripts/simulate-inbound.ts <recipient-email> <path-to-eml> [url]",
    );
    process.exit(1);
  }

  const secret = (process.env.INBOUND_WEBHOOK_SECRET ?? "").trim();
  if (!secret) {
    console.error("INBOUND_WEBHOOK_SECRET is not set. Add it to .env.local first.");
    process.exit(1);
  }

  const resolvedPath = path.resolve(emlArg);
  if (!fs.existsSync(resolvedPath)) {
    console.error(`File not found: ${resolvedPath}`);
    process.exit(1);
  }

  const bodyMime = fs.readFileSync(resolvedPath, "utf8");
  const timestamp = String(Math.floor(Date.now() / 1000));
  const token = randomBytes(24).toString("hex");
  const signature = createHmac("sha256", secret)
    .update(`${timestamp}${token}`, "utf8")
    .digest("hex");

  const form = new URLSearchParams({
    recipient,
    sender: "simulate-inbound@localhost",
    timestamp,
    token,
    signature,
    "body-mime": bodyMime,
  });

  const response = await fetch(targetUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });

  const text = await response.text();
  console.log(`HTTP ${response.status} -> ${text}`);

  if (!response.ok) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  const safeMsg = error instanceof Error ? error.message : "unknown error";
  console.error(`simulate-inbound failed: ${safeMsg}`);
  process.exit(1);
});
