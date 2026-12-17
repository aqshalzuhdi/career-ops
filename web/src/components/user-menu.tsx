"use client";

import { useRouter } from "next/navigation";
import { KeyRound, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { alertError, toastSuccess } from "@/lib/swal";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";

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
  const [providerLabels, setProviderLabels] = useState<Record<string, { name: string; custom: boolean; status: string }>>({});
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!savedMsg) return;
    if (/gagal|error|salah|invalid/i.test(savedMsg)) alertError("Terjadi Kesalahan", savedMsg);
    else toastSuccess(savedMsg);
    setSavedMsg(null);
  }, [savedMsg]);
  const [loggingOut, setLoggingOut] = useState(false);
  const [savingKeys, setSavingKeys] = useState(false);

  if (!user) return null;
  const canApiKeys = (user.permissions || []).includes("setup.apikeys.read");
  const canAiUsage = (user.permissions || []).includes("setup.ai_usage.read");

  async function logout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.replace("/login");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  }

  async function openApiKeys() {
    setSavedMsg(null);
    setShowKeys(true);
    const res = await fetch("/api/setup/apikeys");
    if (res.ok) {
      const d = await res.json();
      setKeys(d.keys || {});
      setProviderLabels(d.providerLabels || {});
    }
  }

  async function saveApiKeys(e: React.FormEvent) {
    e.preventDefault();
    if (savingKeys) return;
    setSavingKeys(true);
    setSavedMsg(null);
    try {
      const res = await fetch("/api/setup/apikeys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      if (res.ok) {
        setSavedMsg("API keys tersimpan di workspace Anda.");
        setDraft({});
        const r2 = await fetch("/api/setup/apikeys");
        if (r2.ok) {
          const d2 = await r2.json();
          setKeys(d2.keys || {});
          setProviderLabels(d2.providerLabels || {});
        }
      }
    } finally {
      setSavingKeys(false);
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-md border border-border bg-background/80 p-2.5 text-xs">
      <div className="min-w-0">
        <div className="truncate font-medium text-foreground">{user.displayName}</div>
        <div className="truncate text-[11px] text-muted-foreground">@{user.username} · {user.roleName}</div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {canApiKeys && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={openApiKeys}
            className="h-auto flex-1 px-2 py-1 text-[11px] text-muted-foreground"
          >
            <KeyRound className="size-3" data-icon="inline-start" aria-hidden="true" />
            API Keys
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={logout}
          disabled={loggingOut}
          className="h-auto px-2.5 py-1 text-[11px] text-muted-foreground hover:border-destructive/40 hover:text-destructive"
        >
          {loggingOut && <Loader2 className="size-3 animate-spin" data-icon="inline-start" aria-hidden="true" />}
          {loggingOut ? "Keluar..." : "Logout"}
        </Button>
      </div>

      <Modal isOpen={showKeys} onClose={() => setShowKeys(false)} labelledBy="apikeys-modal-title" panelClassName="max-w-md">
        <div className="flex flex-col gap-4">
          <div className="flex items-start justify-between gap-2">
            <div className="flex flex-col gap-1">
              <h2 id="apikeys-modal-title" className="text-base font-semibold text-foreground">
                Per-User API Keys
              </h2>
              <p className="text-xs text-muted-foreground">Disimpan terisolasi untuk @{user.username}</p>
            </div>
            {canAiUsage && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 shrink-0 px-2 text-[11px]"
                onClick={() => {
                  setShowKeys(false);
                  router.push("/ai-settings");
                }}
              >
                Customize Provider
              </Button>
            )}
          </div>
          <form onSubmit={saveApiKeys} className="flex flex-col gap-4">
            <FieldGroup className="max-h-[55vh] gap-3 overflow-y-auto pr-1">
              {(Object.keys(keys).length > 0
                ? Object.keys(keys)
                : ["GEMINI_API_KEY", "OPENROUTER_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "JOBSTREET_PROXY"]
              ).map((k) => {
                const meta = providerLabels[k];
                return (
                  <Field key={k}>
                    <FieldLabel htmlFor={`apikey-${k}`} className="justify-between gap-2 text-[11px]">
                      <span className="truncate">
                        {meta ? `${meta.name}${meta.custom ? " (Custom)" : ""}` : k}
                        {meta ? <span className="ml-1 text-[10px] font-normal text-muted-foreground">({k})</span> : null}
                      </span>
                      <span className="shrink-0">{keys[k]?.configured ? `Terpasang (${keys[k].masked})` : "Belum diisi"}</span>
                    </FieldLabel>
                    <Input
                      id={`apikey-${k}`}
                      type="password"
                      value={draft[k] ?? ""}
                      onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}
                      placeholder="Kosongkan jika tidak diubah"
                      className="h-8 text-xs"
                    />
                  </Field>
                );
              })}
            </FieldGroup>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setShowKeys(false)}>
                Tutup
              </Button>
              <Button type="submit" size="sm" disabled={savingKeys}>
                {savingKeys && <Loader2 className="size-3.5 animate-spin" data-icon="inline-start" aria-hidden="true" />}
                {savingKeys ? "Menyimpan..." : "Simpan"}
              </Button>
            </div>
          </form>
        </div>
      </Modal>
    </div>
  );
}
