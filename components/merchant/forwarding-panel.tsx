import { CopyButton } from "@/components/merchant/copy-button";

/**
 * Forwarding address panel.
 *
 * `forwardingAddress` is `inboxId@INBOUND_DOMAIN`. The merchant sets up a Gmail
 * filter that forwards FamPay receipts to this address.
 *
 * `confirmUrl` is the Gmail "forwarding confirmation" link captured by the
 * inbound parser (Stage 3). Until a confirmation email has been seen it is empty.
 */
export function ForwardingPanel({
  forwardingAddress,
  verified,
  confirmUrl,
}: {
  forwardingAddress: string;
  verified: boolean;
  confirmUrl: string;
}) {
  return (
    <section className="card min-w-0 p-5" aria-labelledby="forwarding-heading">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 id="forwarding-heading" className="text-[14px] font-semibold tracking-[-0.015em] text-fg">
            Email forwarding
          </h2>
          <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
            inbound address
          </p>
        </div>
        <span
          className="inline-flex items-center gap-1.5 rounded-full border border-line px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-fg-muted"
          aria-live="polite"
        >
          <span
            aria-hidden="true"
            className={verified ? "h-1.5 w-1.5 rounded-full bg-accent" : "h-1.5 w-1.5 rounded-full bg-fg-subtle"}
          />
          {verified ? "Verified" : "Not verified"}
        </span>
      </header>

      <div className="mt-4 space-y-3">
        <div className="flex items-stretch gap-2">
          {/* Wraps instead of scrolling: an address you must read and retype
              should never be cut off on a narrow screen. */}
          <code className="ds-input flex min-h-11 min-w-0 flex-1 items-center break-all border border-line bg-surface px-3 py-2 font-mono text-[12px] leading-relaxed text-fg">
            {forwardingAddress}
          </code>
          <CopyButton value={forwardingAddress} label="Copy" copiedLabel="Copied" />
        </div>

        <ol className="space-y-1.5 text-[12px] leading-relaxed text-fg-muted">
          <li>1. Open FamPay and find the receipt emails for your UPI credits.</li>
          <li>2. In Gmail, create a filter that matches those receipts.</li>
          <li>3. Choose “Forward it to” and paste the address above.</li>
          <li>4. Confirm the Gmail forwarding prompt — it appears here once received.</li>
        </ol>

        <p className="ds-input border border-line bg-surface px-3 py-2 text-[11px] leading-relaxed text-fg-subtle">
          <span className="font-mono uppercase tracking-[0.14em]">Untested:</span> the exact sender
          address FamPay uses has not been confirmed yet. Do not hard-code one — open a real receipt
          and filter on what you actually see.
        </p>

        {confirmUrl ? (
          <a
            href={confirmUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="ds-input inline-flex h-9 items-center border border-line-strong px-3 text-[12px] text-fg transition-colors hover:bg-surface-hover"
          >
            Open Gmail confirmation link
          </a>
        ) : (
          <p className="text-[11px] leading-relaxed text-fg-subtle">
            Confirmation link will appear here once Gmail sends the verification email to your
            forwarding address (arrives in Stage 3).
          </p>
        )}
      </div>
    </section>
  );
}
