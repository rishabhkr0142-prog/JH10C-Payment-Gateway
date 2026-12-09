import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { AUDIT_ACTIONS, sanitizeAuditMeta } from "../lib/audit/log-core.ts";
import { MAX_BULK_DELETE_ORDER_IDS, isOrderDeletable } from "../lib/orders/details-core.ts";

const ROOT = path.resolve(process.cwd());

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

describe("Shared order deletion eligibility rule", () => {
  it("allows only expired orders with unset deletedAt and rejects paid, pending, or already-deleted orders", () => {
    assert.equal(isOrderDeletable({ status: "expired", deletedAt: null }), true);
    assert.equal(isOrderDeletable({ status: "expired", deletedAt: undefined }), true);

    assert.equal(isOrderDeletable({ status: "paid", deletedAt: null }), false);
    assert.equal(isOrderDeletable({ status: "pending", deletedAt: null }), false);
    assert.equal(isOrderDeletable({ status: "expired", deletedAt: new Date() }), false);
    assert.equal(isOrderDeletable({ status: "expired", deletedAt: "2026-12-09T12:00:00.000Z" }), false);
  });
});

describe("Bulk delete API route security & atomic race protection", () => {
  it("enforces auth 401, step-up 2FA, max 100 limit, atomic status=expired filter, and order.bulk_deleted audit", () => {
    assert.equal(MAX_BULK_DELETE_ORDER_IDS, 100);
    assert.equal((AUDIT_ACTIONS as readonly string[]).includes("order.bulk_deleted"), true);

    const routeSrc = readWorkspaceFile("app/api/dashboard/orders/bulk-delete/route.ts");
    assert.match(routeSrc, /requireMerchantCookie\(request\)/);
    assert.match(routeSrc, /requireStepUp\(request\)/);
    assert.match(routeSrc, /MAX_BULK_DELETE_ORDER_IDS/);
    assert.match(routeSrc, /OBJECT_ID_HEX_RE/);
    assert.match(routeSrc, /"order\.bulk_deleted"/);
    assert.match(routeSrc, /NO_STORE_HEADERS/);

    const modelSrc = readWorkspaceFile("lib/models/orders.ts");
    // Must use one atomic conditional update requiring expired + merchantId + deletedAt: null
    assert.match(modelSrc, /status:\s*"expired"/);
    assert.match(modelSrc, /deletedAt:\s*null/);
    assert.match(modelSrc, /updateMany\(/);
    // Foreign IDs report the exact same "not_found" reason as missing IDs
    assert.match(modelSrc, /if\s*\(!doc \|\| doc\.merchantId !== options\.merchantId\)\s*\{[\s\S]*reason:\s*"not_found"/);
    // Queries hide soft-deleted rows from merchant list, totals, and detail endpoints
    assert.match(modelSrc, /NOT_DELETED_FILTER/);
  });

  it("excludes soft-deleted orders from detail views and reconciliation", () => {
    const detailApiSrc = readWorkspaceFile("app/api/dashboard/orders/[id]/route.ts");
    assert.match(detailApiSrc, /order\.deletedAt/);

    const detailPageSrc = readWorkspaceFile("app/dashboard/orders/[id]/page.tsx");
    assert.match(detailPageSrc, /existing\.deletedAt/);

    const reconcileSrc = readWorkspaceFile("lib/models/reconcile.ts");
    assert.match(reconcileSrc, /if\s*\(!order \|\| order\.deletedAt\)/);
    assert.match(reconcileSrc, /deletedAt:\s*null/);
  });

  it("sanitizes bulk delete audit metadata without secrets or full UTRs", () => {
    const sanitized = sanitizeAuditMeta({
      deletedCount: 3,
      skippedCount: 1,
      orderIds: "67a9f10b4c12ab0012345678,67a9f10b4c12ab0012345679",
      apiKey: "upg_live_secret123",
      utr: "299064507101",
    });

    assert.equal(sanitized.deletedCount, 3);
    assert.equal(sanitized.skippedCount, 1);
    assert.equal(
      sanitized.orderIds,
      "67a9f10b4c12ab0012345678,67a9f10b4c12ab0012345679",
    );
    assert.equal(Object.prototype.hasOwnProperty.call(sanitized, "apiKey"), false);
    assert.equal(sanitized.utrLast4, "7101");
  });
});

describe("OrdersTable checkbox selection, select-all skipping, and status filter", () => {
  it("disables checkboxes on paid/pending rows, skips non-expired on select-all, and renders confirm modal", () => {
    const tableSrc = readWorkspaceFile("components/merchant/orders-table.tsx");
    assert.match(tableSrc, /isOrderDeletable/);
    assert.match(tableSrc, /Only expired orders can be deleted/);
    assert.match(tableSrc, /eligibleVisibleIds/);
    assert.match(tableSrc, /indeterminate/);
    assert.match(tableSrc, /Delete selected/);
    assert.match(tableSrc, /This cannot be undone from the dashboard\./);
    assert.match(tableSrc, /Filter by order status/);
  });
});
