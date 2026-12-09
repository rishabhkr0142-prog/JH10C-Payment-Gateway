"use client";

import { useState, type FormEvent } from "react";
import { AdminCard, textareaClass } from "@/components/admin/form-controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { AdminReview } from "@/lib/types";
import { BRAND } from "@/lib/brand";
import { cn } from "@/lib/utils";

/**
 * Merchant review submission panel.
 *
 * Enforces the server rules in the UI too:
 *   - Requires >= 1 real `paid` order
 *   - One review per merchant
 *   - Plain text (max 500 chars), rating 1-5
 */
export function ReviewPanel({
  paidCount,
  initialReview,
  displayName,
}: {
  paidCount: number;
  initialReview: AdminReview | null;
  displayName: string;
}) {
  const [review, setReview] = useState<AdminReview | null>(initialReview);
  const [rating, setRating] = useState<number>(5);
  const [text, setText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const response = await fetch("/api/merchant/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating, text }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        review?: AdminReview;
      };

      if (!response.ok || !data.review) {
        setError(data.error ?? "Could not submit your review.");
        return;
      }

      setReview(data.review);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (review) {
    return (
      <AdminCard
        title="Your merchant review"
        description="One review per store. Approved reviews appear on the public homepage."
        actions={<Badge tone={review.status === "approved" ? "solid" : "line"}>{review.status}</Badge>}
      >
        <div className="space-y-2">
          <p className="font-mono text-[12px] text-fg-muted">
            {"★".repeat(review.rating)}
            {"☆".repeat(5 - review.rating)} ({review.rating}/5) · Displayed as{" "}
            <span className="text-fg">{review.authorName}</span>
          </p>
          <p className="whitespace-pre-line text-[13.5px] leading-relaxed text-fg-muted">
            {review.text}
          </p>
        </div>
      </AdminCard>
    );
  }

  if (paidCount < 1) {
    return (
      <AdminCard
        title="Leave a review"
        description="Verified reviews unlock after your store completes at least 1 real paid order."
        actions={<Badge tone="quiet">Locked</Badge>}
      >
        <p className="text-[13px] leading-relaxed text-fg-subtle">
          You currently have {paidCount} paid orders. Once your first real paid order is recorded,
          you can submit one review here (displayed as <span className="text-fg-muted">{displayName}</span>,
          never your email).
        </p>
      </AdminCard>
    );
  }

  return (
    <AdminCard
      title="Leave a review"
      description={`Eligible (${paidCount} paid order${paidCount === 1 ? "" : "s"}). Displayed publicly as "${displayName}" after admin approval.`}
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <span className="mb-1.5 block text-[12px] font-medium text-fg-muted">Rating</span>
          <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Rating">
            {[1, 2, 3, 4, 5].map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={rating === value}
                aria-label={`${value} star${value === 1 ? "" : "s"}`}
                onClick={() => setRating(value)}
                className={cn(
                  "ds-btn h-10 w-10 border font-mono text-sm transition-colors",
                  rating >= value
                    ? "border-accent bg-accent-soft text-accent-fg"
                    : "border-line bg-surface text-fg-subtle hover:border-line-strong",
                )}
              >
                ★
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label htmlFor="merchant-review-text" className="text-[12px] font-medium text-fg-muted">
              Your feedback (plain text)
            </label>
            <span className="font-mono text-[10.5px] text-fg-subtle">{text.length}/500</span>
          </div>
          <textarea
            id="merchant-review-text"
            className={textareaClass}
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={500}
            minLength={10}
            required
            placeholder={`Share your real experience using ${BRAND.name} (10–500 characters)...`}
          />
        </div>

        {error ? (
          <p role="alert" className="ds-input border border-line-strong bg-surface-hover px-3 py-2 text-[12px] text-fg">
            {error}
          </p>
        ) : null}

        <Button type="submit" variant="primary" size="sm" disabled={submitting}>
          {submitting ? "Submitting…" : "Submit review for approval"}
        </Button>
      </form>
    </AdminCard>
  );
}
