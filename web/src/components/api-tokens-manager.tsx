"use client";

import { confirmAction } from "@/lib/swal";
import { useCallback, useEffect, useState } from "react";
import { Copy, Check, KeyRound, Loader2, Pencil, Plus, Power, RefreshCw, Trash2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { TablePagination } from "@/components/ui/table-pagination";

type ApiTokenItem = {
  id: string;
  name: string;
  username: string;
  prefix: string;
  acls: string[];
  expiresAt: string | null;
  active: boolean;
  createdAt: string;
  lastUsedAt: string | null;
};

type ExpiryMode = "forever" | "7d" | "30d" | "90d" | "365d" | "custom";

function computeExpiryIso(mode: ExpiryMode, customValue: string): string | null {
  if (mode === "forever") return null;
  if (mode === "custom") {
    if (!customValue) return null;
    const ts = Date.parse(customValue);
    return Number.isFinite(ts) ? new Date(ts).toISOString() : null;
  }
  const days = mode === "7d" ? 7 : mode === "30d" ? 30 : mode === "90d" ? 90 : 365;
  return new Date(Date.now() + days * 86_400_000).toISOString();
}

function toDatetimeLocal(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function ApiTokensManager() {
  const [tokens, setTokens] = useState<ApiTokenItem[]>([]);
  const [availableAcls, setAvailableAcls] = useState<string[]>([]);
  const [canCreate, setCanCreate] = useState(false);
  const [canEdit, setCanEdit] = useState(false);
  const [canDelete, setCanDelete] = useState(false);
  const [canCustomizeAcl, setCanCustomizeAcl] = useState(false);
  const [canTailoredCv, setCanTailoredCv] = useState(false);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; tone?: "error" | "ok" } | null>(null);

  const [name, setName] = useState("");
  const [expiryMode, setExpiryMode] = useState<ExpiryMode>("forever");
  const [customExpiry, setCustomExpiry] = useState("");
  const [selectedAcls, setSelectedAcls] = useState<string[]>(["api.tailored_cv.execute"]);

  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [editTarget, setEditTarget] = useState<{
    id: string;
    name: string;
    acls: string[];
    expiryMode: ExpiryMode;
    customExpiry: string;
  } | null>(null);

  const loadTokens = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/tokens");
      const data = await res.json();
      if (!res.ok) {
        setMsg({ text: data.error || "Gagal memuat daftar token API.", tone: "error" });
        return;
      }
      setTokens(data.tokens || []);
      const acls: string[] = data.availableAcls || [];
      setAvailableAcls(acls);
      setCanCreate(Boolean(data.canCreate ?? data.canManage));
      setCanEdit(Boolean(data.canEdit ?? data.canManage));
      setCanDelete(Boolean(data.canDelete ?? data.canManage));
      setCanCustomizeAcl(Boolean(data.canCustomizeAcl));
      setCanTailoredCv(Boolean(data.canTailoredCv));
      setSelectedAcls((prev) => {
        const filtered = prev.filter((p) => acls.includes(p));
        if (filtered.length > 0) return filtered;
        if (acls.includes("api.tailored_cv.execute")) return ["api.tailored_cv.execute"];
        return acls.slice(0, 1);
      });
    } catch {
      setMsg({ text: "Gagal terhubung ke server.", tone: "error" });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTokens();
  }, [loadTokens]);

  function toggleAcl(list: string[], perm: string): string[] {
    return list.includes(perm) ? list.filter((x) => x !== perm) : [...list, perm];
  }

  async function handleCreate(e: React.FormEvent) {
    setBusyAction('Membuat token API...');
    try {
    e.preventDefault();
    setMsg(null);
    setRevealedToken(null);
    const expiresAt = computeExpiryIso(expiryMode, customExpiry);
    if (expiryMode === "custom" && !expiresAt) {
      setMsg({ text: "Pilih tanggal kedaluwarsa yang valid.", tone: "error" });
      return;
    }
    const res = await fetch("/api/tokens", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        canCustomizeAcl
          ? { name, acls: selectedAcls, expiresAt }
          : { name, expiresAt },
      ),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg({ text: data.error || "Gagal membuat token API.", tone: "error" });
      return;
    }
    setName("");
    setRevealedToken(data.rawToken || null);
    setMsg({ text: "Token API baru berhasil dibuat.", tone: "ok" });
    await loadTokens();
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRegenerate(t: ApiTokenItem) {
    if (!(await confirmAction({ title: "Regenerate Token?", text: `Token lama "${t.name}" akan langsung tidak berlaku.`, confirmText: "Ya, Regenerate", danger: true }))) return;
    setBusyAction("Melakukan regenerate token...");
    try {
      setMsg(null);
      setRevealedToken(null);
      const res = await fetch("/api/tokens", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: t.id, regenerate: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMsg({ text: data.error || "Gagal melakukan regenerate token.", tone: "error" });
        return;
      }
      setRevealedToken(data.rawToken || null);
      setMsg({ text: `Token "${t.name}" berhasil di-regenerate. Salin token baru di atas.`, tone: "ok" });
      await loadTokens();
    } finally {
      setBusyAction(null);
    }
  }

  async function handleToggleActive(t: ApiTokenItem) {
    setBusyAction('Mengubah status token...');
    try {
    setMsg(null);
    const res = await fetch("/api/tokens", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: t.id, active: !t.active }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg({ text: data.error || "Gagal mengubah status token.", tone: "error" });
      return;
    }
    setMsg({ text: `Token "${t.name}" ${!t.active ? "diaktifkan" : "dinonaktifkan"}.`, tone: "ok" });
    await loadTokens();
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDelete(t: ApiTokenItem) {
    setBusyAction('Menghapus token API...');
    try {
    if (!(await confirmAction({ title: "Hapus Token?", text: `Integrasi yang memakai token "${t.name}" akan langsung berhenti.`, confirmText: "Ya, Hapus", danger: true }))) return;
    setMsg(null);
    const res = await fetch(`/api/tokens?id=${encodeURIComponent(t.id)}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok) {
      setMsg({ text: data.error || "Gagal menghapus token.", tone: "error" });
      return;
    }
    setMsg({ text: `Token "${t.name}" dihapus.`, tone: "ok" });
    await loadTokens();
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    setBusyAction('Menyimpan perubahan token...');
    try {
    e.preventDefault();
    if (!editTarget) return;
    setMsg(null);
    const expiresAt = computeExpiryIso(editTarget.expiryMode, editTarget.customExpiry);
    if (editTarget.expiryMode === "custom" && !expiresAt) {
      setMsg({ text: "Pilih tanggal kedaluwarsa yang valid.", tone: "error" });
      return;
    }
    const res = await fetch("/api/tokens", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        canCustomizeAcl
          ? { id: editTarget.id, name: editTarget.name, acls: editTarget.acls, expiresAt }
          : { id: editTarget.id, name: editTarget.name, expiresAt },
      ),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg({ text: data.error || "Gagal memperbarui token.", tone: "error" });
      return;
    }
    setEditTarget(null);
    setMsg({ text: "Konfigurasi token API diperbarui.", tone: "ok" });
    await loadTokens();
    } finally {
      setBusyAction(null);
    }
  }

  async function copyToken() {
    if (!revealedToken) return;
    await navigator.clipboard.writeText(revealedToken);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 p-6 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground">API & Token</h1>
          <p className="text-sm text-muted">
            Buat banyak token API dengan masa berlaku dan ACL khusus. Autentikasi mendukung query parameter <code>?token=</code> atau JSON body <code>&quot;token&quot;</code> tanpa header kustom.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={loadTokens}>
          <RefreshCw className="size-4" /> Refresh
        </Button>
      </div>

      {busyAction && (
        <div className="fixed bottom-5 left-5 z-50 flex items-center gap-2 rounded-md border border-border bg-card px-3.5 py-2 text-xs font-medium text-foreground shadow-lg">
          <Loader2 className="size-3.5 animate-spin" />
          <span>{busyAction}</span>
        </div>
      )}

      {msg && (
        <Alert variant={msg.tone === "error" ? "destructive" : "default"}>
          <AlertDescription>{msg.text}</AlertDescription>
        </Alert>
      )}

      {revealedToken && (
        <div className="rounded-md border border-border bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-faint">Token API Baru (tampil 1 kali)</p>
              <p className="mt-1 break-all font-mono text-sm font-medium text-foreground">{revealedToken}</p>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={copyToken}>
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
              {copied ? "Tersalin" : "Salin Token"}
            </Button>
          </div>
          <pre className="mt-3 overflow-x-auto rounded border border-border bg-bg p-3 font-mono text-[11px] text-muted">
{canTailoredCv
  ? `curl -X POST "https://career.asal.my.id/api/v1/tailored-cv?token=${revealedToken}" \\
  -H "Content-Type: application/json" \\
  -d '{"referenceCv":"JVBERi0xLjQKJ...","jobDescription":"Senior Backend...","model":"gemini-2.5-flash","callbackUrl":"https://example.com/hook","callbackToken":"secret-123"}'`
  : `curl "https://career.asal.my.id/api/auth/me?token=${revealedToken}"`}
          </pre>
        </div>
      )}

      {canCreate && (
        <form onSubmit={handleCreate} className="flex flex-col gap-4 rounded-md border border-border bg-surface p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <KeyRound className="size-4" /> Buat Token API Baru
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Nama Token</label>
              <Input
                type="text"
                required
                placeholder="contoh: Webhook n8n / Bot CV"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Masa Berlaku</label>
              <select
                value={expiryMode}
                onChange={(e) => setExpiryMode(e.target.value as ExpiryMode)}
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground"
              >
                <option value="forever">Selamanya (Tidak Kedaluwarsa)</option>
                <option value="7d">7 Hari</option>
                <option value="30d">30 Hari</option>
                <option value="90d">90 Hari</option>
                <option value="365d">365 Hari</option>
                <option value="custom">Tanggal & Jam Kustom</option>
              </select>
            </div>
            {expiryMode === "custom" ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Tanggal Kedaluwarsa</label>
                <Input
                  type="datetime-local"
                  required
                  value={customExpiry}
                  onChange={(e) => setCustomExpiry(e.target.value)}
                />
              </div>
            ) : (
              <div className="flex items-end">
                <Button type="submit" className="w-full md:w-auto">
                  <Plus className="size-4" /> Buat Token
                </Button>
              </div>
            )}
          </div>

          {canCustomizeAcl && (
          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted">ACL Token ({selectedAcls.length} dipilih)</span>
              <div className="flex gap-2">
                {availableAcls.includes("api.tailored_cv.execute") && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setSelectedAcls(["api.tailored_cv.execute"])}
                  >
                    Khusus Tailored CV
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setSelectedAcls([...availableAcls])}
                >
                  Pilih Semua
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setSelectedAcls([])}
                >
                  Kosongkan
                </Button>
              </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-4">
              {availableAcls.map((perm) => (
                <label
                  key={perm}
                  className="flex cursor-pointer items-center gap-2 rounded border border-border bg-bg px-2.5 py-1.5 text-xs text-foreground"
                >
                  <input
                    type="checkbox"
                    checked={selectedAcls.includes(perm)}
                    onChange={() => setSelectedAcls((prev) => toggleAcl(prev, perm))}
                  />
                  <span className="truncate font-mono">{perm}</span>
                </label>
              ))}
            </div>
          </div>
          )}

          {expiryMode === "custom" && (
            <div className="flex justify-end">
              <Button type="submit">
                <Plus className="size-4" /> Buat Token
              </Button>
            </div>
          )}
        </form>
      )}

      <div className="overflow-x-auto rounded-md border border-border bg-surface">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border bg-bg text-[11px] uppercase tracking-wider text-faint">
            <tr>
              <th className="px-4 py-3">Nama & Prefix</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Kedaluwarsa</th>
              <th className="px-4 py-3">ACL</th>
              <th className="px-4 py-3">Terakhir Dipakai</th>
              <th className="px-4 py-3 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-muted">Memuat token API...</td>
              </tr>
            ) : tokens.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-muted">Belum ada token API yang dibuat.</td>
              </tr>
            ) : (
              tokens.slice((Math.min(page, Math.max(1, Math.ceil(tokens.length / pageSize))) - 1) * pageSize, Math.min(page, Math.max(1, Math.ceil(tokens.length / pageSize))) * pageSize).map((t) => {
                const isExpired = Boolean(t.expiresAt && Date.parse(t.expiresAt) <= Date.now());
                return (
                  <tr key={t.id}>
                    <td className="px-4 py-3">
                      <div className="font-medium text-foreground">{t.name}</div>
                      <div className="font-mono text-xs text-faint">{t.prefix}...</div>
                    </td>
                    <td className="px-4 py-3">
                      {isExpired ? (
                        <Badge tone="bad">Kedaluwarsa</Badge>
                      ) : t.active ? (
                        <Badge tone="good">Aktif</Badge>
                      ) : (
                        <Badge tone="warn">Nonaktif</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">
                      {t.expiresAt ? new Date(t.expiresAt).toLocaleString() : "Selamanya"}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {t.acls.slice(0, 4).map((a) => (
                          <Badge key={a} variant="outline" className="font-mono text-[10px]">
                            {a}
                          </Badge>
                        ))}
                        {t.acls.length > 4 && (
                          <Badge variant="outline" className="text-[10px]">+{t.acls.length - 4}</Badge>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-faint">
                      {t.lastUsedAt ? new Date(t.lastUsedAt).toLocaleString() : "-"}
                    </td>
                    <td className="px-4 py-3">
                      {(canEdit || canDelete) && (
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          {canEdit && (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  setEditTarget({
                                    id: t.id,
                                    name: t.name,
                                    acls: [...t.acls],
                                    expiryMode: t.expiresAt ? "custom" : "forever",
                                    customExpiry: toDatetimeLocal(t.expiresAt),
                                  })
                                }
                              >
                                <Pencil className="size-3.5" /> {canCustomizeAcl ? "ACL" : "Edit"}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => handleRegenerate(t)}
                              >
                                <RefreshCw className="size-3.5" /> Regenerate
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => handleToggleActive(t)}
                              >
                                <Power className="size-3.5" /> {t.active ? "Nonaktifkan" : "Aktifkan"}
                              </Button>
                            </>
                          )}
                          {canDelete && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="text-destructive hover:border-destructive/40"
                              onClick={() => handleDelete(t)}
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <Modal isOpen={Boolean(editTarget)} onClose={() => setEditTarget(null)} labelledBy="edit-token-title" panelClassName="max-w-lg">
        {editTarget && (
          <form onSubmit={handleSaveEdit} className="flex flex-col gap-4">
            <h2 id="edit-token-title" className="text-base font-semibold text-foreground">
              {canCustomizeAcl ? "Edit ACL & Masa Berlaku Token" : "Edit Token"}
            </h2>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Nama Token</label>
              <Input
                type="text"
                required
                value={editTarget.name}
                onChange={(e) => setEditTarget({ ...editTarget, name: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Masa Berlaku</label>
              <select
                value={editTarget.expiryMode}
                onChange={(e) => setEditTarget({ ...editTarget, expiryMode: e.target.value as ExpiryMode })}
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground"
              >
                <option value="forever">Selamanya</option>
                <option value="7d">+7 Hari dari Sekarang</option>
                <option value="30d">+30 Hari dari Sekarang</option>
                <option value="90d">+90 Hari dari Sekarang</option>
                <option value="365d">+365 Hari dari Sekarang</option>
                <option value="custom">Tanggal & Jam Kustom</option>
              </select>
            </div>
            {editTarget.expiryMode === "custom" && (
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Tanggal Kedaluwarsa</label>
                <Input
                  type="datetime-local"
                  required
                  value={editTarget.customExpiry}
                  onChange={(e) => setEditTarget({ ...editTarget, customExpiry: e.target.value })}
                />
              </div>
            )}
            {canCustomizeAcl && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted">ACL Token</label>
              <div className="grid max-h-56 gap-2 overflow-y-auto rounded border border-border bg-bg p-2 sm:grid-cols-2">
                {availableAcls.map((perm) => (
                  <label key={perm} className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
                    <input
                      type="checkbox"
                      checked={editTarget.acls.includes(perm)}
                      onChange={() =>
                        setEditTarget({
                          ...editTarget,
                          acls: toggleAcl(editTarget.acls, perm),
                        })
                      }
                    />
                    <span className="truncate font-mono">{perm}</span>
                  </label>
                ))}
              </div>
            </div>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setEditTarget(null)}>Batal</Button>
              <Button type="submit" size="sm">Simpan Perubahan</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
