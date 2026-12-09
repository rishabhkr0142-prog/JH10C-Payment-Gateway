"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/ui/logo";
import { Field, inputClass } from "@/components/admin/form-controls";
import type { OrderStatus } from "@/lib/models/gateway-types";
import { formatPaise } from "@/lib/money";

export interface CheckoutOrderProps {
  orderId: string;
  externalOrderId: string;
  businessName: string;
  amountPaise: number;
  initialStatus: OrderStatus;
  expiresAt: string;
  initialSecondsLeft: number;
  upiLink: string;
  qrDataUrl: string;
  initialHasUtr: boolean;
  customerNote: string;
  returnUrl: string | null;
}

const UTR_RE = /^\d{12}$/;
const POLL_INTERVAL_MS = 4000;

function formatTimer(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function PayCheckout({
  orderId,
  externalOrderId,
  businessName,
  amountPaise,
  initialStatus,
  initialSecondsLeft,
  upiLink,
  qrDataUrl,
  initialHasUtr,
  customerNote,
  returnUrl,
}: CheckoutOrderProps) {
  const [status, setStatus] = useState<OrderStatus>(initialStatus);
  const [secondsLeft, setSecondsLeft] = useState<number>(initialSecondsLeft);
  const [utrInput, setUtrInput] = useState("");
  const [utrSubmitted, setUtrSubmitted] = useState<boolean>(initialHasUtr);
  const [submitting, setSubmitting] = useState(false);
  const [utrError, setUtrError] = useState<string | null>(null);
  const [utrSuccessMessage, setUtrSuccessMessage] = useState<string | null>(
    initialHasUtr ? "UTR received. Waiting for payment confirmation." : null,
  );

  const pollStatus = useCallback(async () => {
    try {
      const response = await fetch(`/api/pay/${encodeURIComponent(orderId)}/status`, {
        cache: "no-store",
      });
      if (!response.ok) return;
      const data = (await response.json()) as {
        status?: OrderStatus;
        secondsLeft?: number;
      };
      if (typeof data.secondsLeft === "number") {
        setSecondsLeft(Math.max(0, data.secondsLeft));
      }
      if (data.status) {
        setStatus(data.status);
      }
    } catch {
      /* ignore transient network glitches while polling */
    }
  }, [orderId]);

  // Local 1s countdown synced from server `secondsLeft`
  useEffect(() => {
    if (status !== "pending") return;
    const tick = setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(tick);
  }, [status]);

  // Trigger an immediate server expiry check when countdown reaches 0
  useEffect(() => {
    if (status === "pending" && secondsLeft === 0) {
      void pollStatus();
    }
  }, [status, secondsLeft, pollStatus]);

  // 4s status polling paused when browser tab is hidden, stopped when status !== "pending"
  useEffect(() => {
    if (status !== "pending") return;

    let timer: ReturnType<typeof setInterval> | null = null;

    const startPolling = () => {
      if (timer || document.visibilityState === "hidden") return;
      timer = setInterval(() => {
        void pollStatus();
      }, POLL_INTERVAL_MS);
    };

    const stopPolling = () => {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        stopPolling();
      } else {
        void pollStatus();
        startPolling();
      }
    };

    startPolling();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopPolling();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [status, pollStatus]);

  async function onSubmitUtr(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setUtrError(null);

    const cleaned = utrInput.trim();
    if (!UTR_RE.test(cleaned)) {
      setUtrError("Enter a valid 12-digit UTR number.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch(`/api/pay/${encodeURIComponent(orderId)}/utr`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ utr: cleaned }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        message?: string;
      };

      if (!response.ok || !data.ok) {
        setUtrError(data.error ?? "Could not submit UTR.");
        return;
      }

      setUtrSubmitted(true);
      setUtrInput("");
      setUtrSuccessMessage(
        data.message ?? "UTR received. Waiting for payment confirmation.",
      );
    } catch {
      setUtrError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-lg px-4 py-8 sm:px-6 sm:py-12">
      <div className="card space-y-6 p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <Logo size="sm" asLink={false} priority />
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
            Secure UPI
          </span>
        </div>

        {/* Header: business name, amount, reference & live status/timer */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
          <div className="min-w-0">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
              UPI Checkout
            </p>
            <h1 className="mt-1 truncate text-xl font-semibold tracking-[-0.025em] text-fg sm:text-2xl">
              {businessName}
            </h1>
            <p className="mt-0.5 break-all font-mono text-[11.5px] text-fg-subtle">
              Ref: {externalOrderId}
            </p>
          </div>

          <div className="text-right">
            <p className="text-2xl font-semibold tabular-nums tracking-tight text-fg">
              {formatPaise(amountPaise)}
            </p>
            {status === "pending" ? (
              <Badge tone="line" className="mt-1 tabular-nums">
                Expires in {formatTimer(secondsLeft)}
              </Badge>
            ) : (
              <Badge tone={status === "paid" ? "solid" : "line"} className="mt-1 capitalize">
                {status}
              </Badge>
            )}
          </div>
        </div>

        {customerNote ? (
          <p className="ds-input border border-line bg-surface px-3 py-2 text-[12.5px] text-fg-muted">
            {customerNote}
          </p>
        ) : null}

        {/* PAID STATE */}
        {status === "paid" ? (
          <div className="space-y-4 rounded-xl border border-success/40 bg-surface p-5 text-center">
            <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full border border-success/40 bg-ink-raised text-success">
              <svg
                viewBox="0 0 24 24"
                className="h-6 w-6"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.2}
                aria-hidden="true"
              >
                <path d="m5 13 4 4L19 7" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
            <div>
              <h2 className="text-lg font-semibold text-success">Payment received</h2>
              <p className="mt-1 text-[13px] text-fg-muted">
                Your payment for order {externalOrderId} has been confirmed.
              </p>
            </div>
            {returnUrl ? (
              <div className="pt-1">
                <a
                  href={returnUrl}
                  className="ds-btn inline-flex min-h-11 w-full items-center justify-center bg-accent px-4 text-sm font-medium text-on-accent transition-colors hover:bg-accent-hover sm:w-auto"
                >
                  Back to store
                </a>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* EXPIRED STATE — QR & pay button removed completely */}
        {status === "expired" ? (
          <div className="space-y-4 rounded-xl border border-danger/40 bg-surface p-5 text-center">
            <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full border border-danger/40 bg-ink-raised text-danger">
              <svg
                viewBox="0 0 24 24"
                className="h-6 w-6"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                aria-hidden="true"
              >
                <path d="M12 8v4m0 4h.01" strokeLinecap="round" />
                <circle cx="12" cy="12" r="9" />
              </svg>
            </div>
            <div>
              <h2 className="text-lg font-semibold text-danger">Order expired, do not pay</h2>
              <p className="mt-1 text-[13px] text-fg-muted">
                This checkout window has closed. Request a fresh payment link from the merchant.
              </p>
            </div>
            {returnUrl ? (
              <div className="pt-1">
                <a
                  href={returnUrl}
                  className="ds-btn inline-flex min-h-11 w-full items-center justify-center border border-line-strong bg-ink-raised px-4 text-sm font-medium text-fg transition-colors hover:bg-surface-hover sm:w-auto"
                >
                  Back to store
                </a>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* PENDING STATE: QR + UPI App button + 3 steps + UTR / waiting spinner */}
        {status === "pending" ? (
          <>
            <div className="flex flex-col items-center gap-4">
              <div className="qr-surface shadow-sm">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qrDataUrl}
                  alt={`UPI QR code to pay ${formatPaise(amountPaise)} to ${businessName}`}
                  width={220}
                  height={220}
                  className="h-[220px] w-[220px] block"
                />
              </div>

              <a
                href={upiLink}
                className="ds-btn ds-btn-primary inline-flex min-h-11 w-full items-center justify-center bg-accent px-5 text-[14px] font-medium text-on-accent transition-colors hover:bg-accent-hover"
              >
                Pay with UPI app
              </a>
            </div>

            <ol className="space-y-1.5 rounded-xl border border-line bg-surface p-3.5 text-[12.5px] leading-relaxed text-fg-muted">
              <li>1) Pay exact amount ({formatPaise(amountPaise)})</li>
              <li>2) Copy the 12-digit UTR / reference number from your UPI app</li>
              <li>3) Paste it below and press Submit</li>
            </ol>

            {utrSubmitted ? (
              <div
                role="status"
                aria-live="polite"
                className="flex items-center gap-3 rounded-xl border border-accent/40 bg-accent-soft p-4"
              >
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center" aria-hidden="true">
                  <svg
                    viewBox="0 0 24 24"
                    className="h-5 w-5 animate-spin text-accent-fg motion-reduce:hidden"
                    fill="none"
                  >
                    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.5" />
                    <path d="M12 3a9 9 0 0 1 9 9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
                  </svg>
                  <span className="hidden font-mono text-[11px] text-accent-fg motion-reduce:inline">
                    ...
                  </span>
                </span>
                <div>
                  <p className="text-[13.5px] font-medium text-fg">Waiting for confirmation</p>
                  <p className="text-[12px] text-fg-muted">
                    {utrSuccessMessage ?? "UTR received. Waiting for payment confirmation."}
                  </p>
                </div>
              </div>
            ) : (
              <form onSubmit={onSubmitUtr} className="space-y-3" noValidate>
                <Field
                  label="12-digit UTR / reference number"
                  htmlFor="checkout-utr"
                  hint="Example: 412345678901"
                >
                  <input
                    id="checkout-utr"
                    type="text"
                    inputMode="numeric"
                    maxLength={12}
                    pattern="\d{12}"
                    autoComplete="off"
                    required
                    value={utrInput}
                    onChange={(event) => {
                      setUtrInput(event.target.value);
                      setUtrError(null);
                    }}
                    placeholder="123456789012"
                    className={inputClass}
                  />
                </Field>

                {utrError ? (
                  <p
                    role="alert"
                    className="ds-input border border-danger/40 bg-surface-hover px-3 py-2 text-[12px] font-medium text-danger"
                  >
                    {utrError}
                  </p>
                ) : null}

                <Button
                  type="submit"
                  variant="secondary"
                  size="md"
                  className="w-full"
                  disabled={submitting}
                >
                  {submitting ? "Submitting UTR…" : "Submit UTR"}
                </Button>
              </form>
            )}
          </>
        ) : null}

        <p className="border-t border-line pt-3 text-center text-[11.5px] leading-relaxed text-fg-subtle">
          Pay the exact amount shown. A different amount will not be matched. Unofficial gateway, not affiliated with FamPay.
        </p>
      </div>
    </div>
  );
}
