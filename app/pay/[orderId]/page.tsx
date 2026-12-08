import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

/**
 * /pay/[orderId] — Stage 2 placeholder.
 *
 * The route shape and params contract remain reserved for the Stage 2 merchant
 * checkout flow (`POST /api/orders` -> QR + UPI ID + UTR verification).
 */

export const metadata: Metadata = {
  title: "Checkout",
  robots: { index: false, follow: false },
};

export default async function PayPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  const readable = decodeURIComponent(orderId);

  return (
    <div className="mx-auto w-full max-w-2xl px-5 py-14 sm:px-6 sm:py-20">
      <Badge tone="line">Checkout · Stage 2</Badge>

      <h1 className="mt-4 text-3xl font-semibold tracking-[-0.04em] sm:text-4xl">
        Gateway checkout is not live yet.
      </h1>

      <p className="mt-3 text-[14.5px] leading-relaxed text-fg-muted">
        You reached the checkout route for{" "}
        <span className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[12.5px] text-fg">
          {readable}
        </span>
        . Automated UPI QR rendering and FamPay receipt matching are scheduled for Stage 2–3.
      </p>

      <div className="card mt-8 divide-y divide-line">
        <Row label="Order reference" value={readable} mono />
        <Row label="Payment rail" value="UPI (FamPay email parser in testing)" />
        <Row label="Status" value="Coming soon (Stage 2)" />
      </div>

      <div className="mt-6 flex flex-col gap-2 sm:flex-row">
        <Button href="/docs" variant="primary" size="sm" className="w-full sm:w-auto">
          Read API docs
        </Button>
        <Button href="/" variant="secondary" size="sm" className="w-full sm:w-auto">
          Back to home
        </Button>
      </div>
    </div>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <dt className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-fg-subtle">{label}</dt>
      <dd className={mono ? "break-all font-mono text-[12.5px] text-fg" : "text-[13px] text-fg-muted"}>
        {value}
      </dd>
    </div>
  );
}
