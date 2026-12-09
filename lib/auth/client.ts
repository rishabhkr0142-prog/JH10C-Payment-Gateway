"use client";

/**
 * Client-side auth helpers backed by `GET /api/auth/session` and `POST /api/auth/logout`.
 */

export interface Viewer {
  discordId: string;
  username: string;
  avatar: string | null;
  avatarUrl: string;
  role: "admin" | "user";
  systemRole?: "super_admin" | "admin" | "merchant";
}

export const AUTH_CHANGE_EVENT = "jh10c:auth-change";

let cachedViewer: Viewer | null | undefined;
let inflight: Promise<Viewer | null> | null = null;

export function setViewer(viewer: Viewer | null): void {
  cachedViewer = viewer;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent<Viewer | null>(AUTH_CHANGE_EVENT, { detail: viewer }));
  }
}

export async function getViewer(forceRefresh = false): Promise<Viewer | null> {
  if (!forceRefresh && cachedViewer !== undefined) {
    return cachedViewer;
  }

  if (!forceRefresh && inflight) {
    return inflight;
  }

  inflight = fetch("/api/auth/session", { cache: "no-store" })
    .then(async (response) => {
      if (!response.ok) return null;
      const data = (await response.json()) as { user?: Viewer | null };
      return data.user ?? null;
    })
    .catch(() => null)
    .then((viewer) => {
      cachedViewer = viewer;
      inflight = null;
      return viewer;
    });

  return inflight;
}

export async function isSignedIn(): Promise<boolean> {
  return (await getViewer()) !== null;
}

export async function logoutViewer(): Promise<void> {
  try {
    await Promise.allSettled([
      fetch("/api/auth/logout", { method: "POST" }),
      fetch("/api/merchant/logout", { method: "POST" }),
    ]);
  } finally {
    setViewer(null);
  }
}

export function loginHref(nextPath: string): string {
  return `/login?next=${encodeURIComponent(nextPath)}`;
}

/** Gateway merchants sign in on a separate route with a separate cookie. */
export function merchantLoginHref(nextPath = "/dashboard"): string {
  return `/merchant-login?next=${encodeURIComponent(nextPath)}`;
}
