"use client";

import { useEffect } from "react";

const SYNC_PREFIX = "career-ops:";
const SKIP_KEY = "career-ops:jobs";
const DEBOUNCE_MS = 600;

function shouldSyncKey(key: string): boolean {
  return key.startsWith(SYNC_PREFIX) && key !== SKIP_KEY;
}

/**
 * Syncs all `career-ops:*` localStorage preferences with MySQL
 * (`/api/client-state` -> `co_user_text_files`) so settings match across
 * laptop and mobile devices. `career-ops:jobs` is merged directly inside
 * `JobsProvider` to avoid overwriting running tasks across devices.
 */
export function ClientStateSync() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const pending: Record<string, string | null> = {};

    const nativeSetItem = Storage.prototype.setItem;
    const nativeRemoveItem = Storage.prototype.removeItem;

    const flush = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      const keys = Object.keys(pending);
      if (!keys.length) return;
      const patch: Record<string, string | null> = {};
      for (const k of keys) {
        patch[k] = pending[k];
        delete pending[k];
      }
      fetch("/api/client-state", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ state: patch }),
      }).catch(() => {});
    };

    const schedule = (key: string, value: string | null) => {
      pending[key] = value;
      if (timer) clearTimeout(timer);
      timer = setTimeout(flush, DEBOUNCE_MS);
    };

    Storage.prototype.setItem = function patchedSetItem(key: string, value: string) {
      nativeSetItem.call(this, key, value);
      if (this === window.localStorage && shouldSyncKey(String(key))) {
        schedule(String(key), String(value));
      }
    };

    Storage.prototype.removeItem = function patchedRemoveItem(key: string) {
      nativeRemoveItem.call(this, key);
      if (this === window.localStorage && shouldSyncKey(String(key))) {
        schedule(String(key), null);
      }
    };

    // Hydrate from server on mount and backfill any local-only keys once.
    fetch("/api/client-state", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { ok?: boolean; state?: Record<string, string> } | null) => {
        if (cancelled || !data?.ok || !data.state) return;
        const serverState = data.state;
        let changed = false;
        for (const [k, v] of Object.entries(serverState)) {
          if (!shouldSyncKey(k) || typeof v !== "string") continue;
          const cur = window.localStorage.getItem(k);
          if (cur !== v) {
            nativeSetItem.call(window.localStorage, k, v);
            changed = true;
          }
        }
        const backfill: Record<string, string> = {};
        for (let i = 0; i < window.localStorage.length; i++) {
          const k = window.localStorage.key(i);
          if (!k || !shouldSyncKey(k) || k in serverState) continue;
          const v = window.localStorage.getItem(k);
          if (typeof v === "string") backfill[k] = v;
        }
        if (Object.keys(backfill).length) {
          fetch("/api/client-state", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ state: backfill }),
          }).catch(() => {});
        }
        if (changed) {
          window.dispatchEvent(new Event("career-ops:state-synced"));
          window.dispatchEvent(new Event("career-ops:config"));
        }
      })
      .catch(() => {});

    window.addEventListener("pagehide", flush);
    return () => {
      cancelled = true;
      window.removeEventListener("pagehide", flush);
      flush();
      Storage.prototype.setItem = nativeSetItem;
      Storage.prototype.removeItem = nativeRemoveItem;
    };
  }, []);

  return null;
}
