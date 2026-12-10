"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/ui/logo";
import { Field, inputClass } from "@/components/admin/form-controls";
import { BRAND } from "@/lib/brand";
import {
  buildCheckoutPostMessage,
  type CheckoutMessageType,
} from "@/lib/checkout/display";
import {
  MAX_UTR_ATTEMPTS,
  computeAttemptsLeft,
  formatUtrLimitWarning,
  isValidUtrDigits,
  normalizeDigitsOnlyUtr,
} from "@/lib/checkout/utr-attempts";
import type { OrderStatus } from "@/lib/models/gateway-types";
import { formatPaise } from "@/lib/money";
import type { ComputedOrderLineItem } from "@/lib/orders/details-core";

export interface CheckoutUpiAppBadge {
  id: string;
  name: string;
  src: string | null;
}

export interface CheckoutOrderProps {
  orderId: string;
  externalOrderId: string;
  storeName: string;
  description: string;
  items?: ComputedOrderLineItem[];
  otherChargesPaise?: number;
  upiApps?: CheckoutUpiAppBadge[];
  amountPaise: number;
  initialStatus: OrderStatus;
  expiresAt: string;
  initialSecondsLeft: number;
  upiLink: string;
  qrDataUrl: string;
  initialHasUtr: boolean;
  initialUtrAttemptsUsed?: number;
  returnUrl: string | null;
  isEmbed: boolean;
  validatedParentOrigin: string | null;
  supportEmail: string;
}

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
  storeName,
  description,
  items = [],
  otherChargesPaise = 0,
  upiApps = [
    { id: "gpay", name: "GPay", src: null },
    { id: "phonepe", name: "PhonePe", src: null },
    { id: "paytm", name: "Paytm", src: null },
  ],
  amountPaise,
  initialStatus,
  initialSecondsLeft,
  upiLink,
  qrDataUrl,
  initialHasUtr,
  initialUtrAttemptsUsed = 0,
  returnUrl,
  isEmbed,
  validatedParentOrigin,
  supportEmail,
}: CheckoutOrderProps) {
  const [status, setStatus] = useState<OrderStatus>(initialStatus);
  const [secondsLeft, setSecondsLeft] = useState<number>(initialSecondsLeft);
  const [utrInput, setUtrInput] = useState("");
  const [confirmingUtr, setConfirmingUtr] = useState(false);
  const [attemptsUsed, setAttemptsUsed] = useState<number>(initialUtrAttemptsUsed);
  const [utrSubmitted, setUtrSubmitted] = useState<boolean>(initialHasUtr);
  const [submitting, setSubmitting] = useState(false);
  const [utrError, setUtrError] = useState<string | null>(null);
  const [utrSuccessMessage, setUtrSuccessMessage] = useState<string | null>(
    initialHasUtr ? "UTR received. Waiting for payment confirmation." : null,
  );
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);

  const attemptsLeft = computeAttemptsLeft(attemptsUsed);
  const sentTerminalRef = useRef<OrderStatus | null>(null);
  const utrInputRef = useRef<HTMLInputElement | null>(null);

  const postToParent = useCallback(
    (type: CheckoutMessageType) => {
      if (!isEmbed || !validatedParentOrigin) return;
      if (typeof window === "undefined" || window.parent === window) return;
      // Strict origin-scoped postMessage handshake (never "*").
      window.parent.postMessage(
        buildCheckoutPostMessage(type, orderId),
        validatedParentOrigin,
      );
    },
    [isEmbed, validatedParentOrigin, orderId],
  );

  // Notify parent iframe host once when payment reaches a terminal state.
  useEffect(() => {
    if (!isEmbed || !validatedParentOrigin) return;
    if (status === "paid" && sentTerminalRef.current !== "paid") {
      sentTerminalRef.current = "paid";
      postToParent("success");
    } else if (status === "expired" && sentTerminalRef.current !== "expired") {
      sentTerminalRef.current = "expired";
      postToParent("expired");
    }
  }, [isEmbed, validatedParentOrigin, status, postToParent]);

  // On standalone full-page checkout (mobile redirect flow), return to the merchant's
  // returnUrl cleanly after payment confirmation while keeping a manual fallback link.
  useEffect(() => {
    if (isEmbed || status !== "paid" || !returnUrl) return;
    const timer = setTimeout(() => {
      window.location.assign(returnUrl);
    }, 2200);
    return () => clearTimeout(timer);
  }, [isEmbed, status, returnUrl]);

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

  useEffect(() => {
    if (status !== "pending") return;
    const tick = setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(tick);
  }, [status]);

  useEffect(() => {
    if (status === "pending" && secondsLeft === 0) {
      void pollStatus();
    }
  }, [status, secondsLeft, pollStatus]);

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

  function onPrepareUtrConfirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setUtrError(null);

    if (attemptsLeft <= 0) {
      return;
    }

    const cleaned = normalizeDigitsOnlyUtr(utrInput);
    if (!isValidUtrDigits(cleaned)) {
      setUtrError("Enter a valid 12-digit UTR number.");
      return;
    }

    setUtrInput(cleaned);
    setConfirmingUtr(true);
  }

  function handleEditUtr() {
    setConfirmingUtr(false);
    setUtrError(null);
    setTimeout(() => {
      utrInputRef.current?.focus();
    }, 0);
  }

  async function submitConfirmedUtr() {
    if (submitting || attemptsLeft <= 0) return;

    const cleaned = normalizeDigitsOnlyUtr(utrInput);
    if (!isValidUtrDigits(cleaned)) {
      setConfirmingUtr(false);
      setUtrError("Enter a valid 12-digit UTR number.");
      return;
    }

    setSubmitting(true);
    setUtrError(null);
    try {
      const response = await fetch(`/api/pay/${encodeURIComponent(orderId)}/utr`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ utr: cleaned }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        status?: OrderStatus;
        error?: string;
        message?: string;
      };

      if (!response.ok || !data.ok) {
        if (response.status === 429 && data.error && /maximum/i.test(data.error)) {
          setAttemptsUsed(MAX_UTR_ATTEMPTS);
          setConfirmingUtr(false);
        } else {
          setConfirmingUtr(false);
        }
        setUtrError(data.error ?? "Could not submit UTR.");
        return;
      }

      setAttemptsUsed((prev) => Math.min(MAX_UTR_ATTEMPTS, prev + 1));
      setConfirmingUtr(false);
      setUtrInput("");

      if (data.status === "paid") {
        setStatus("paid");
        return;
      }

      setUtrSubmitted(true);
      setUtrSuccessMessage(
        data.message ?? "UTR received. Waiting for payment confirmation.",
      );
    } catch {
      setConfirmingUtr(false);
      setUtrError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  function handleEmbedCloseClick() {
    if (status !== "pending") {
      postToParent("closed");
      return;
    }
    setConfirmCloseOpen(true);
  }

  return (
    <main
      className={
        isEmbed
          ? "w-full bg-ink text-fg"
          : "mx-auto flex min-h-dvh w-full max-w-[440px] flex-col justify-center bg-ink px-4 py-6 text-fg"
      }
    >
      <div
        className={
          isEmbed
            ? "space-y-5 bg-ink-raised p-4 sm:p-5"
            : "card space-y-5 p-5 shadow-2xl"
        }
      >
        {/* Merchant identity & amount header */}
        <header className="flex items-start justify-between gap-3 border-b border-line pb-4">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[18px] font-semibold tracking-[-0.025em] text-fg sm:text-[20px]">
              {storeName}
            </h1>
            <p className="mt-0.5 truncate text-[12.5px] text-fg-muted">{description}</p>
          </div>

          <div className="flex shrink-0 items-start gap-2.5">
            <div className="text-right">
              <p className="text-[20px] font-semibold tabular-nums tracking-tight text-fg sm:text-[22px]">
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

            {isEmbed ? (
              <button
                type="button"
                onClick={handleEmbedCloseClick}
                aria-label="Close payment window"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-fg-muted transition-colors hover:border-line-strong hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  aria-hidden="true"
                >
                  <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            ) : null}
          </div>
        </header>

        {/* Clean payer order summary (shown when items are attached) */}
        {items.length > 0 ? (
          <div className="rounded-xl border border-line bg-surface p-3 text-[12px]">
            <ul className="space-y-1.5">
              {items.map((item, idx) => (
                <li key={`${item.name}-${idx}`} className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-medium text-fg">
                      {item.name} × {item.quantity}
                    </span>
                    {item.category ? (
                      <span className="ml-1.5 inline-block rounded border border-line px-1.5 py-0.5 text-[10px] text-fg-subtle">
                        {item.category}
                      </span>
                    ) : null}
                  </div>
                  <span className="shrink-0 tabular-nums text-fg-muted">
                    {formatPaise(item.lineTotalPaise)}
                  </span>
                </li>
              ))}
              {otherChargesPaise > 0 ? (
                <li className="flex items-center justify-between gap-2 text-fg-muted">
                  <span>Other charges</span>
                  <span className="tabular-nums">{formatPaise(otherChargesPaise)}</span>
                </li>
              ) : null}
            </ul>
            <div className="mt-2 flex items-center justify-between border-t border-line pt-2 font-semibold text-fg">
              <span>Total</span>
              <span className="tabular-nums">{formatPaise(amountPaise)}</span>
            </div>
          </div>
        ) : null}

        {/* Close confirmation prompt inside embed iframe */}
        {isEmbed && confirmCloseOpen ? (
          <div
            role="alertdialog"
            aria-label="Confirm close payment"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line-strong bg-surface px-3.5 py-2.5"
          >
            <span className="text-[12.5px] font-medium text-fg">Close payment?</span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setConfirmCloseOpen(false)}
              >
                Continue paying
              </Button>
              <Button
                type="button"
                size="sm"
                variant="primary"
                onClick={() => postToParent("closed")}
              >
                Yes, close
              </Button>
            </div>
          </div>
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
                Payment confirmed for {description}.
                {!isEmbed && returnUrl ? " Returning to store…" : ""}
              </p>
            </div>
            {!isEmbed && returnUrl ? (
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
                This checkout window for {externalOrderId} has closed. Request a fresh payment from the store.
              </p>
            </div>
            {!isEmbed && returnUrl ? (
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
            <div className="flex flex-col items-center gap-3.5">
              <div className="qr-surface shadow-sm">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qrDataUrl}
                  alt={`UPI QR code to pay ${formatPaise(amountPaise)} to ${storeName}`}
                  width={200}
                  height={200}
                  className="block h-[200px] w-[200px]"
                />
              </div>

              <a
                href={upiLink}
                className="ds-btn ds-btn-primary inline-flex min-h-11 w-full items-center justify-center bg-accent px-5 text-[14px] font-medium text-on-accent transition-colors hover:bg-accent-hover"
              >
                Pay with UPI app
              </a>

              <div
                aria-hidden="true"
                className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2"
              >
                <span className="text-[11px] font-medium text-fg-muted">Pay with any UPI app</span>
                <div className="flex items-center gap-2">
                  {upiApps.map((app) =>
                    app.src ? (
                      <span
                        key={app.id}
                        className="inline-flex h-6 items-center justify-center rounded-md border border-line bg-ink px-1.5"
                      >
                        <Image
                          src={app.src}
                          alt=""
                          width={40}
                          height={20}
                          className="h-4 w-auto object-contain"
                        />
                      </span>
                    ) : (
                      <span
                        key={app.id}
                        className="inline-flex h-6 items-center rounded-md border border-line bg-ink-raised px-2 text-[10.5px] font-medium text-fg-muted"
                      >
                        {app.name}
                      </span>
                    ),
                  )}
                </div>
              </div>
            </div>

            <ol className="space-y-1 rounded-xl border border-line bg-surface p-3 text-[12px] leading-relaxed text-fg-muted">
              <li>1) Pay exact amount ({formatPaise(amountPaise)})</li>
              <li>2) Copy the 12-digit UTR / reference number from your UPI app</li>
              <li>3) Paste it below, check it, and confirm submit</li>
            </ol>

            {attemptsLeft <= 0 ? (
              <div
                role="alert"
                className="space-y-1.5 rounded-xl border border-danger/40 bg-surface p-4 text-center"
              >
                <p className="text-[13px] font-semibold text-danger">
                  No attempts left for this order. Contact the store support.
                </p>
                {utrSubmitted ? (
                  <p className="text-[12px] text-fg-muted">
                    {utrSuccessMessage ?? "Checking your latest submitted UTR…"}
                  </p>
                ) : null}
              </div>
            ) : utrSubmitted ? (
              <div
                role="status"
                aria-live="polite"
                className="space-y-3 rounded-xl border border-accent/40 bg-accent-soft p-3.5"
              >
                <div className="flex items-center gap-3">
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
                    <p className="text-[13px] font-medium text-fg">Waiting for confirmation</p>
                    <p className="text-[12px] text-fg-muted">
                      {utrSuccessMessage ?? "UTR received. Waiting for payment confirmation."}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setUtrSubmitted(false);
                    setConfirmingUtr(false);
                    setUtrError(null);
                    setTimeout(() => utrInputRef.current?.focus(), 0);
                  }}
                  className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-line-strong bg-surface px-4 text-[13px] font-medium text-fg transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  Entered wrong UTR? Try again ({attemptsLeft} of {MAX_UTR_ATTEMPTS} left)
                </button>
              </div>
            ) : confirmingUtr ? (
              <div
                role="region"
                aria-label="Confirm UTR number"
                className="space-y-3 rounded-xl border border-line-strong bg-surface p-4"
              >
                <p className="text-[12.5px] font-medium text-fg">
                  Check this UTR. Wrong UTR uses one attempt.
                </p>
                <div className="rounded-lg border border-line bg-ink px-3 py-2.5 text-center font-mono text-xl font-semibold tracking-[0.14em] text-fg">
                  {utrInput}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="md"
                    onClick={handleEditUtr}
                    disabled={submitting}
                  >
                    Edit
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    size="md"
                    onClick={() => void submitConfirmedUtr()}
                    disabled={submitting}
                  >
                    {submitting ? "Submitting…" : "Confirm and submit"}
                  </Button>
                </div>
                <p className="text-center font-mono text-[11px] text-fg-muted">
                  Attempts left: {attemptsLeft} of {MAX_UTR_ATTEMPTS}
                </p>
              </div>
            ) : (
              <form onSubmit={onPrepareUtrConfirm} className="space-y-3" noValidate>
                <p
                  role="note"
                  className="rounded-xl border border-line-strong bg-surface px-3.5 py-2.5 text-[12px] leading-relaxed text-fg"
                >
                  {formatUtrLimitWarning()}
                </p>

                <Field
                  label="12-digit UTR / reference number"
                  htmlFor="checkout-utr"
                  hint="Example: 412345678901"
                >
                  <input
                    ref={utrInputRef}
                    id="checkout-utr"
                    type="text"
                    inputMode="numeric"
                    maxLength={12}
                    pattern="\d{12}"
                    autoComplete="off"
                    required
                    value={utrInput}
                    onChange={(event) => {
                      setUtrInput(normalizeDigitsOnlyUtr(event.target.value));
                      setUtrError(null);
                    }}
                    placeholder="123456789012"
                    className={inputClass}
                  />
                </Field>

                <p className="font-mono text-[11.5px] text-fg-muted">
                  Attempts left: {attemptsLeft} of {MAX_UTR_ATTEMPTS}
                </p>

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
                  Continue
                </Button>
              </form>
            )}
          </>
        ) : null}

        {/* Payer safety note, support line, and Secured by footer */}
        <footer className="space-y-2.5 border-t border-line pt-3 text-center">
          <p className="text-[11px] leading-relaxed text-fg-subtle">
            Pay the exact amount shown. A different amount will not match automatically.
          </p>
          <p className="text-[11px] text-fg-muted">
            {supportEmail
              ? `Support: ${supportEmail}`
              : "Need help? Contact the store support team."}
          </p>
          <div className="flex items-center justify-center gap-2 pt-0.5 text-[11px] font-medium text-fg-subtle">
            <span>Secured by {BRAND.name}</span>
            <Logo size="sm" asLink={false} />
          </div>
        </footer>
      </div>
    </main>
  );
}
