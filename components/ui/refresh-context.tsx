"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

export type RefreshHandler = () => Promise<void> | void;

interface RefreshContextValue {
  handler: RefreshHandler | null;
  registerHandler: (fn: RefreshHandler | null) => void;
}

const RefreshContext = createContext<RefreshContextValue | null>(null);

/**
 * Provides an optional page-level refresh callback slot for client-fetched
 * dashboard/admin components so clicking the shared header `<RefreshButton />`
 * reloads their client state cleanly instead of only calling `router.refresh()`.
 */
export function RefreshProvider({ children }: { children: ReactNode }) {
  const [handler, setHandler] = useState<RefreshHandler | null>(null);

  const registerHandler = useCallback((fn: RefreshHandler | null) => {
    setHandler(() => fn);
  }, []);

  return (
    <RefreshContext.Provider value={{ handler, registerHandler }}>
      {children}
    </RefreshContext.Provider>
  );
}

/**
 * Registers the active view's custom refresh callback cleanly on mount while
 * keeping the callback wrapper stable across filter/pagination state updates.
 */
export function useRegisterRefreshHandler(handler: RefreshHandler) {
  const ctx = useContext(RefreshContext);
  const latestRef = useRef(handler);
  latestRef.current = handler;

  useEffect(() => {
    if (!ctx) return;
    const stableRunner: RefreshHandler = () => latestRef.current();
    ctx.registerHandler(stableRunner);
    return () => {
      ctx.registerHandler(null);
    };
  }, [ctx]);
}

export function useRegisteredRefreshHandler(): RefreshHandler | null {
  const ctx = useContext(RefreshContext);
  return ctx?.handler ?? null;
}
