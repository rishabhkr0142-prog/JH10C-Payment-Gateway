"use client";

import { useEffect, useState } from "react";
import { TwoFactorSetupNotice, useStepUpAction } from "@/components/merchant/step-up-modal";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { AdminReview, ReviewStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

type Filter = "all" | ReviewStatus;

export function ReviewsModerator({
  initialReviews,
  viewerRole = "admin",
}: {
  initialReviews: AdminReview[];
  viewerRole?: "super_admin" | "admin";
}) {
  const isSuperAdmin = viewerRole === "super_admin";
  const [reviews, setReviews] = useState<AdminReview[]>(initialReviews);

  useEffect(() => {
    setReviews(initialReviews);
  }, [initialReviews]);
  const [filter, setFilter] = useState<Filter>("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { needs2faSetup, executeWithStepUp, stepUpModal } = useStepUpAction();

  const filtered = filter === "all" ? reviews : reviews.filter((item) => item.status === filter);

  async function moderate(id: string, status: "approved" | "rejected") {
    setBusyId(id);
    setError(null);
    try {
      const response = await fetch("/api/admin/reviews", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        review?: AdminReview;
      };
      if (!response.ok || !data.review) {
        setError(data.error ?? "Failed to update review.");
        return;
      }
      setReviews((current) =>
        current.map((item) => (item.id === id ? data.review! : item)),
      );
    } catch {
      setError("Network error while updating review.");
    } finally {
      setBusyId(null);
    }
  }

  async function remove(id: string) {
    setBusyId(id);
    setError(null);
    try {
      const response = await executeWithStepUp(() =>
        fetch(`/api/admin/reviews?id=${encodeURIComponent(id)}`, {
          method: "DELETE",
        }),
      );
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        if (data.error !== "2FA_REQUIRED_SETUP" && data.error !== "STEP_UP_REQUIRED") {
          setError(data.error ?? "Failed to delete review.");
        }
        return;
      }
      setReviews((current) => current.filter((item) => item.id !== id));
    } catch {
      setError("Network error while deleting review.");
    } finally {
      setBusyId(null);
    }
  }

  const tabs: Array<{ key: Filter; label: string }> = [
    { key: "all", label: `All (${reviews.length})` },
    { key: "pending", label: `Pending (${reviews.filter((r) => r.status === "pending").length})` },
    { key: "approved", label: `Approved (${reviews.filter((r) => r.status === "approved").length})` },
    { key: "rejected", label: `Rejected (${reviews.filter((r) => r.status === "rejected").length})` },
  ];

  return (
    <div className="space-y-4">
      <TwoFactorSetupNotice visible={needs2faSetup} />
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter reviews by status">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={filter === tab.key}
            onClick={() => setFilter(tab.key)}
            className={cn(
              "ds-btn h-9 border px-3 text-[12.5px] font-medium transition-colors",
              filter === tab.key
                ? "border-accent bg-accent text-on-accent"
                : "border-line bg-surface text-fg-muted hover:border-line-strong hover:text-fg",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error ? (
        <p role="alert" className="ds-input border border-line-strong bg-surface-hover px-3 py-2 text-[12px] text-fg">
          {error}
        </p>
      ) : null}

      {filtered.length === 0 ? (
        <div className="card p-8 text-center">
          <p className="text-sm font-medium text-fg">No reviews in this view</p>
          <p className="mt-1 text-[12.5px] text-fg-subtle">
            Merchants can submit one review once they have at least one real paid order.
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {filtered.map((review) => {
            const busy = busyId === review.id;
            return (
              <li key={review.id} className="card p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-fg">{review.authorName}</span>
                      <Badge
                        tone={review.status === "approved" ? "solid" : "line"}
                      >
                        {review.status}
                      </Badge>
                      <span className="font-mono text-[11px] text-fg-muted">
                        {"★".repeat(review.rating)}
                        {"☆".repeat(5 - review.rating)} ({review.rating}/5)
                      </span>
                    </div>

                    <p className="whitespace-pre-line text-[13.5px] leading-relaxed text-fg-muted">
                      {review.text}
                    </p>

                    <p className="font-mono text-[10.5px] text-fg-subtle">
                      Merchant ID: {review.merchantId} · Submitted{" "}
                      {new Date(review.createdAt).toLocaleString("en-IN")}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {review.status !== "approved" ? (
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        disabled={busy}
                        onClick={() => moderate(review.id, "approved")}
                      >
                        Approve
                      </Button>
                    ) : null}
                    {review.status !== "rejected" ? (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={busy}
                        onClick={() => moderate(review.id, "rejected")}
                      >
                        Reject
                      </Button>
                    ) : null}
                    {isSuperAdmin ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() => remove(review.id)}
                      >
                        Delete
                      </Button>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {stepUpModal}
    </div>
  );
}
