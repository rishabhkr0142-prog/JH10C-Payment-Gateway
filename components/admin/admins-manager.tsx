"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AdminCard, Field, inputClass } from "@/components/admin/form-controls";
import { TwoFactorSetupNotice, useStepUpAction } from "@/components/merchant/step-up-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { AdminView } from "@/lib/models/gateway-types";

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function AdminsManager({ initialAdmins }: { initialAdmins: AdminView[] }) {
  const [admins, setAdmins] = useState<AdminView[]>(initialAdmins);

  useEffect(() => {
    setAdmins(initialAdmins);
  }, [initialAdmins]);
  const [userId, setUserId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<AdminView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { needs2faSetup, executeWithStepUp, stepUpModal } = useStepUpAction();

  async function onAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = userId.trim();
    if (!/^\d{15,22}$/.test(trimmed)) {
      setError("Enter a valid Discord user ID (15–22 digits).");
      return;
    }

    setSubmitting(true);
    setError(null);
    setNotice(null);

    try {
      const response = await executeWithStepUp(() =>
        fetch("/api/admin/admins", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId: trimmed }),
        }),
      );
      const json = (await response.json().catch(() => ({}))) as {
        admin?: AdminView;
        error?: string;
      };

      if (!response.ok || !json.admin) {
        if (json.error !== "2FA_REQUIRED_SETUP" && json.error !== "STEP_UP_REQUIRED") {
          setError(json.error ?? "Could not add admin.");
        }
        return;
      }

      setAdmins((prev) => [json.admin!, ...prev.filter((a) => a.id !== json.admin!.id)]);
      setUserId("");
      setNotice(`Added admin ${json.admin.userId}.`);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function onConfirmRemove(target: AdminView) {
    setRemovingId(target.id);
    setError(null);
    setNotice(null);

    try {
      const response = await executeWithStepUp(() =>
        fetch(`/api/admin/admins/${encodeURIComponent(target.id)}`, {
          method: "DELETE",
        }),
      );
      const json = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };

      if (!response.ok || !json.ok) {
        if (json.error !== "2FA_REQUIRED_SETUP" && json.error !== "STEP_UP_REQUIRED") {
          setError(json.error ?? "Could not remove admin.");
        }
        return;
      }

      setAdmins((prev) => prev.filter((item) => item.id !== target.id));
      setConfirmRemove(null);
      setNotice(`Removed admin ${target.userId}.`);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setRemovingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <TwoFactorSetupNotice visible={needs2faSetup} />

      <div className="rounded-xl border border-line bg-surface px-4 py-3 text-[12.5px] leading-relaxed text-fg-muted">
        Super admins are derived strictly from environment configuration on the server and cannot be
        added, listed, or removed from this dashboard.
      </div>

      {error ? (
        <p role="alert" className="ds-input border border-danger/40 bg-surface-hover px-3 py-2 text-[12.5px] text-danger">
          {error}
        </p>
      ) : null}

      {notice ? (
        <p role="status" className="ds-input border border-accent/40 bg-accent-soft px-3 py-2 text-[12.5px] text-fg">
          {notice}
        </p>
      ) : null}

      <AdminCard
        title="Add admin"
        description="Assign the database admin role to a Discord user ID. Requires two-factor step-up."
      >
        <form onSubmit={onAdd} className="flex flex-col gap-3 sm:flex-row sm:items-end" noValidate>
          <div className="flex-1">
            <Field label="Discord user ID" htmlFor="new-admin-userid">
              <input
                id="new-admin-userid"
                type="text"
                inputMode="numeric"
                spellCheck={false}
                placeholder="e.g. 123456789012345678"
                value={userId}
                onChange={(event) => setUserId(event.target.value)}
                disabled={submitting}
                className={inputClass}
              />
            </Field>
          </div>
          <Button type="submit" variant="primary" size="md" disabled={submitting}>
            {submitting ? "Adding…" : "Add admin"}
          </Button>
        </form>
      </AdminCard>

      <AdminCard
        title="Active admins"
        description={`${admins.length} database admin${admins.length === 1 ? "" : "s"} currently active.`}
      >
        {admins.length === 0 ? (
          <p className="text-sm text-fg-muted">
            No delegated admins added yet. Only super admins can currently sign in to the admin
            panel.
          </p>
        ) : (
          <div className="divide-y divide-line">
            {admins.map((admin) => (
              <div
                key={admin.id}
                className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-medium text-fg">{admin.userId}</span>
                    <Badge tone="line">Admin</Badge>
                  </div>
                  <p className="font-mono text-[11px] text-fg-subtle">
                    Added by {admin.createdBy} · {formatDate(admin.createdAt)}
                  </p>
                </div>

                <div className="shrink-0">
                  {confirmRemove?.id === admin.id ? (
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={removingId === admin.id}
                        onClick={() => onConfirmRemove(admin)}
                      >
                        {removingId === admin.id ? "Removing…" : "Confirm remove"}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={removingId === admin.id}
                        onClick={() => setConfirmRemove(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setConfirmRemove(admin)}
                    >
                      Remove admin
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </AdminCard>

      {stepUpModal}
    </div>
  );
}
