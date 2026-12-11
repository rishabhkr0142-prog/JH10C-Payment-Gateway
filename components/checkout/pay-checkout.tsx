"use client";

import Image from "next/image";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/ui/logo";
import { WhatsAppSupportLink } from "@/components/ui/whatsapp-support-link";
import { Field } from "@/components/admin/form-controls";
import { BRAND } from "@/lib/brand";
import {
  buildCheckoutPayerSupportMessage,
  buildErrorSupportMessage,
  formatShortOrderRef,
} from "@/lib/support";
import {
  DEFAULT_CHECKOUT_BRANDING,
  getCheckoutThemeCssVars,
  type CheckoutBrandingView,
} from "@/lib/checkout/branding";
import {
  buildCheckoutPostMessage,
  type CheckoutMessageType,
} from "@/lib/checkout/display";
import {
  formatUtrWarning,
  isValidUtrDigits,
  normalizeDigitsOnlyUtr,
} from "@/lib/checkout/utr-attempts";
import {
  CHECKING_PAYMENT_TITLE,
  DIFFERENT_UTR_HINT_MESSAGE,
  NOT_FOUND_YET_MESSAGE,
  UTR_NOT_FOUND_THRESHOLD_MS,
  getCheckoutPollIntervalMs,
} from "@/lib/checkout/utr-check-state";
import { sliceCompactOrderItems } from "@/lib/checkout/responsive-layout";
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
  initialUtrSubmittedAt?: string | null;
  initialAmountSeenWithDifferentUtr?: boolean;
  returnUrl: string | null;
  isEmbed: boolean;
  validatedParentOrigin: string | null;
  supportEmail: string;
  showOfficialWhatsAppIcon?: boolean;
  branding?: CheckoutBrandingView;
  previewMode?: boolean;
}

function formatTimer(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/** 16px+ min-h-11 input style to prevent iOS Safari zoom and maintain 44px touch target. */
const checkoutUtrInputClass =
  "ds-input min-h-11 w-full border border-line bg-surface px-3 text-[16px] leading-normal text-fg outline-none transition-colors placeholder:text-fg-subtle focus:border-line-strong focus:bg-surface-hover disabled:opacity-50";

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
  initialUtrSubmittedAt = null,
  initialAmountSeenWithDifferentUtr = false,
  returnUrl,
  isEmbed,
  validatedParentOrigin,
  supportEmail,
  showOfficialWhatsAppIcon = false,
  branding,
  previewMode = false,
}: CheckoutOrderProps) {
  const effectiveBranding: CheckoutBrandingView = branding ?? {
    ...DEFAULT_CHECKOUT_BRANDING,
    storeName: storeName || DEFAULT_CHECKOUT_BRANDING.storeName,
  };
  const effectiveStoreName = effectiveBranding.storeName || storeName || DEFAULT_CHECKOUT_BRANDING.storeName;
  const effectiveLogoUrl = effectiveBranding.logoUrl;
  const effectiveSupportLine = effectiveBranding.supportLine;

  const themeVars = useMemo(
    () => getCheckoutThemeCssVars(effectiveBranding) as CSSProperties,
    [effectiveBranding],
  );

  const initialSubmittedMs = useMemo(() => {
    if (!initialHasUtr) return null;
    if (initialUtrSubmittedAt) {
      const parsedMs = new Date(initialUtrSubmittedAt).getTime();
      if (Number.isFinite(parsedMs)) return parsedMs;
    }
    return Date.now();
  }, [initialHasUtr, initialUtrSubmittedAt]);

  const [status, setStatus] = useState<OrderStatus>(initialStatus);
  const [secondsLeft, setSecondsLeft] = useState<number>(initialSecondsLeft);
  const [utrInput, setUtrInput] = useState("");
  const [confirmingUtr, setConfirmingUtr] = useState(false);
  const [utrSubmitted, setUtrSubmitted] = useState<boolean>(initialHasUtr);
  const [utrSubmittedAtMs, setUtrSubmittedAtMs] = useState<number | null>(initialSubmittedMs);
  const [notFoundYet, setNotFoundYet] = useState<boolean>(() =>
    Boolean(
      initialHasUtr &&
        initialSubmittedMs !== null &&
        Date.now() - initialSubmittedMs >= UTR_NOT_FOUND_THRESHOLD_MS,
    ),
  );
  const [amountSeenWithDifferentUtr, setAmountSeenWithDifferentUtr] = useState<boolean>(
    Boolean(initialAmountSeenWithDifferentUtr),
  );
  const [submitting, setSubmitting] = useState(false);
  const [utrError, setUtrError] = useState<string | null>(null);
  const [utrSuccessMessage, setUtrSuccessMessage] = useState<string | null>(
    initialHasUtr ? CHECKING_PAYMENT_TITLE : null,
  );
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [itemsExpanded, setItemsExpanded] = useState(false);

  const sentTerminalRef = useRef<OrderStatus | null>(null);
  const utrInputRef = useRef<HTMLInputElement | null>(null);
  const { visibleItems, hiddenCount } = useMemo(
    () => sliceCompactOrderItems(items, itemsExpanded),
    [items, itemsExpanded],
  );

  // Sync QR disclosure default: collapsed under 640px mobile, expanded at >= 640px.
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(min-width: 640px)");
    setQrOpen(mq.matches);
    const onChange = (event: MediaQueryListEvent) => setQrOpen(event.matches);
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    }
    return undefined;
  }, []);

  const postToParent = useCallback(
    (type: CheckoutMessageType) => {
      if (previewMode || !isEmbed || !validatedParentOrigin) return;
      if (typeof window === "undefined" || window.parent === window) return;
      // Strict origin-scoped postMessage handshake (never "*").
      window.parent.postMessage(
        buildCheckoutPostMessage(type, orderId),
        validatedParentOrigin,
      );
    },
    [previewMode, isEmbed, validatedParentOrigin, orderId],
  );

  // Notify parent iframe host once when payment reaches a terminal state.
  useEffect(() => {
    if (previewMode || !isEmbed || !validatedParentOrigin) return;
    if (status === "paid" && sentTerminalRef.current !== "paid") {
      sentTerminalRef.current = "paid";
      postToParent("success");
    } else if (status === "expired" && sentTerminalRef.current !== "expired") {
      sentTerminalRef.current = "expired";
      postToParent("expired");
    }
  }, [previewMode, isEmbed, validatedParentOrigin, status, postToParent]);

  // On standalone full-page checkout (mobile redirect flow), return to the merchant's
  // returnUrl cleanly after payment confirmation while keeping a manual fallback link.
  useEffect(() => {
    if (previewMode || isEmbed || status !== "paid" || !returnUrl) return;
    const timer = setTimeout(() => {
      window.location.assign(returnUrl);
    }, 2200);
    return () => clearTimeout(timer);
  }, [previewMode, isEmbed, status, returnUrl]);

  const pollStatus = useCallback(async () => {
    if (previewMode) return;
    try {
      const response = await fetch(`/api/pay/${encodeURIComponent(orderId)}/status`, {
        cache: "no-store",
      });
      if (!response.ok) return;
      const data = (await response.json()) as {
        status?: OrderStatus;
        secondsLeft?: number;
        amountSeenWithDifferentUtr?: boolean;
      };
      if (typeof data.secondsLeft === "number") {
        setSecondsLeft(Math.max(0, data.secondsLeft));
      }
      if (typeof data.amountSeenWithDifferentUtr === "boolean") {
        setAmountSeenWithDifferentUtr(data.amountSeenWithDifferentUtr);
      }
      if (data.status) {
        setStatus(data.status);
      }
    } catch {
      /* ignore transient network glitches while polling */
    }
  }, [previewMode, orderId]);

  useEffect(() => {
    if (previewMode || status !== "pending") return;
    const tick = setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(tick);
  }, [previewMode, status]);

  useEffect(() => {
    if (previewMode) return;
    if (status === "pending" && secondsLeft === 0) {
      void pollStatus();
    }
  }, [previewMode, status, secondsLeft, pollStatus]);

  // Switch from "Checking your payment..." to neutral "not found yet" state after 8 seconds.
  useEffect(() => {
    if (previewMode || status !== "pending" || !utrSubmitted || notFoundYet || utrSubmittedAtMs === null) {
      return;
    }
    const remainingMs = Math.max(0, UTR_NOT_FOUND_THRESHOLD_MS - (Date.now() - utrSubmittedAtMs));
    const timer = setTimeout(() => {
      setNotFoundYet(true);
    }, remainingMs);
    return () => clearTimeout(timer);
  }, [previewMode, status, utrSubmitted, notFoundYet, utrSubmittedAtMs]);

  const pollIntervalMs = getCheckoutPollIntervalMs({
    status,
    utrSubmitted,
    notFoundYet,
    previewMode,
  });

  useEffect(() => {
    if (pollIntervalMs === null) return;

    let timer: ReturnType<typeof setInterval> | null = null;

    const startPolling = () => {
      if (timer || document.visibilityState === "hidden") return;
      timer = setInterval(() => {
        void pollStatus();
      }, pollIntervalMs);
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
  }, [pollIntervalMs, pollStatus]);

  function onPrepareUtrConfirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setUtrError(null);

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
    if (submitting) return;
    if (previewMode) {
      setConfirmingUtr(false);
      setUtrError("Preview mode only — live checkout submits this UTR for matching.");
      return;
    }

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
        retryAfterSeconds?: number;
        amountSeenWithDifferentUtr?: boolean;
      };

      if (!response.ok || !data.ok) {
        setConfirmingUtr(false);
        if (response.status === 429) {
          setUtrError(data.error ?? "Please wait a few seconds and try again.");
          return;
        }
        if (response.status === 409) {
          void pollStatus();
        }
        setUtrError(data.error ?? "Could not submit UTR.");
        return;
      }

      setConfirmingUtr(false);
      setUtrInput("");

      if (data.status === "paid") {
        setStatus("paid");
        return;
      }

      setUtrSubmitted(true);
      setNotFoundYet(false);
      setUtrSubmittedAtMs(Date.now());
      setAmountSeenWithDifferentUtr(Boolean(data.amountSeenWithDifferentUtr));
      setUtrSuccessMessage(
        data.message ?? CHECKING_PAYMENT_TITLE,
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

  const headerBlock = (
    <header className="flex items-start justify-between gap-2.5 border-b border-line pb-2.5">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {effectiveLogoUrl ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={effectiveLogoUrl}
            alt={`${effectiveStoreName} logo`}
            referrerPolicy="no-referrer"
            className="h-8 max-h-8 w-auto max-w-[84px] shrink-0 rounded-md border border-line bg-surface object-contain p-0.5"
          />
        ) : null}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[16px] font-semibold tracking-[-0.02em] text-fg sm:text-[18px]">
            {effectiveStoreName}
          </h1>
          <p className="truncate text-[12px] text-fg-muted">{description}</p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <div className="text-right">
          <p className="text-[18px] font-semibold tabular-nums tracking-tight text-fg sm:text-[20px]">
            {formatPaise(amountPaise)}
          </p>
          {status === "pending" ? (
            <Badge tone="line" className="mt-0.5 tabular-nums">
              Expires in {formatTimer(secondsLeft)}
            </Badge>
          ) : (
            <Badge tone={status === "paid" ? "solid" : "line"} className="mt-0.5 capitalize">
              {status}
            </Badge>
          )}
        </div>

        {isEmbed ? (
          <button
            type="button"
            onClick={handleEmbedCloseClick}
            aria-label="Close payment window"
            className={`inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-fg-muted transition-colors hover:border-line-strong hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              status === "pending" ? "min-[760px]:hidden" : ""
            }`}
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
  );

  const footerBlock = (
    <footer className="space-y-1 border-t border-line pt-2 text-center">
      <p className="text-[11px] leading-snug text-fg-subtle">
        Pay the exact amount shown. A different amount will not match automatically.
      </p>
      <p className="text-[11px] text-fg-muted">
        {effectiveSupportLine
          ? effectiveSupportLine
          : supportEmail
            ? `Support: ${supportEmail}`
            : "Need help? Contact the store support team."}
      </p>
      {!effectiveSupportLine ? (
        <div className="pt-0.5">
          <WhatsAppSupportLink
            message={buildCheckoutPayerSupportMessage({
              externalOrderId,
              orderId,
              amountPaise,
            })}
            label="Payment problem? WhatsApp support"
            variant="inline"
            showOfficialIcon={showOfficialWhatsAppIcon}
          />
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5 text-[11px] text-fg-subtle">
        <span className="font-medium">Secured by {BRAND.name}</span>
        <Logo size="sm" asLink={false} />
        <span aria-hidden="true">·</span>
        <Link
          href="/terms"
          target={isEmbed ? "_blank" : undefined}
          rel={isEmbed ? "noopener noreferrer" : undefined}
          className="underline underline-offset-4 hover:text-fg"
        >
          Terms
        </Link>
        <span aria-hidden="true">·</span>
        <Link
          href="/privacy"
          target={isEmbed ? "_blank" : undefined}
          rel={isEmbed ? "noopener noreferrer" : undefined}
          className="underline underline-offset-4 hover:text-fg"
        >
          Privacy
        </Link>
      </div>
    </footer>
  );

  return (
    <main
      style={themeVars}
      className={
        isEmbed
          ? "min-h-dvh w-full bg-ink text-fg min-[760px]:h-dvh min-[760px]:overflow-hidden"
          : "mx-auto flex min-h-dvh w-full max-w-[460px] flex-col justify-center bg-ink px-3 py-3 text-fg min-[760px]:max-w-[840px] min-[760px]:px-6 min-[760px]:py-4"
      }
    >
      <div
        className={
          isEmbed
            ? "flex min-h-dvh flex-col justify-between bg-ink-raised p-3.5 min-[760px]:h-full min-[760px]:min-h-0 min-[760px]:p-4"
            : "card flex flex-col justify-between p-4 shadow-2xl min-[760px]:max-h-[calc(100dvh-2rem)] min-[760px]:p-5"
        }
      >
        {status !== "pending" ? (
          <div className="mx-auto flex w-full max-w-[480px] flex-col gap-3.5">
            {headerBlock}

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
                    className="min-h-11"
                    onClick={() => setConfirmCloseOpen(false)}
                  >
                    Continue paying
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    className="min-h-11"
                    onClick={() => postToParent("closed")}
                  >
                    Yes, close
                  </Button>
                </div>
              </div>
            ) : null}

            {/* PAID STATE */}
            {status === "paid" ? (
              <div className="space-y-3 rounded-xl border border-success/40 bg-surface p-4 text-center">
                <div className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-full border border-success/40 bg-ink-raised text-success">
                  <svg
                    viewBox="0 0 24 24"
                    className="h-5 w-5"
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
            ) : (
              /* EXPIRED STATE — QR & pay button removed completely */
              <div className="space-y-3 rounded-xl border border-danger/40 bg-surface p-4 text-center">
                <div className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-full border border-danger/40 bg-ink-raised text-danger">
                  <svg
                    viewBox="0 0 24 24"
                    className="h-5 w-5"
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
                  <h2 className="text-lg font-semibold text-danger">
                    Order expired. Please start a new payment.
                  </h2>
                  <p className="mt-1 text-[13px] text-fg-muted">
                    This checkout window for {externalOrderId} has closed.
                  </p>
                  <div className="mt-2">
                    <WhatsAppSupportLink
                      message={buildErrorSupportMessage(
                        `Order expired (${formatShortOrderRef(externalOrderId, orderId)})`,
                      )}
                      variant="inline"
                      showOfficialIcon={showOfficialWhatsAppIcon}
                    />
                  </div>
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
            )}

            {footerBlock}
          </div>
        ) : (
          /* PENDING STATE: two-column layout at >= 760px, single column with sticky UTR bar on phones */
          <div className="grid grid-cols-1 gap-3 min-[760px]:min-h-0 min-[760px]:flex-1 min-[760px]:grid-cols-2 min-[760px]:gap-5">
            {/* LEFT COLUMN: Header, compact item summary, QR + UPI app CTA & logos */}
            <div className="flex flex-col justify-between gap-2.5 min-[760px]:min-h-0">
              <div className="space-y-2.5">
                {headerBlock}

                {isEmbed && confirmCloseOpen ? (
                  <div
                    role="alertdialog"
                    aria-label="Confirm close payment"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line-strong bg-surface px-3 py-2 min-[760px]:hidden"
                  >
                    <span className="text-[12px] font-medium text-fg">Close payment?</span>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        className="min-h-11"
                        onClick={() => setConfirmCloseOpen(false)}
                      >
                        Continue paying
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        className="min-h-11"
                        onClick={() => postToParent("closed")}
                      >
                        Yes, close
                      </Button>
                    </div>
                  </div>
                ) : null}

                {/* Compact Order Summary (max 3 items before expand toggle) */}
                {items.length > 0 ? (
                  <div className="rounded-xl border border-line bg-surface px-3 py-2 text-[11.5px]">
                    <ul className="space-y-1">
                      {visibleItems.map((item, idx) => (
                        <li
                          key={`${item.name}-${idx}`}
                          className="flex items-center justify-between gap-2"
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate font-medium text-fg">
                              {item.name} × {item.quantity}
                            </span>
                            {item.category ? (
                              <span className="shrink-0 rounded border border-line px-1 py-0.2 text-[9.5px] text-fg-subtle">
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

                    {items.length > 3 ? (
                      <button
                        type="button"
                        aria-expanded={itemsExpanded}
                        onClick={() => setItemsExpanded((prev) => !prev)}
                        className="mt-1 inline-flex min-h-7 items-center text-[11px] font-medium text-accent-fg underline underline-offset-4 hover:opacity-85"
                      >
                        {itemsExpanded ? "Show fewer" : `+${hiddenCount} more`}
                      </button>
                    ) : null}

                    <div className="mt-1.5 flex items-center justify-between border-t border-line pt-1.5 font-semibold text-fg">
                      <span>Total</span>
                      <span className="tabular-nums">{formatPaise(amountPaise)}</span>
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Payment Controls: On mobile (<640px) Pay CTA + logos appear above collapsed QR toggle; at >= 640px QR appears above Pay CTA */}
              <div className="flex flex-col items-center gap-2">
                <div className="order-1 w-full space-y-1.5 min-[640px]:order-2">
                  <a
                    href={upiLink}
                    className="ds-btn ds-btn-primary inline-flex min-h-11 w-full items-center justify-center bg-accent px-5 text-[14px] font-medium text-on-accent transition-colors hover:bg-accent-hover"
                  >
                    Pay with UPI app
                  </a>

                  <div
                    aria-hidden="true"
                    className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-2.5 py-1.5"
                  >
                    <span className="text-[11px] font-medium text-fg-muted">Pay with any UPI app</span>
                    <div className="flex items-center gap-1.5">
                      {upiApps.map((app) =>
                        app.src ? (
                          <span
                            key={app.id}
                            className="inline-flex h-6 items-center justify-center rounded-md border border-line bg-ink px-1.5"
                          >
                            <Image
                              src={app.src}
                              alt=""
                              width={36}
                              height={18}
                              className="h-3.5 w-auto object-contain"
                            />
                          </span>
                        ) : (
                          <span
                            key={app.id}
                            className="inline-flex h-6 items-center rounded-md border border-line bg-ink-raised px-2 text-[10px] font-medium text-fg-muted"
                          >
                            {app.name}
                          </span>
                        ),
                      )}
                    </div>
                  </div>
                </div>

                {/* Collapsible QR toggle on phones (<640px); always expanded above 640px */}
                <div className="order-2 flex w-full flex-col items-center gap-2 min-[640px]:order-1">
                  <button
                    type="button"
                    aria-expanded={qrOpen}
                    aria-controls="checkout-qr-box"
                    onClick={() => setQrOpen((prev) => !prev)}
                    className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 text-[13px] font-medium text-fg transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent min-[640px]:hidden"
                  >
                    <span>{qrOpen ? "Hide QR code" : "Show QR code"}</span>
                    <svg
                      viewBox="0 0 24 24"
                      className={`h-4 w-4 transition-transform motion-reduce:transition-none ${qrOpen ? "rotate-180" : ""}`}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2}
                      aria-hidden="true"
                    >
                      <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>

                  <div
                    id="checkout-qr-box"
                    className={`qr-surface shadow-sm ${qrOpen ? "flex" : "hidden min-[640px]:flex"}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={qrDataUrl}
                      alt={`UPI QR code to pay ${formatPaise(amountPaise)} to ${effectiveStoreName}`}
                      width={156}
                      height={156}
                      className="block h-[148px] w-[148px] min-[760px]:h-[156px] min-[760px]:w-[156px]"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN: Steps, warning, feedback, sticky bottom UTR controls, and footer */}
            <div className="flex flex-col justify-between gap-2 min-[760px]:min-h-0 min-[760px]:border-l min-[760px]:border-line min-[760px]:pl-5">
              {/* Desktop embed close row */}
              {isEmbed ? (
                <div className="order-1 hidden shrink-0 items-center justify-between gap-2 min-[760px]:flex">
                  <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
                    Payment Verification
                  </span>
                  <button
                    type="button"
                    onClick={handleEmbedCloseClick}
                    aria-label="Close payment window"
                    className="-my-1.5 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-fg-muted transition-colors hover:border-line-strong hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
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
                </div>
              ) : null}

              {/* Scrollable instructions & confirm-close banner */}
              <div className="order-1 space-y-2 min-[760px]:order-2 min-[760px]:min-h-0 min-[760px]:flex-1 min-[760px]:overflow-y-auto min-[760px]:pr-0.5">
                {isEmbed && confirmCloseOpen ? (
                  <div
                    role="alertdialog"
                    aria-label="Confirm close payment"
                    className="hidden flex-wrap items-center justify-between gap-2 rounded-xl border border-line-strong bg-surface px-3 py-2 min-[760px]:flex"
                  >
                    <span className="text-[12px] font-medium text-fg">Close payment?</span>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        className="min-h-11"
                        onClick={() => setConfirmCloseOpen(false)}
                      >
                        Continue paying
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        className="min-h-11"
                        onClick={() => postToParent("closed")}
                      >
                        Yes, close
                      </Button>
                    </div>
                  </div>
                ) : null}

                <ol className="space-y-0.5 rounded-xl border border-line bg-surface px-3 py-2 text-[11.5px] leading-snug text-fg-muted">
                  <li>1) Pay exact amount ({formatPaise(amountPaise)})</li>
                  <li>2) Copy the 12-digit UTR / reference number from your UPI app</li>
                  <li>3) Paste it below, check it, and confirm submit</li>
                </ol>

                {!utrSubmitted && !confirmingUtr ? (
                  <p
                    role="note"
                    className="rounded-xl border border-line-strong bg-surface px-3 py-2 text-[11.5px] leading-snug text-fg"
                  >
                    {formatUtrWarning()}
                  </p>
                ) : null}
              </div>

              {/* Sticky bottom UTR area: always visible on mobile (<760px) and bottom of right column on desktop (>=760px) */}
              <div className="sticky bottom-0 z-10 order-3 shrink-0 -mx-1 border-t border-line bg-ink-raised/95 px-1 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur-sm min-[760px]:static min-[760px]:mx-0 min-[760px]:border-t-0 min-[760px]:bg-transparent min-[760px]:p-0 min-[760px]:backdrop-blur-none">
                {utrSubmitted ? (
                  <div
                    role="status"
                    aria-live="polite"
                    className={
                      notFoundYet
                        ? "space-y-2.5 rounded-xl border border-line-strong bg-surface p-3"
                        : "space-y-2.5 rounded-xl border border-accent/40 bg-accent-soft p-3"
                    }
                  >
                    {notFoundYet ? (
                      <div className="space-y-1">
                        <p className="text-[12.5px] font-medium leading-snug text-fg">
                          {NOT_FOUND_YET_MESSAGE}
                        </p>
                        <p className="text-[11px] text-fg-muted">
                          Checking in background while timer runs…
                        </p>
                      </div>
                    ) : (
                      <div className="flex items-center gap-3">
                        <span
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center"
                          aria-hidden="true"
                        >
                          <svg
                            viewBox="0 0 24 24"
                            className="h-5 w-5 animate-spin text-accent-fg motion-reduce:hidden"
                            fill="none"
                          >
                            <circle
                              cx="12"
                              cy="12"
                              r="9"
                              stroke="currentColor"
                              strokeOpacity="0.25"
                              strokeWidth="2.5"
                            />
                            <path
                              d="M12 3a9 9 0 0 1 9 9"
                              stroke="currentColor"
                              strokeWidth="2.5"
                              strokeLinecap="round"
                            />
                          </svg>
                          <span className="hidden font-mono text-[11px] text-accent-fg motion-reduce:inline">
                            ...
                          </span>
                        </span>
                        <div>
                          <p className="text-[13px] font-medium text-fg">
                            {CHECKING_PAYMENT_TITLE}
                          </p>
                          <p className="text-[11.5px] text-fg-muted">
                            {utrSuccessMessage && utrSuccessMessage !== CHECKING_PAYMENT_TITLE
                              ? utrSuccessMessage
                              : "Matching your UTR and exact amount."}
                          </p>
                        </div>
                      </div>
                    )}

                    {amountSeenWithDifferentUtr ? (
                      <p
                        role="note"
                        className="rounded-lg border border-line-strong bg-ink-raised px-2.5 py-1.5 text-[11.5px] leading-snug text-fg"
                      >
                        {DIFFERENT_UTR_HINT_MESSAGE}
                      </p>
                    ) : null}

                    {notFoundYet || amountSeenWithDifferentUtr ? (
                      <button
                        type="button"
                        onClick={() => {
                          setUtrSubmitted(false);
                          setNotFoundYet(false);
                          setUtrSubmittedAtMs(null);
                          setAmountSeenWithDifferentUtr(false);
                          setConfirmingUtr(false);
                          setUtrError(null);
                          setTimeout(() => utrInputRef.current?.focus(), 0);
                        }}
                        className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-line-strong bg-surface px-4 text-[13px] font-medium text-fg transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        Enter UTR again
                      </button>
                    ) : null}
                  </div>
                ) : confirmingUtr ? (
                  <div
                    role="region"
                    aria-label="Confirm UTR number"
                    className="space-y-2.5 rounded-xl border border-line-strong bg-surface p-3"
                  >
                    <p className="text-[12px] font-medium text-fg">
                      Check this UTR before submitting.
                    </p>
                    <div className="rounded-lg border border-line bg-ink px-3 py-2 text-center font-mono text-lg font-semibold tracking-[0.14em] text-fg">
                      {utrInput}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        size="md"
                        className="min-h-11"
                        onClick={handleEditUtr}
                        disabled={submitting}
                      >
                        Edit
                      </Button>
                      <Button
                        type="button"
                        variant="primary"
                        size="md"
                        className="min-h-11"
                        onClick={() => void submitConfirmedUtr()}
                        disabled={submitting}
                      >
                        {submitting ? "Submitting…" : "Confirm and submit"}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={onPrepareUtrConfirm} className="space-y-2" noValidate>
                    <Field label="12-digit UTR / reference number" htmlFor="checkout-utr">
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
                        onFocus={(event) => {
                          event.currentTarget.scrollIntoView({
                            block: "nearest",
                            behavior: "smooth",
                          });
                        }}
                        onChange={(event) => {
                          setUtrInput(normalizeDigitsOnlyUtr(event.target.value));
                          setUtrError(null);
                        }}
                        placeholder="12-digit UTR (e.g. 412345678901)"
                        className={checkoutUtrInputClass}
                      />
                    </Field>

                    {utrError ? (
                      <p
                        role="alert"
                        className="ds-input border border-danger/40 bg-surface-hover px-3 py-1.5 text-[12px] font-medium text-danger"
                      >
                        {utrError}
                      </p>
                    ) : null}

                    <Button
                      type="submit"
                      variant="secondary"
                      size="md"
                      className="min-h-11 w-full"
                      disabled={submitting}
                    >
                      Continue
                    </Button>
                  </form>
                )}
              </div>

              {/* Small print + Secured by + Terms/Privacy footer (sits before sticky bar on phones, bottom on desktop) */}
              <div className="order-2 min-[760px]:order-4 shrink-0">{footerBlock}</div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
