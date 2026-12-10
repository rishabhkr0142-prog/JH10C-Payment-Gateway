"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { ActionProgress, useActionProgress } from "@/components/ui/action-progress";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, inputClass } from "@/components/admin/form-controls";
import { PayCheckout } from "@/components/checkout/pay-checkout";
import { TwoFactorSetupNotice, useStepUpAction } from "@/components/merchant/step-up-modal";
import {
  BRANDING_COOLDOWN_HOURS,
  CURATED_BRAND_SWATCHES,
  DEFAULT_BRAND_COLOR_DARK,
  DEFAULT_BRAND_COLOR_LIGHT,
  MAX_LOGO_URL_LENGTH,
  MAX_SUPPORT_LINE_LENGTH,
  type CheckoutBrandingView,
  validateBrandColorContrast,
  validateCheckoutBrandingPayload,
} from "@/lib/checkout/branding";
import type { CheckoutThemeMode } from "@/lib/models/gateway-types";

function formatLocalDateTime(iso: string | null): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return iso;
  }
}

export function CheckoutDesignEditor({
  initialBranding,
  initialNextChangeAt,
  initialInCooldown,
  isSuperAdmin,
  previewQrDataUrl,
  supportEmail,
}: {
  initialBranding: CheckoutBrandingView;
  initialNextChangeAt: string | null;
  initialInCooldown: boolean;
  isSuperAdmin: boolean;
  previewQrDataUrl: string;
  supportEmail: string;
}) {
  const router = useRouter();
  const { needs2faSetup, executeWithStepUp, stepUpModal } = useStepUpAction();
  const saveProgress = useActionProgress(2000);

  const [storeName, setStoreName] = useState(initialBranding.storeName);
  const [logoUrl, setLogoUrl] = useState(initialBranding.logoUrl);
  const [brandColor, setBrandColor] = useState(initialBranding.brandColor);
  const [mode, setMode] = useState<CheckoutThemeMode>(initialBranding.mode);
  const [supportLine, setSupportLine] = useState(initialBranding.supportLine);
  const [nextChangeAt, setNextChangeAt] = useState<string | null>(initialNextChangeAt);
  const [inCooldown, setInCooldown] = useState<boolean>(initialInCooldown && !isSuperAdmin);
  const [saving, setSaving] = useState(false);

  const colorValidation = useMemo(
    () => validateBrandColorContrast(brandColor, mode),
    [brandColor, mode],
  );

  const livePreviewBranding = useMemo<CheckoutBrandingView>(() => {
    const safeName = storeName.replace(/\s+/g, " ").trim() || initialBranding.storeName || "Your Store";
    const safeColor = colorValidation.ok
      ? colorValidation.hex
      : mode === "light"
        ? DEFAULT_BRAND_COLOR_LIGHT
        : DEFAULT_BRAND_COLOR_DARK;
    const safeButtonText = colorValidation.ok
      ? colorValidation.buttonTextColor
      : mode === "light"
        ? "#ffffff"
        : "#000000";

    return {
      storeName: safeName.slice(0, 60),
      logoUrl: logoUrl.trim(),
      brandColor: safeColor,
      buttonTextColor: safeButtonText,
      mode,
      supportLine: supportLine.replace(/\s+/g, " ").trim().slice(0, MAX_SUPPORT_LINE_LENGTH),
      updatedAt: initialBranding.updatedAt,
    };
  }, [
    storeName,
    logoUrl,
    mode,
    supportLine,
    colorValidation,
    initialBranding.storeName,
    initialBranding.updatedAt,
  ]);

  const controlsLocked = !isSuperAdmin && inCooldown;

  async function submitBranding(payload: Record<string, unknown>, successMsg: string) {
    saveProgress.reset();

    if (payload.reset !== true) {
      const localCheck = validateCheckoutBrandingPayload(payload, initialBranding.storeName);
      if (!localCheck.ok) {
        saveProgress.fail(localCheck.error, "checking");
        return;
      }
    }

    setSaving(true);
    saveProgress.start();
    try {
      const response = await executeWithStepUp(
        () =>
          fetch("/api/dashboard/checkout-design", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          }),
        { onPhase: (p) => saveProgress.setPhase(p) },
      );

      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        message?: string;
        nextChangeAt?: string | null;
        inCooldown?: boolean;
        isSuperAdmin?: boolean;
        checkoutBranding?: CheckoutBrandingView;
      };

      if (data.error === "STEP_UP_REQUIRED") {
        saveProgress.fail("Two-factor verification cancelled.", "verifying_2fa");
        return;
      }
      if (data.error === "2FA_REQUIRED_SETUP") {
        saveProgress.fail("Enable 2FA first in merchant settings.", "checking");
        return;
      }

      if (response.status === 429 && data.error === "COOLDOWN") {
        setInCooldown(true);
        if (data.nextChangeAt) {
          setNextChangeAt(data.nextChangeAt);
        }
        saveProgress.fail(
          data.nextChangeAt
            ? `You can change this again on ${formatLocalDateTime(data.nextChangeAt)}.`
            : `Checkout design can only be changed once every ${BRANDING_COOLDOWN_HOURS} hours.`,
          "working",
        );
        return;
      }

      if (!response.ok || !data.ok) {
        saveProgress.fail(data.message ?? data.error ?? "Could not save checkout design.", "working");
        return;
      }

      if (data.checkoutBranding) {
        setStoreName(data.checkoutBranding.storeName);
        setLogoUrl(data.checkoutBranding.logoUrl);
        setBrandColor(data.checkoutBranding.brandColor);
        setMode(data.checkoutBranding.mode);
        setSupportLine(data.checkoutBranding.supportLine);
      }

      if (!data.isSuperAdmin && data.nextChangeAt) {
        setNextChangeAt(data.nextChangeAt);
        setInCooldown(Boolean(data.inCooldown));
      }

      saveProgress.setPhase("refreshing");
      router.refresh();
      saveProgress.succeed(successMsg);
    } catch {
      saveProgress.fail("Network error while saving checkout design.", "working");
    } finally {
      setSaving(false);
    }
  }

  async function onSubmitForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await submitBranding(
      {
        storeName,
        logoUrl,
        brandColor,
        mode,
        supportLine,
      },
      "Done: Checkout design updated.",
    );
  }

  async function onResetDefault() {
    await submitBranding({ reset: true }, "Done: Checkout design reset to default.");
  }

  function handleModeSwitch(nextMode: CheckoutThemeMode) {
    setMode(nextMode);
    saveProgress.reset();
    // Help pick a valid starting accent if switching between monochrome defaults.
    if (nextMode === "light" && brandColor.toLowerCase() === "#ffffff") {
      setBrandColor(DEFAULT_BRAND_COLOR_LIGHT);
    } else if (nextMode === "dark" && brandColor.toLowerCase() === "#000000") {
      setBrandColor(DEFAULT_BRAND_COLOR_DARK);
    }
  }

  return (
    <div className="space-y-4">
      {stepUpModal}

      <TwoFactorSetupNotice visible={needs2faSetup} />

      {isSuperAdmin ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line-strong bg-surface px-4 py-3 text-[12.5px] text-fg">
          <span>
            <strong className="font-semibold">No cooldown for super admin</strong> — changes apply
            immediately without waiting 72 hours.
          </span>
          <Badge tone="solid">Super admin</Badge>
        </div>
      ) : controlsLocked && nextChangeAt ? (
        <div
          role="status"
          className="rounded-xl border border-line-strong bg-surface px-4 py-3 text-[13px] text-fg"
        >
          <p className="font-medium">72-hour change cooldown active</p>
          <p className="mt-0.5 text-[12.5px] text-fg-muted">
            You can change this again on {formatLocalDateTime(nextChangeAt)}.
          </p>
        </div>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_440px]">
        {/* Customization Form */}
        <section className="card min-w-0 p-5" aria-labelledby="checkout-design-form-heading">
          <header className="border-b border-line pb-4">
            <h2
              id="checkout-design-form-heading"
              className="text-[15px] font-semibold tracking-[-0.015em] text-fg"
            >
              Appearance &amp; store details
            </h2>
            <p className="mt-1 text-[12.5px] leading-relaxed text-fg-muted">
              Changes apply to both hosted <code className="font-mono text-fg">/pay/[id]</code>{" "}
              pages and popup checkout modals. Protected by 2FA step-up ({BRANDING_COOLDOWN_HOURS}
              -hour cooldown between updates).
            </p>
          </header>

          <form onSubmit={onSubmitForm} className="mt-4 space-y-4">
            <Field
              label="Store name"
              htmlFor="design-store-name"
              hint="2 to 60 characters. Shared with your Merchant Settings store name."
            >
              <input
                id="design-store-name"
                type="text"
                maxLength={60}
                required
                disabled={saving || controlsLocked}
                value={storeName}
                onChange={(e) => {
                  setStoreName(e.target.value);
                  saveProgress.reset();
                }}
                placeholder="Acme Digital Store"
                className={inputClass}
              />
            </Field>

            <Field
              label="Logo image URL (optional)"
              htmlFor="design-logo-url"
              hint="HTTPS image URL only (PNG/JPG/WebP, max 300 chars; file uploads are not configured). Loaded with no-referrer."
            >
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  id="design-logo-url"
                  type="url"
                  maxLength={MAX_LOGO_URL_LENGTH}
                  disabled={saving || controlsLocked}
                  value={logoUrl}
                  onChange={(e) => {
                    setLogoUrl(e.target.value);
                    saveProgress.reset();
                  }}
                  placeholder="https://cdn.example.com/store-logo.png"
                  className={inputClass}
                />
                {logoUrl ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={saving || controlsLocked}
                    onClick={() => {
                      setLogoUrl("");
                      saveProgress.reset();
                    }}
                  >
                    Clear
                  </Button>
                ) : null}
              </div>
            </Field>

            <div className="space-y-2">
              <span className="block text-[12.5px] font-medium text-fg">Checkout theme mode</span>
              <div className="grid grid-cols-2 gap-2.5">
                {(["dark", "light"] as const).map((choice) => {
                  const selected = mode === choice;
                  return (
                    <button
                      key={choice}
                      type="button"
                      disabled={saving || controlsLocked}
                      onClick={() => handleModeSwitch(choice)}
                      aria-pressed={selected}
                      className={`flex min-h-11 items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50 ${
                        selected
                          ? "border-accent bg-accent-soft text-fg"
                          : "border-line bg-surface text-fg-muted hover:bg-surface-hover"
                      }`}
                    >
                      <span className="capitalize">{choice} mode</span>
                      <span
                        aria-hidden="true"
                        className={`h-4 w-4 rounded-full border border-line-strong ${
                          choice === "dark" ? "bg-black" : "bg-white"
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="design-brand-color-hex" className="text-[12.5px] font-medium text-fg">
                  Brand button color
                </label>
                <span
                  className={`font-mono text-[11px] ${
                    colorValidation.ok ? "text-fg-muted" : "font-semibold text-danger"
                  }`}
                >
                  {colorValidation.ok
                    ? `Contrast ${colorValidation.ratio}:1 · WCAG AA pass`
                    : colorValidation.ratio
                      ? `Contrast ${colorValidation.ratio}:1 · Too low (< 4.5:1)`
                      : "Invalid hex"}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <input
                  type="color"
                  aria-label="Pick brand color"
                  disabled={saving || controlsLocked}
                  value={/^#[0-9a-fA-F]{6}$/.test(brandColor) ? brandColor : "#047857"}
                  onChange={(e) => {
                    setBrandColor(e.target.value.toLowerCase());
                    saveProgress.reset();
                  }}
                  className="h-10 w-14 shrink-0 cursor-pointer rounded-lg border border-line bg-surface p-1 disabled:cursor-not-allowed disabled:opacity-50"
                />
                <input
                  id="design-brand-color-hex"
                  type="text"
                  maxLength={7}
                  disabled={saving || controlsLocked}
                  value={brandColor}
                  onChange={(e) => {
                    setBrandColor(e.target.value);
                    saveProgress.reset();
                  }}
                  placeholder="#047857"
                  className={`${inputClass} max-w-[140px] font-mono`}
                />
              </div>

              {!colorValidation.ok ? (
                <p role="alert" className="text-[12px] font-medium text-danger">
                  {colorValidation.error}
                </p>
              ) : null}

              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {CURATED_BRAND_SWATCHES.map((swatch) => {
                  const swatchCheck = validateBrandColorContrast(swatch.hex, mode);
                  return (
                    <button
                      key={swatch.hex}
                      type="button"
                      disabled={saving || controlsLocked || !swatchCheck.ok}
                      title={swatch.label}
                      aria-label={`${swatch.label} (${swatch.hex})`}
                      onClick={() => {
                        setBrandColor(swatch.hex);
                        saveProgress.reset();
                      }}
                      className={`inline-flex h-7 w-7 items-center justify-center rounded-full border transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-30 ${
                        brandColor.toLowerCase() === swatch.hex
                          ? "border-accent ring-2 ring-accent/50"
                          : "border-line-strong"
                      }`}
                      style={{ backgroundColor: swatch.hex }}
                    />
                  );
                })}
              </div>
            </div>

            <Field
              label="Support line (optional)"
              htmlFor="design-support-line"
              hint={`${supportLine.trim().length}/${MAX_SUPPORT_LINE_LENGTH} characters. Plain text only shown in the footer.`}
            >
              <input
                id="design-support-line"
                type="text"
                maxLength={MAX_SUPPORT_LINE_LENGTH}
                disabled={saving || controlsLocked}
                value={supportLine}
                onChange={(e) => {
                  setSupportLine(e.target.value);
                  saveProgress.reset();
                }}
                placeholder="Need help? Telegram @yourstore or support@example.com"
                className={inputClass}
              />
            </Field>

            <div className="rounded-xl border border-line bg-surface p-3.5 text-[12px] leading-relaxed text-fg-muted">
              <strong className="font-medium text-fg">Fixed checkout safeguards:</strong> Amount,
              expiry timer, UPI QR, &ldquo;Pay with UPI app&rdquo; + logos, &ldquo;Pay exact amount&rdquo;
              warning, UTR warning/confirm flow, &ldquo;Secured by JH10CPAY.ONLINE&rdquo;, and Terms /
              Privacy links always remain visible to buyers.
            </div>

            <ActionProgress
              progress={saveProgress}
              refreshLabel="Updating checkout"
              onRetry={() =>
                void submitBranding(
                  { storeName, logoUrl, brandColor, mode, supportLine },
                  "Done: Checkout design updated.",
                )
              }
            />

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <Button
                type="submit"
                variant="primary"
                size="md"
                disabled={saving || controlsLocked || !colorValidation.ok}
              >
                {saving ? "Saving…" : "Save changes"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="md"
                disabled={saving || controlsLocked}
                onClick={() => void onResetDefault()}
              >
                Reset to default
              </Button>
            </div>
          </form>
        </section>

        {/* Live 420px Real Checkout Preview */}
        <section className="space-y-3" aria-labelledby="checkout-preview-heading">
          <div className="flex items-center justify-between">
            <div>
              <h2
                id="checkout-preview-heading"
                className="text-[14px] font-semibold tracking-[-0.015em] text-fg"
              >
                Live payer preview
              </h2>
              <p className="text-[12px] text-fg-muted">Real checkout component (420px frame)</p>
            </div>
            <Badge tone="line">~420px</Badge>
          </div>

          <div className="mx-auto w-full max-w-[420px] overflow-hidden rounded-2xl border border-line-strong shadow-xl">
            <PayCheckout
              previewMode={true}
              orderId="preview_order_1"
              externalOrderId="ORD-SAMPLE-300"
              storeName={livePreviewBranding.storeName}
              description="Order ORD-SAMPLE-300"
              items={[
                {
                  name: "Pro Plan",
                  category: "Digital",
                  quantity: 1,
                  unitAmountPaise: 30000,
                  lineTotalPaise: 30000,
                },
              ]}
              otherChargesPaise={0}
              upiApps={[
                { id: "gpay", name: "GPay", src: "/upi-apps/gpay.svg" },
                { id: "phonepe", name: "PhonePe", src: "/upi-apps/phonepe.svg" },
                { id: "paytm", name: "Paytm", src: "/upi-apps/paytm.svg" },
              ]}
              amountPaise={30000}
              initialStatus="pending"
              expiresAt={new Date(Date.now() + 300_000).toISOString()}
              initialSecondsLeft={300}
              upiLink="upi://pay?pa=store@fam&pn=Preview&am=300.00&cu=INR&tn=ORD-SAMPLE-300"
              qrDataUrl={previewQrDataUrl}
              initialHasUtr={false}
              returnUrl={null}
              isEmbed={true}
              validatedParentOrigin={null}
              supportEmail={supportEmail}
              branding={livePreviewBranding}
            />
          </div>
        </section>
      </div>
    </div>
  );
}
