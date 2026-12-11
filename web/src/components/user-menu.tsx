"use client";

import { useRouter } from "next/navigation";
import { LogOut, KeyRound, Shield, FolderKey } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

export type ClientUser = {
  username: string;
  displayName: string;
  role: string;
  roleName: string;
  permissions: string[];
};

export function UserMenu({ user }: { user: ClientUser | null }) {
  const router = useRouter();
  const [showKeys, setShowKeys] = useState(false);
  const [keys, setKeys] = useState<Record<string, { configured: boolean; masked: string }>>({});
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  if (!user) return null;

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  async function openApiKeys() {
    setSavedMsg(null);
    setShowKeys(true);
    const res = await fetch("/api/setup/apikeys");
    if (res.ok) {
      const d = await res.json();
      setKeys(d.keys || {});
    }
  }

  async function saveApiKeys(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/setup/apikeys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(draft),
    });
    if (res.ok) {
      setSavedMsg("API keys tersimpan di workspace Anda.");
      setDraft({});
      const r2 = await fetch("/api/setup/apikeys");
      if (r2.ok) setKeys((await r2.json()).keys || {});
    }
  }

  const isAdmin = user.role === "admin" || user.permissions.includes("admin_users") || user.permissions.includes("admin_roles");
  const canFiles = user.role === "admin" || user.permissions.includes("fm_view") || user.permissions.includes("control_panel");

  return (
    <div className="space-y-2 rounded-lg border border-border bg-bg/60 p-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate font-medium text-foreground">{user.displayName}</div>
          <div className="truncate text-[11px] text-muted">@{user.username} · {user.roleName}</div>
        </div>
        <button
          type="button"
          onClick={logout}
          title="Keluar"
          className="rounded p-1.5 text-muted hover:bg-surface-hover hover:text-red-400"
        >
          <LogOut className="size-3.5" />
        </button>
      </div>
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          onClick={openApiKeys}
          className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-[11px] text-muted hover:bg-surface-hover hover:text-foreground"
        >
          <KeyRound className="size-3" /> API Keys
        </button>
        {canFiles && (
          <Link
            href="/files"
            className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-[11px] text-muted hover:bg-surface-hover hover:text-foreground"
          >
            <FolderKey className="size-3" /> Files
          </Link>
        )}
        {isAdmin && (
          <Link
            href="/admin"
            className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-[11px] text-muted hover:bg-surface-hover hover:text-foreground"
          >
            <Shield className="size-3" /> Admin
          </Link>
        )}
      </div>

      {showKeys && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-border bg-surface p-6 shadow-xl">
            <h2 className="mb-1 text-base font-semibold text-foreground">Per-User API Keys (.env)</h2>
            <p className="mb-4 text-xs text-muted">Disimpan terisolasi di users/{user.username}/.env</p>
            <form onSubmit={saveApiKeys} className="space-y-3">
              {["GEMINI_API_KEY", "OPENROUTER_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "JOBSTREET_PROXY"].map((k) => (
                <div key={k}>
                  <label className="mb-1 flex justify-between text-[11px] font-medium text-muted">
                    <span>{k}</span>
                    <span>{keys[k]?.configured ? `Terpasang (${keys[k].masked})` : "Belum diisi"}</span>
                  </label>
                  <input
                    type="password"
                    value={draft[k] ?? ""}
                    onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}
                    placeholder="Kosongkan jika tidak diubah"
                    className="w-full rounded border border-border bg-bg px-2.5 py-1.5 text-xs text-foreground"
                  />
                </div>
              ))}
              {savedMsg && <p className="text-xs text-emerald-400">{savedMsg}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowKeys(false)}
                  className="rounded border border-border px-3 py-1.5 text-xs text-muted hover:text-foreground"
                >
                  Tutup
                </button>
                <button type="submit" className="rounded bg-brand px-3 py-1.5 text-xs font-medium text-brand-foreground">
                  Simpan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
