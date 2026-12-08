"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { AdminCard, Field, StatusPill, Switch, inputClass, textareaClass } from "@/components/admin/form-controls";
import type { Faq, Feature, FeatureIcon } from "@/lib/types";

/**
 * Site settings editor.
 *
 * Owns a local draft, PATCHes only what changed (whole validated object — cheap
 * and keeps the server simple), then shows the revalidation result.
 *
 * `upiId` is editable and never echoed back in the response.
 */

const ICON_OPTIONS: Array<{ value: FeatureIcon; label: string }> = [
  { value: "bolt", label: "Bolt" },
  { value: "verify", label: "Verify" },
  { value: "shield", label: "Shield" },
  { value: "discord", label: "Discord" },
  { value: "percent", label: "Percent" },
  { value: "support", label: "Support" },
];

export interface SettingsDraft {
  siteName: string;
  heroTitle: string;
  heroSubtitle: string;
  announcementBar: { enabled: boolean; text: string; href: string };
  whatsappLink: string;
  discordLink: string;
  supportEmail: string;
  upiId: string;
  features: Feature[];
  faqs: Faq[];
}

export function SettingsForm({ initial }: { initial: SettingsDraft }) {
  const [draft, setDraft] = useState<SettingsDraft>(initial);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  function patch(update: Partial<SettingsDraft>) {
    setDraft((current) => ({ ...current, ...update }));
    setState("idle");
  }

  async function save() {
    setState("saving");
    setError(null);

    try {
      const response = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });

      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(data.error ?? "Save failed.");
        setState("error");
        return;
      }

      setState("saved");
    } catch {
      setError("Network error. Check your connection and try again.");
      setState("error");
    }
  }

  return (
    <div className="space-y-4 pb-24">
      <AdminCard
        title="Identity & hero"
        description="The first thing a visitor reads. Keep the headline under 90 characters so it stays two lines on mobile."
        actions={<StatusPill state={state} />}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Site name" htmlFor="siteName" hint="Used in the navbar, footer and metadata.">
            <input
              id="siteName"
              className={inputClass}
              value={draft.siteName}
              onChange={(event) => patch({ siteName: event.target.value })}
              maxLength={60}
            />
          </Field>

          <Field label="Support email" htmlFor="supportEmail">
            <input
              id="supportEmail"
              type="email"
              className={inputClass}
              value={draft.supportEmail}
              onChange={(event) => patch({ supportEmail: event.target.value })}
            />
          </Field>

          <Field
            label="Hero headline"
            htmlFor="heroTitle"
            className="sm:col-span-2"
            hint={`${draft.heroTitle.length} characters`}
          >
            <input
              id="heroTitle"
              className={inputClass}
              value={draft.heroTitle}
              onChange={(event) => patch({ heroTitle: event.target.value })}
              maxLength={160}
            />
          </Field>

          <Field
            label="Hero subtext"
            htmlFor="heroSubtitle"
            className="sm:col-span-2"
            hint={`${draft.heroSubtitle.length} characters`}
          >
            <textarea
              id="heroSubtitle"
              className={textareaClass}
              value={draft.heroSubtitle}
              onChange={(event) => patch({ heroSubtitle: event.target.value })}
              maxLength={320}
            />
          </Field>
        </div>
      </AdminCard>

      <AdminCard
        title="Announcement bar"
        description="A single line above the navbar. Use it for restocks or a short notice — not for paragraphs."
      >
        <div className="space-y-4">
          <Switch
            id="announcement-enabled"
            label="Show announcement bar"
            description="Toggling this re-flows the header immediately for all visitors."
            checked={draft.announcementBar.enabled}
            onChange={(enabled) =>
              patch({ announcementBar: { ...draft.announcementBar, enabled } })
            }
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Text" htmlFor="announcement-text" hint="Max 140 characters.">
              <input
                id="announcement-text"
                className={inputClass}
                value={draft.announcementBar.text}
                onChange={(event) =>
                  patch({ announcementBar: { ...draft.announcementBar, text: event.target.value } })
                }
                maxLength={140}
              />
            </Field>
            <Field label="Link" htmlFor="announcement-href" hint="Use /signup, /docs, or a full https:// URL.">
              <input
                id="announcement-href"
                className={inputClass}
                value={draft.announcementBar.href}
                onChange={(event) =>
                  patch({ announcementBar: { ...draft.announcementBar, href: event.target.value } })
                }
                maxLength={300}
              />
            </Field>
          </div>
        </div>
      </AdminCard>

      <AdminCard
        title="Support channels & payment"
        description="Buyers use these buttons across the hero, support banner and footer."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="WhatsApp link" htmlFor="whatsappLink" hint="https://wa.me/<number>?text=<prefilled>">
            <input
              id="whatsappLink"
              className={inputClass}
              value={draft.whatsappLink}
              onChange={(event) => patch({ whatsappLink: event.target.value })}
            />
          </Field>
          <Field label="Discord invite" htmlFor="discordLink" hint="https://discord.gg/<invite>">
            <input
              id="discordLink"
              className={inputClass}
              value={draft.discordLink}
              onChange={(event) => patch({ discordLink: event.target.value })}
            />
          </Field>
          <Field
            label="UPI ID"
            htmlFor="upiId"
            className="sm:col-span-2"
            hint="Private. Never returned by any public API — it only appears on the Phase 2 checkout page."
          >
            <input
              id="upiId"
              className={inputClass}
              value={draft.upiId}
              onChange={(event) => patch({ upiId: event.target.value })}
              autoComplete="off"
              spellCheck={false}
            />
          </Field>
        </div>
      </AdminCard>

      <AdminCard
        title="Feature cards"
        description="Six cards render in the features grid. Add up to twelve; extras beyond six wrap onto a second row."
      >
        <FeatureEditor
          features={draft.features}
          onChange={(features) => patch({ features })}
        />
      </AdminCard>

      <AdminCard
        title="FAQ"
        description="Order matters — the first question is open by default on the landing page."
      >
        <FaqEditor faqs={draft.faqs} onChange={(faqs) => patch({ faqs })} />
      </AdminCard>

      {error ? (
        <p role="alert" className="ds-input border border-line-strong bg-surface-hover px-3 py-2 text-[12px] text-fg">
          {error}
        </p>
      ) : null}

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-header backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-3 sm:px-6 lg:px-8">
          <p className="hidden text-[11.5px] text-fg-subtle sm:block">
            Saving revalidates the landing page instantly.
          </p>
          <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setDraft(initial);
                setState("idle");
                setError(null);
              }}
              disabled={state === "saving"}
            >
              Reset
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={save}
              disabled={state === "saving"}
              aria-busy={state === "saving"}
            >
              {state === "saving" ? "Saving…" : "Save changes"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function FeatureEditor({
  features,
  onChange,
}: {
  features: Feature[];
  onChange: (next: Feature[]) => void;
}) {
  function update(index: number, patchValue: Partial<Feature>) {
    onChange(features.map((feature, i) => (i === index ? { ...feature, ...patchValue } : feature)));
  }

  return (
    <div className="space-y-2.5">
      {features.map((feature, index) => (
        <div key={index} className="ds-input border border-line bg-surface p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
              Card {index + 1}
            </span>
            <button
              type="button"
              onClick={() => onChange(features.filter((_, i) => i !== index))}
              className="rounded-md px-2 py-1 text-[11px] text-fg-subtle transition-colors hover:bg-surface-hover hover:text-fg"
            >
              Remove
            </button>
          </div>

          <div className="mt-2 grid gap-2 sm:grid-cols-[140px_1fr]">
            <select
              aria-label={`Card ${index + 1} icon`}
              value={feature.icon}
              onChange={(event) => update(index, { icon: event.target.value as FeatureIcon })}
              className={inputClass}
            >
              {ICON_OPTIONS.map((option) => (
                <option key={option.value} value={option.value} className="bg-ink text-fg">
                  {option.label}
                </option>
              ))}
            </select>
            <input
              aria-label={`Card ${index + 1} title`}
              className={inputClass}
              value={feature.title}
              placeholder="Title"
              onChange={(event) => update(index, { title: event.target.value })}
              maxLength={60}
            />
          </div>

          <textarea
            aria-label={`Card ${index + 1} description`}
            className={`${textareaClass} mt-2 min-h-16`}
            value={feature.description}
            placeholder="One sentence, under 160 characters."
            onChange={(event) => update(index, { description: event.target.value })}
            maxLength={160}
          />
        </div>
      ))}

      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => onChange([...features, { icon: "bolt", title: "", description: "" }])}
        disabled={features.length >= 12}
      >
        Add feature card
      </Button>
    </div>
  );
}

function FaqEditor({ faqs, onChange }: { faqs: Faq[]; onChange: (next: Faq[]) => void }) {
  function update(index: number, patchValue: Partial<Faq>) {
    onChange(faqs.map((faq, i) => (i === index ? { ...faq, ...patchValue } : faq)));
  }

  return (
    <div className="space-y-2.5">
      {faqs.map((faq, index) => (
        <div key={index} className="ds-input border border-line bg-surface p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
              Question {index + 1}
            </span>
            <button
              type="button"
              onClick={() => onChange(faqs.filter((_, i) => i !== index))}
              className="rounded-md px-2 py-1 text-[11px] text-fg-subtle transition-colors hover:bg-surface-hover hover:text-fg"
            >
              Remove
            </button>
          </div>

          <input
            aria-label={`Question ${index + 1}`}
            className={`${inputClass} mt-2`}
            value={faq.question}
            placeholder="Question"
            onChange={(event) => update(index, { question: event.target.value })}
            maxLength={200}
          />
          <textarea
            aria-label={`Answer ${index + 1}`}
            className={`${textareaClass} mt-2 min-h-20`}
            value={faq.answer}
            placeholder="Answer"
            onChange={(event) => update(index, { answer: event.target.value })}
            maxLength={1200}
          />
        </div>
      ))}

      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => onChange([...faqs, { question: "", answer: "" }])}
        disabled={faqs.length >= 40}
      >
        Add question
      </Button>
    </div>
  );
}
