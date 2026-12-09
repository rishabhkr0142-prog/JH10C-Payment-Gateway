/**
 * Offline `.eml` verifier: runs DKIM verification + FamApp/Gmail parser
 * without touching MongoDB, Mailgun, or the HTTP server.
 *
 * Usage:
 *   node scripts/verify-eml.ts private-samples/receipt.eml
 */

import fs from "node:fs";
import path from "node:path";
import { verifyInboundDkim } from "../lib/inbound/dkim.ts";
import {
  parseFamAppReceiptEmail,
  parseGoogleForwardingEmail,
} from "../lib/inbound/parser.ts";

async function main() {
  const targetArg = process.argv[2];
  if (!targetArg) {
    console.error("Usage: node scripts/verify-eml.ts <path-to-eml-file>");
    process.exit(1);
  }

  const resolvedPath = path.resolve(targetArg);
  if (!fs.existsSync(resolvedPath)) {
    console.error(`File not found: ${resolvedPath}`);
    process.exit(1);
  }

  const rawMime = fs.readFileSync(resolvedPath);
  const dkimResult = await verifyInboundDkim(rawMime);

  if (!dkimResult.ok) {
    console.log(
      JSON.stringify(
        {
          outcome: "rejected",
          dkimResult: "fail",
          reason: dkimResult.reason,
          fromDomain: dkimResult.fromDomain,
        },
        null,
        2,
      ),
    );
    process.exitCode = 1;
    return;
  }

  if (dkimResult.kind === "google_forwarding") {
    const parsedGoogle = await parseGoogleForwardingEmail(rawMime);
    console.log(
      JSON.stringify(
        {
          outcome: parsedGoogle.outcome,
          dkimResult: "pass",
          signingDomain: dkimResult.signingDomain,
          hasCode: parsedGoogle.outcome === "confirmation",
          hasVerificationLink: parsedGoogle.outcome === "link_confirmation",
          reason:
            parsedGoogle.outcome === "rejected" || parsedGoogle.outcome === "ignored"
              ? parsedGoogle.reason
              : undefined,
        },
        null,
        2,
      ),
    );
    return;
  }

  const parsedFam = await parseFamAppReceiptEmail(rawMime);
  if (parsedFam.outcome === "accepted") {
    console.log(
      JSON.stringify(
        {
          outcome: "accepted",
          dkimResult: "pass",
          signingDomain: dkimResult.signingDomain,
          amountPaise: parsedFam.payment.amountPaise,
          utrLast4: parsedFam.payment.utr.slice(-4),
          paymentTimeUtc: parsedFam.payment.paymentTimeUtc,
          timeMismatch: parsedFam.payment.timeMismatch,
        },
        null,
        2,
      ),
    );
    return;
  }

  console.log(
    JSON.stringify(
      {
        outcome: parsedFam.outcome,
        dkimResult: "pass",
        signingDomain: dkimResult.signingDomain,
        reason: parsedFam.reason,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  const safeMsg = error instanceof Error ? error.message : "unknown error";
  console.error(`verify-eml failed: ${safeMsg}`);
  process.exit(1);
});
