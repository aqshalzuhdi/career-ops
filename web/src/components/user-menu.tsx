"use client";

import { useRouter } from "next/navigation";
import { LogOut, KeyRound, Shield, FolderKey } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/cn";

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
    <div className="flex flex-col gap-2 rounded-md border border-border bg-background/80 p-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate font-medium text-foreground">{user.displayName}</div>
          <div className="truncate text-[11px] text-muted-foreground">@{user.username} · {user.roleName}</div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={logout}
          title="Keluar"
          aria-label="Keluar"
          className="text-muted-foreground hover:text-destructive"
        >
          <LogOut className="size-3.5" aria-hidden="true" />
        </Button>
      </div>
      <div className="flex flex-wrap gap-1">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={openApiKeys}
          className="h-auto px-2 py-1 text-[11px] text-muted-foreground"
        >
          <KeyRound className="size-3" data-icon="inline-start" aria-hidden="true" />
          API Keys
        </Button>
        {canFiles && (
          <Link
            href="/files"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "h-auto px-2 py-1 text-[11px] text-muted-foreground")}
          >
            <FolderKey className="size-3" data-icon="inline-start" aria-hidden="true" />
            Files
          </Link>
        )}
        {isAdmin && (
          <Link
            href="/admin"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "h-auto px-2 py-1 text-[11px] text-muted-foreground")}
          >
            <Shield className="size-3" data-icon="inline-start" aria-hidden="true" />
            Admin
          </Link>
        )}
      </div>

      <Modal isOpen={showKeys} onClose={() => setShowKeys(false)} labelledBy="apikeys-modal-title" panelClassName="max-w-md">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 id="apikeys-modal-title" className="text-base font-semibold text-foreground">
              Per-User API Keys (.env)
            </h2>
            <p className="text-xs text-muted-foreground">Disimpan terisolasi di users/{user.username}/.env</p>
          </div>
          <form onSubmit={saveApiKeys} className="flex flex-col gap-4">
            <FieldGroup className="gap-3">
              {["GEMINI_API_KEY", "OPENROUTER_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "JOBSTREET_PROXY"].map((k) => (
                <Field key={k}>
                  <FieldLabel htmlFor={`apikey-${k}`} className="justify-between text-[11px]">
                    <span>{k}</span>
                    <span>{keys[k]?.configured ? `Terpasang (${keys[k].masked})` : "Belum diisi"}</span>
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
              ))}
            </FieldGroup>
            {savedMsg && (
              <Alert>
                <AlertDescription>{savedMsg}</AlertDescription>
              </Alert>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setShowKeys(false)}>
                Tutup
              </Button>
              <Button type="submit" size="sm">
                Simpan
              </Button>
            </div>
          </form>
        </div>
      </Modal>
    </div>
  );
}
