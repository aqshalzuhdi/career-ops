"use client";

import { confirmAction, notifyMsg } from "@/lib/swal";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { TablePagination } from "@/components/ui/table-pagination";
import { cn } from "@/lib/cn";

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

type AclMetaItem = {
  id: string;
  description: string;
  group: string;
  groupLabel: string;
  isSystem: boolean;
};

type ExpiryMode = "forever" | "7d" | "30d" | "90d" | "365d" | "custom";
type StatusFilter = "all" | "active" | "inactive" | "expired";
type SnippetTab = "curl_bearer" | "fetch_js" | "curl_query";

const GROUP_ORDER: Record<string, number> = {
  public_api: 1,
  api_tokens: 2,
  docs: 3,
  pipeline: 4,
  ai_setup: 5,
  admin: 6,
  other: 99,
};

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

function isTokenExpired(t: ApiTokenItem): boolean {
  return Boolean(t.expiresAt && Date.parse(t.expiresAt) <= Date.now());
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function classifyAclFallback(id: string): { group: string; groupLabel: string } {
  const lower = id.toLowerCase();
  if (lower.startsWith("api.tailored_cv.")) return { group: "public_api", groupLabel: "Public API" };
  if (lower.startsWith("api.")) return { group: "api_tokens", groupLabel: "API & Token" };
  if (lower.startsWith("docs.")) return { group: "docs", groupLabel: "Dokumen & CV" };
  if (
    lower.startsWith("pipeline.") ||
    lower.startsWith("explore.") ||
    lower.startsWith("jobs.") ||
    lower.startsWith("apply.") ||
    lower.startsWith("portals.") ||
    lower.startsWith("followups.") ||
    lower.startsWith("answers.")
  ) {
    return { group: "pipeline", groupLabel: "Pipeline & Aplikasi" };
  }
  if (
    lower.startsWith("setup.") ||
    lower.startsWith("ai.") ||
    lower.startsWith("prompts.") ||
    lower.startsWith("providers.") ||
    lower.startsWith("models.") ||
    lower.startsWith("profile.")
  ) {
    return { group: "ai_setup", groupLabel: "AI & Setup" };
  }
  if (lower.startsWith("admin.")) return { group: "admin", groupLabel: "Administrator" };
  return { group: "other", groupLabel: "Lainnya" };
}

function toggleAcl(list: string[], perm: string): string[] {
  return list.includes(perm) ? list.filter((x) => x !== perm) : [...list, perm];
}

function AclPicker({
  items,
  selected,
  onChange,
  disabled,
  maxHeightClass = "max-h-80",
}: {
  items: AclMetaItem[];
  selected: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  maxHeightClass?: string;
}) {
  const [query, setQuery] = useState("");
  const [viewMode, setViewMode] = useState<"all" | "selected">("all");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const selectedSet = useMemo(() => new Set(selected), [selected]);

  const allIds = useMemo(() => items.map((i) => i.id), [items]);
  const publicApiIds = useMemo(
    () => items.filter((i) => i.group === "public_api").map((i) => i.id),
    [items],
  );
  const readOnlyIds = useMemo(
    () => items.filter((i) => i.id.endsWith(".read") || i.id.endsWith(".list")).map((i) => i.id),
    [items],
  );

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = items.filter((item) => {
      if (viewMode === "selected" && !selectedSet.has(item.id)) return false;
      if (!q) return true;
      return (
        item.id.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.groupLabel.toLowerCase().includes(q)
      );
    });
    const map = new Map<string, { group: string; groupLabel: string; items: AclMetaItem[] }>();
    for (const item of filtered) {
      const existing = map.get(item.group);
      if (existing) {
        existing.items.push(item);
      } else {
        map.set(item.group, { group: item.group, groupLabel: item.groupLabel, items: [item] });
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => (GROUP_ORDER[a.group] ?? 99) - (GROUP_ORDER[b.group] ?? 99) || a.groupLabel.localeCompare(b.groupLabel),
    );
  }, [items, query, viewMode, selectedSet]);

  function toggleGroup(groupItems: AclMetaItem[]) {
    if (disabled) return;
    const ids = groupItems.map((i) => i.id);
    const allChecked = ids.every((id) => selectedSet.has(id));
    if (allChecked) {
      const removeSet = new Set(ids);
      onChange(selected.filter((id) => !removeSet.has(id)));
    } else {
      const merged = new Set([...selected, ...ids]);
      onChange(Array.from(merged));
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-md border border-border bg-bg p-3">
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-faint" />
          <Input
            type="text"
            value={query}
            disabled={disabled}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari ACL, deskripsi, atau kategori..."
            className="h-8 bg-surface pl-8 pr-8 text-xs"
          />
          {query && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => setQuery("")}
              aria-label="Hapus pencarian ACL"
              className="absolute top-1/2 right-2 -translate-y-1/2 text-faint hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
        <div className="flex items-center gap-1 rounded-md border border-border bg-surface p-0.5 self-start md:self-auto">
          <button
            type="button"
            disabled={disabled}
            onClick={() => setViewMode("all")}
            className={cn(
              "rounded px-2.5 py-1 text-xs font-medium transition-colors",
              viewMode === "all"
                ? "bg-primary text-primary-foreground"
                : "text-muted hover:text-foreground",
            )}
          >
            Semua ({items.length})
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => setViewMode("selected")}
            className={cn(
              "rounded px-2.5 py-1 text-xs font-medium transition-colors",
              viewMode === "selected"
                ? "bg-primary text-primary-foreground"
                : "text-muted hover:text-foreground",
            )}
          >
            Terpilih ({selected.length})
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-[11px] font-medium text-faint">Preset cepat:</span>
        {allIds.includes("api.tailored_cv.execute") && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            className="h-7 px-2 text-[11px]"
            onClick={() => onChange(["api.tailored_cv.execute"])}
          >
            Tailored CV
          </Button>
        )}
        {publicApiIds.length > 0 && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            className="h-7 px-2 text-[11px]"
            onClick={() => onChange([...publicApiIds])}
          >
            Public API ({publicApiIds.length})
          </Button>
        )}
        {readOnlyIds.length > 0 && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            className="h-7 px-2 text-[11px]"
            onClick={() => onChange([...readOnlyIds])}
          >
            Read-Only ({readOnlyIds.length})
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          className="h-7 px-2 text-[11px]"
          onClick={() => onChange([...allIds])}
        >
          Pilih Semua
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled || selected.length === 0}
          className="h-7 px-2 text-[11px]"
          onClick={() => onChange([])}
        >
          Kosongkan
        </Button>
      </div>

      <div className={cn("space-y-2.5 overflow-y-auto pr-0.5", maxHeightClass)}>
        {grouped.length === 0 ? (
          <div className="rounded-md border border-dashed border-border bg-surface px-4 py-6 text-center text-xs text-muted">
            {viewMode === "selected"
              ? "Belum ada ACL yang dipilih."
              : "Tidak ada ACL yang cocok dengan pencarian."}
          </div>
        ) : (
          grouped.map((grp) => {
            const selectedInGroup = grp.items.filter((i) => selectedSet.has(i.id)).length;
            const allInGroupSelected = selectedInGroup === grp.items.length && grp.items.length > 0;
            const isCollapsed = Boolean(collapsed[grp.group]) && !query.trim();
            return (
              <div key={grp.group} className="overflow-hidden rounded-md border border-border bg-surface">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-bg/60 px-3 py-2">
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsed((prev) => ({ ...prev, [grp.group]: !prev[grp.group] }))
                    }
                    className="flex min-w-0 items-center gap-1.5 text-left text-xs font-semibold text-foreground"
                  >
                    {isCollapsed ? (
                      <ChevronRight className="size-3.5 shrink-0 text-faint" />
                    ) : (
                      <ChevronDown className="size-3.5 shrink-0 text-faint" />
                    )}
                    <span>{grp.groupLabel}</span>
                    <Badge
                      tone={selectedInGroup > 0 ? "info" : "muted"}
                      className="ml-1 px-1.5 py-0 text-[10px]"
                    >
                      {selectedInGroup}/{grp.items.length}
                    </Badge>
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => toggleGroup(grp.items)}
                    className="text-[11px] font-medium text-muted hover:text-foreground disabled:opacity-50"
                  >
                    {allInGroupSelected ? "Hapus grup" : "Pilih grup"}
                  </button>
                </div>
                {!isCollapsed && (
                  <div className="grid gap-1.5 p-2 sm:grid-cols-2">
                    {grp.items.map((item) => {
                      const checked = selectedSet.has(item.id);
                      return (
                        <label
                          key={item.id}
                          className={cn(
                            "flex cursor-pointer items-start gap-2.5 rounded-md border px-2.5 py-2 transition-colors",
                            checked
                              ? "border-foreground/40 bg-surface-hover"
                              : "border-border bg-bg/40 hover:border-foreground/25 hover:bg-surface-hover/60",
                            disabled && "cursor-not-allowed opacity-60",
                          )}
                        >
                          <input
                            type="checkbox"
                            disabled={disabled}
                            checked={checked}
                            onChange={() => onChange(toggleAcl(selected, item.id))}
                            className="mt-0.5 shrink-0 accent-foreground"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="break-all font-mono text-[11px] font-medium leading-snug text-foreground">
                              {item.id}
                            </div>
                            {item.description && (
                              <div className="mt-0.5 text-[11px] leading-snug text-muted">
                                {item.description}
                              </div>
                            )}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

export function ApiTokensManager() {
  const [tokens, setTokens] = useState<ApiTokenItem[]>([]);
  const [aclMeta, setAclMeta] = useState<AclMetaItem[]>([]);
  const [canCreate, setCanCreate] = useState(false);
  const [canEdit, setCanEdit] = useState(false);
  const [canDelete, setCanDelete] = useState(false);
  const [canCustomizeAcl, setCanCustomizeAcl] = useState(false);
  const [canTailoredCv, setCanTailoredCv] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [aclFilter, setAclFilter] = useState<string>("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [createExpanded, setCreateExpanded] = useState(true);
  const [name, setName] = useState("");
  const [expiryMode, setExpiryMode] = useState<ExpiryMode>("forever");
  const [customExpiry, setCustomExpiry] = useState("");
  const [selectedAcls, setSelectedAcls] = useState<string[]>(["api.tailored_cv.execute"]);

  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [snippetTab, setSnippetTab] = useState<SnippetTab>("curl_bearer");
  const [copiedToken, setCopiedToken] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const [editTarget, setEditTarget] = useState<{
    id: string;
    name: string;
    acls: string[];
    expiryMode: ExpiryMode;
    customExpiry: string;
  } | null>(null);
  const [inspectToken, setInspectToken] = useState<ApiTokenItem | null>(null);

  const setMsg = useCallback((next: { text: string; tone?: "error" | "ok" } | null) => {
    notifyMsg(next);
  }, []);

  const isBusy = Boolean(busyAction);

  const aclMetaMap = useMemo(() => {
    const map = new Map<string, AclMetaItem>();
    for (const item of aclMeta) map.set(item.id, item);
    return map;
  }, [aclMeta]);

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
      const rawIds: string[] = Array.isArray(data.availableAcls) ? data.availableAcls : [];
      const rawMeta: AclMetaItem[] = Array.isArray(data.availableAclMeta) ? data.availableAclMeta : [];
      const normalizedMeta: AclMetaItem[] =
        rawMeta.length > 0
          ? rawMeta
          : rawIds.map((id) => {
              const { group, groupLabel } = classifyAclFallback(id);
              return { id, description: "", group, groupLabel, isSystem: true };
            });
      setAclMeta(normalizedMeta);
      const validIds = normalizedMeta.map((m) => m.id);
      setCanCreate(Boolean(data.canCreate ?? data.canManage));
      setCanEdit(Boolean(data.canEdit ?? data.canManage));
      setCanDelete(Boolean(data.canDelete ?? data.canManage));
      setCanCustomizeAcl(Boolean(data.canCustomizeAcl));
      setCanTailoredCv(Boolean(data.canTailoredCv));
      setSelectedAcls((prev) => {
        const filtered = prev.filter((p) => validIds.includes(p));
        if (filtered.length > 0) return filtered;
        if (validIds.includes("api.tailored_cv.execute")) return ["api.tailored_cv.execute"];
        return validIds.slice(0, 1);
      });
    } catch {
      setMsg({ text: "Gagal terhubung ke server.", tone: "error" });
    } finally {
      setLoading(false);
    }
  }, [setMsg]);

  useEffect(() => {
    loadTokens();
  }, [loadTokens]);

  const stats = useMemo(() => {
    let active = 0;
    let inactive = 0;
    let expired = 0;
    for (const t of tokens) {
      if (isTokenExpired(t)) expired += 1;
      else if (t.active) active += 1;
      else inactive += 1;
    }
    return { total: tokens.length, active, inactive, expired };
  }, [tokens]);

  const usedAclOptions = useMemo(() => {
    const set = new Set<string>();
    for (const t of tokens) {
      for (const a of t.acls) set.add(a);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [tokens]);

  const filteredTokens = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tokens.filter((t) => {
      const expired = isTokenExpired(t);
      if (statusFilter === "active" && (expired || !t.active)) return false;
      if (statusFilter === "inactive" && (expired || t.active)) return false;
      if (statusFilter === "expired" && !expired) return false;
      if (aclFilter !== "all" && !t.acls.includes(aclFilter)) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.prefix.toLowerCase().includes(q) ||
        t.acls.some((a) => a.toLowerCase().includes(q))
      );
    });
  }, [tokens, searchQuery, statusFilter, aclFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredTokens.length / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const paginatedTokens = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredTokens.slice(start, start + pageSize);
  }, [filteredTokens, safePage, pageSize]);

  const hasActiveFilter = Boolean(searchQuery.trim() || statusFilter !== "all" || aclFilter !== "all");

  function resetFilters() {
    setSearchQuery("");
    setStatusFilter("all");
    setAclFilter("all");
    setPage(1);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (isBusy) return;
    setMsg(null);
    setRevealedToken(null);
    const expiresAt = computeExpiryIso(expiryMode, customExpiry);
    if (expiryMode === "custom" && !expiresAt) {
      setMsg({ text: "Pilih tanggal kedaluwarsa yang valid.", tone: "error" });
      return;
    }
    if (canCustomizeAcl && selectedAcls.length === 0) {
      setMsg({ text: "Pilih minimal 1 ACL yang diizinkan untuk token ini.", tone: "error" });
      return;
    }
    setBusyAction("Membuat token API...");
    try {
      const res = await fetch("/api/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          canCustomizeAcl ? { name, acls: selectedAcls, expiresAt } : { name, expiresAt },
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        setMsg({ text: data.error || "Gagal membuat token API.", tone: "error" });
        return;
      }
      setName("");
      setRevealedToken(data.rawToken || null);
      setSnippetTab("curl_bearer");
      setMsg({ text: "Token API baru berhasil dibuat.", tone: "ok" });
      await loadTokens();
    } catch {
      setMsg({ text: "Gagal terhubung ke server.", tone: "error" });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRegenerate(t: ApiTokenItem) {
    if (isBusy) return;
    const confirmed = await confirmAction({
      title: "Regenerate Token?",
      text: `Token lama "${t.name}" akan langsung tidak berlaku.`,
      confirmText: "Ya, Regenerate",
      danger: true,
    });
    if (!confirmed) return;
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
      setSnippetTab("curl_bearer");
      setMsg({ text: `Token "${t.name}" berhasil di-regenerate. Salin token baru di atas.`, tone: "ok" });
      await loadTokens();
    } catch {
      setMsg({ text: "Gagal terhubung ke server.", tone: "error" });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleToggleActive(t: ApiTokenItem) {
    if (isBusy) return;
    setBusyAction("Mengubah status token...");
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
    } catch {
      setMsg({ text: "Gagal terhubung ke server.", tone: "error" });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDelete(t: ApiTokenItem) {
    if (isBusy) return;
    const confirmed = await confirmAction({
      title: "Hapus Token?",
      text: `Integrasi yang memakai token "${t.name}" akan langsung berhenti.`,
      confirmText: "Ya, Hapus",
      danger: true,
    });
    if (!confirmed) return;
    setBusyAction("Menghapus token API...");
    try {
      setMsg(null);
      const res = await fetch(`/api/tokens?id=${encodeURIComponent(t.id)}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) {
        setMsg({ text: data.error || "Gagal menghapus token.", tone: "error" });
        return;
      }
      setMsg({ text: `Token "${t.name}" dihapus.`, tone: "ok" });
      await loadTokens();
    } catch {
      setMsg({ text: "Gagal terhubung ke server.", tone: "error" });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (isBusy || !editTarget) return;
    setMsg(null);
    const expiresAt = computeExpiryIso(editTarget.expiryMode, editTarget.customExpiry);
    if (editTarget.expiryMode === "custom" && !expiresAt) {
      setMsg({ text: "Pilih tanggal kedaluwarsa yang valid.", tone: "error" });
      return;
    }
    if (canCustomizeAcl && editTarget.acls.length === 0) {
      setMsg({ text: "Pilih minimal 1 ACL yang diizinkan.", tone: "error" });
      return;
    }
    setBusyAction("Menyimpan perubahan token...");
    try {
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
    } catch {
      setMsg({ text: "Gagal terhubung ke server.", tone: "error" });
    } finally {
      setBusyAction(null);
    }
  }

  const originUrl = typeof window !== "undefined" ? window.location.origin : "https://career.asal.my.id";
  const activeSnippet = useMemo(() => {
    if (!revealedToken) return "";
    const endpoint = canTailoredCv ? "/api/v1/tailored-cv" : "/api/auth/me";
    if (snippetTab === "curl_bearer") {
      return canTailoredCv
        ? `curl -X POST "${originUrl}${endpoint}" \\\n  -H "Authorization: Bearer ${revealedToken}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"referenceCv":"JVBERi0xLjQKJ...","jobDescription":"Senior Backend...","async":true,"callbackUrl":"https://example.com/hook"}'`
        : `curl "${originUrl}${endpoint}" \\\n  -H "Authorization: Bearer ${revealedToken}"`;
    }
    if (snippetTab === "fetch_js") {
      return canTailoredCv
        ? `const res = await fetch("${originUrl}${endpoint}", {\n  method: "POST",\n  headers: {\n    "Authorization": "Bearer ${revealedToken}",\n    "Content-Type": "application/json",\n  },\n  body: JSON.stringify({\n    referenceCv: "JVBERi0xLjQKJ...",\n    jobDescription: "Senior Backend...",\n    async: true,\n    callbackUrl: "https://example.com/hook",\n  }),\n});\nconst data = await res.json();`
        : `const res = await fetch("${originUrl}${endpoint}", {\n  headers: { "Authorization": "Bearer ${revealedToken}" },\n});\nconst data = await res.json();`;
    }
    return canTailoredCv
      ? `curl -X POST "${originUrl}${endpoint}?token=${revealedToken}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"referenceCv":"JVBERi0xLjQKJ...","jobDescription":"Senior Backend..."}'`
      : `curl "${originUrl}${endpoint}?token=${revealedToken}"`;
  }, [revealedToken, snippetTab, canTailoredCv, originUrl]);

  async function copyText(text: string, type: "token" | "snippet") {
    try {
      await navigator.clipboard.writeText(text);
      if (type === "token") {
        setCopiedToken(true);
        setTimeout(() => setCopiedToken(false), 2000);
      } else {
        setCopiedSnippet(true);
        setTimeout(() => setCopiedSnippet(false), 2000);
      }
    } catch {
      setMsg({ text: "Gagal menyalin ke clipboard.", tone: "error" });
    }
  }

  function renderStatusBadge(t: ApiTokenItem) {
    if (isTokenExpired(t)) return <Badge tone="bad">Kedaluwarsa</Badge>;
    if (t.active) return <Badge tone="good">Aktif</Badge>;
    return <Badge tone="warn">Nonaktif</Badge>;
  }

  function openEdit(t: ApiTokenItem) {
    setEditTarget({
      id: t.id,
      name: t.name,
      acls: [...t.acls],
      expiryMode: t.expiresAt ? "custom" : "forever",
      customExpiry: toDatetimeLocal(t.expiresAt),
    });
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-4 pb-24 sm:p-6">
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <KeyRound className="size-5 shrink-0 text-foreground" />
            <h1 className="text-xl font-bold tracking-tight text-foreground">API & Token</h1>
          </div>
          <p className="mt-1 text-sm text-muted">
            Kelola token integrasi dengan masa berlaku dan ACL terstruktur. Disarankan memakai header{" "}
            <code className="rounded bg-bg px-1 py-0.5 text-xs">Authorization: Bearer</code> (query{" "}
            <code className="rounded bg-bg px-1 py-0.5 text-xs">?token=</code> tersedia sebagai alternatif).
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loading || isBusy}
          onClick={loadTokens}
          className="self-start sm:self-auto"
        >
          <RefreshCw className={cn("size-4", loading && "animate-spin")} />
          Refresh
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-md border border-border bg-surface p-3.5">
          <p className="text-[11px] font-medium uppercase tracking-wider text-faint">Total Token</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">{stats.total}</p>
        </div>
        <div className="rounded-md border border-border bg-surface p-3.5">
          <p className="text-[11px] font-medium uppercase tracking-wider text-faint">Aktif</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-success">{stats.active}</p>
        </div>
        <div className="rounded-md border border-border bg-surface p-3.5">
          <p className="text-[11px] font-medium uppercase tracking-wider text-faint">Nonaktif / Expired</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">
            {stats.inactive + stats.expired}
            {stats.expired > 0 && (
              <span className="ml-1.5 text-xs font-medium text-destructive">({stats.expired} exp)</span>
            )}
          </p>
        </div>
        <div className="rounded-md border border-border bg-surface p-3.5">
          <p className="text-[11px] font-medium uppercase tracking-wider text-faint">ACL Tersedia</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">
            {canCustomizeAcl ? aclMeta.length : 1}
          </p>
        </div>
      </div>

      {busyAction && (
        <div className="fixed bottom-5 left-5 z-50 flex items-center gap-2 rounded-md border border-border bg-card px-3.5 py-2 text-xs font-medium text-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          <span>{busyAction}</span>
        </div>
      )}

      {revealedToken && (
        <div className="rounded-md border border-warning-border bg-warning-soft/40 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <ShieldCheck className="size-4 shrink-0 text-warning" />
                <p className="text-xs font-semibold uppercase tracking-wider text-warning">
                  Token API Baru (hanya tampil 1 kali)
                </p>
              </div>
              <p className="mt-1 text-xs text-muted">
                Salin dan simpan token ini sekarang. Setelah halaman ditutup atau di-refresh, token penuh tidak akan ditampilkan kembali.
              </p>
              <div className="mt-2.5 flex flex-col gap-2 rounded-md border border-border bg-surface px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                <code className="break-all font-mono text-xs font-semibold text-foreground sm:text-sm">
                  {revealedToken}
                </code>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => copyText(revealedToken, "token")}
                  className="shrink-0 self-start sm:self-auto"
                >
                  {copiedToken ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                  {copiedToken ? "Tersalin" : "Salin Token"}
                </Button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setRevealedToken(null)}
              aria-label="Tutup panel token baru"
              className="self-end rounded p-1 text-faint hover:bg-surface hover:text-foreground sm:self-start"
            >
              <X className="size-4" />
            </button>
          </div>

          <div className="mt-3 rounded-md border border-border bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: "curl_bearer", label: "cURL (Bearer)" },
                    { id: "fetch_js", label: "Fetch JS" },
                    { id: "curl_query", label: "cURL (Query)" },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSnippetTab(tab.id)}
                    className={cn(
                      "rounded px-2.5 py-1 text-[11px] font-medium transition-colors",
                      snippetTab === tab.id
                        ? "bg-primary text-primary-foreground"
                        : "text-muted hover:text-foreground",
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 px-2 text-[11px]"
                onClick={() => copyText(activeSnippet, "snippet")}
              >
                {copiedSnippet ? <Check className="size-3" /> : <Copy className="size-3" />}
                {copiedSnippet ? "Tersalin" : "Salin Contoh"}
              </Button>
            </div>
            <pre className="overflow-x-auto bg-bg p-3 font-mono text-[11px] leading-relaxed text-muted">
              {activeSnippet}
            </pre>
          </div>
        </div>
      )}

      {canCreate && (
        <section className="overflow-hidden rounded-md border border-border bg-surface">
          <button
            type="button"
            onClick={() => setCreateExpanded((v) => !v)}
            className="flex w-full items-center justify-between gap-2 border-b border-border px-4 py-3 text-left transition-colors hover:bg-surface-hover/50"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Plus className="size-4" />
              <span>Buat Token API Baru</span>
            </div>
            <div className="flex items-center gap-2 text-xs text-muted">
              {canCustomizeAcl && (
                <Badge variant="outline" className="font-mono text-[10px]">
                  {selectedAcls.length} ACL
                </Badge>
              )}
              {createExpanded ? (
                <ChevronDown className="size-4 text-faint" />
              ) : (
                <ChevronRight className="size-4 text-faint" />
              )}
            </div>
          </button>

          {createExpanded && (
            <form onSubmit={handleCreate} className="flex flex-col gap-4 p-4">
              <div className="grid gap-3 md:grid-cols-12">
                <div className="md:col-span-5">
                  <label className="mb-1 block text-xs font-medium text-muted">Nama Token</label>
                  <Input
                    type="text"
                    required
                    disabled={isBusy}
                    placeholder="contoh: Webhook n8n / Bot CV"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
                <div className={expiryMode === "custom" ? "md:col-span-3" : "md:col-span-4"}>
                  <label className="mb-1 block text-xs font-medium text-muted">Masa Berlaku</label>
                  <select
                    value={expiryMode}
                    disabled={isBusy}
                    onChange={(e) => setExpiryMode(e.target.value as ExpiryMode)}
                    className="h-9 w-full rounded-md border border-border bg-bg px-3 text-sm text-foreground disabled:opacity-60"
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
                  <div className="md:col-span-4">
                    <label className="mb-1 block text-xs font-medium text-muted">Tanggal Kedaluwarsa</label>
                    <Input
                      type="datetime-local"
                      required
                      disabled={isBusy}
                      value={customExpiry}
                      onChange={(e) => setCustomExpiry(e.target.value)}
                    />
                  </div>
                ) : (
                  <div className="flex items-end md:col-span-3">
                    <Button type="submit" disabled={isBusy} className="w-full">
                      {busyAction === "Membuat token API..." ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Plus className="size-4" />
                      )}
                      {busyAction === "Membuat token API..." ? "Membuat..." : "Buat Token"}
                    </Button>
                  </div>
                )}
              </div>

              {canCustomizeAcl && (
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted">
                      Hak Akses (ACL Token)
                    </span>
                    <span className="text-[11px] text-faint">
                      {selectedAcls.length} dari {aclMeta.length} ACL dipilih
                    </span>
                  </div>
                  <AclPicker
                    items={aclMeta}
                    selected={selectedAcls}
                    onChange={setSelectedAcls}
                    disabled={isBusy}
                  />
                </div>
              )}

              {expiryMode === "custom" && (
                <div className="flex justify-end">
                  <Button type="submit" disabled={isBusy} className="w-full sm:w-auto">
                    {busyAction === "Membuat token API..." ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Plus className="size-4" />
                    )}
                    {busyAction === "Membuat token API..." ? "Membuat..." : "Buat Token"}
                  </Button>
                </div>
              )}
            </form>
          )}
        </section>
      )}

      <section className="flex flex-col gap-3">
        <div className="flex flex-col gap-2 rounded-md border border-border bg-surface p-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-faint" />
            <Input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Cari nama token, prefix, atau ACL..."
              className="pl-9 pr-8"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setPage(1);
                }}
                aria-label="Hapus pencarian token"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-faint hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:flex lg:items-center">
            <select
              aria-label="Filter status token"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as StatusFilter);
                setPage(1);
              }}
              className="h-9 rounded-md border border-border bg-bg px-3 text-xs font-medium text-foreground"
            >
              <option value="all">Semua Status ({stats.total})</option>
              <option value="active">Aktif ({stats.active})</option>
              <option value="inactive">Nonaktif ({stats.inactive})</option>
              <option value="expired">Kedaluwarsa ({stats.expired})</option>
            </select>

            <select
              aria-label="Filter ACL token"
              value={aclFilter}
              onChange={(e) => {
                setAclFilter(e.target.value);
                setPage(1);
              }}
              className="h-9 max-w-full rounded-md border border-border bg-bg px-3 font-mono text-xs text-foreground lg:max-w-[240px]"
            >
              <option value="all">Semua ACL</option>
              {usedAclOptions.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>

            {hasActiveFilter && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={resetFilters}
                className="h-9 sm:col-span-2 lg:col-span-1"
              >
                <X className="size-3.5" /> Reset Filter
              </Button>
            )}
          </div>
        </div>

        {/* Desktop Table */}
        <div className="hidden overflow-hidden rounded-md border border-border bg-surface lg:block">
          <div className="overflow-x-auto">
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
                    <td colSpan={6} className="px-4 py-10 text-center text-muted">
                      <span className="inline-flex items-center gap-2 text-xs">
                        <Loader2 className="size-4 animate-spin" /> Memuat token API...
                      </span>
                    </td>
                  </tr>
                ) : paginatedTokens.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-xs text-muted">
                      {hasActiveFilter
                        ? "Tidak ada token yang cocok dengan pencarian atau filter."
                        : "Belum ada token API yang dibuat."}
                    </td>
                  </tr>
                ) : (
                  paginatedTokens.map((t) => (
                    <tr key={t.id} className="transition-colors hover:bg-surface-hover/40">
                      <td className="px-4 py-3">
                        <div className="font-medium text-foreground">{t.name}</div>
                        <div className="mt-0.5 font-mono text-xs text-faint">{t.prefix}...</div>
                      </td>
                      <td className="px-4 py-3">{renderStatusBadge(t)}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-muted">
                        {t.expiresAt ? formatDateTime(t.expiresAt) : "Selamanya"}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {t.acls.slice(0, 3).map((a) => (
                            <Badge key={a} variant="outline" className="font-mono text-[10px]">
                              {a}
                            </Badge>
                          ))}
                          {t.acls.length > 3 && (
                            <button
                              type="button"
                              onClick={() => setInspectToken(t)}
                              className="inline-flex items-center rounded-md border border-border bg-bg px-1.5 py-0.5 text-[10px] font-semibold text-foreground hover:bg-surface-hover"
                            >
                              +{t.acls.length - 3} lainnya
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-faint">
                        {formatDateTime(t.lastUsedAt)}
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
                                  disabled={isBusy}
                                  onClick={() => openEdit(t)}
                                >
                                  <Pencil className="size-3.5" /> {canCustomizeAcl ? "ACL" : "Edit"}
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={isBusy}
                                  onClick={() => handleRegenerate(t)}
                                >
                                  <RefreshCw className="size-3.5" /> Regenerate
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={isBusy}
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
                                disabled={isBusy}
                                aria-label={`Hapus token ${t.name}`}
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
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Mobile & Tablet Card List */}
        <div className="space-y-3 lg:hidden">
          {loading ? (
            <div className="rounded-md border border-border bg-surface px-4 py-8 text-center text-xs text-muted">
              <span className="inline-flex items-center gap-2">
                <Loader2 className="size-4 animate-spin" /> Memuat token API...
              </span>
            </div>
          ) : paginatedTokens.length === 0 ? (
            <div className="rounded-md border border-border bg-surface px-4 py-8 text-center text-xs text-muted">
              {hasActiveFilter
                ? "Tidak ada token yang cocok dengan pencarian atau filter."
                : "Belum ada token API yang dibuat."}
            </div>
          ) : (
            paginatedTokens.map((t) => (
              <div key={t.id} className="flex flex-col gap-3 rounded-md border border-border bg-surface p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="break-words font-medium text-foreground">{t.name}</div>
                    <div className="mt-0.5 break-all font-mono text-xs text-faint">{t.prefix}...</div>
                  </div>
                  <div className="shrink-0">{renderStatusBadge(t)}</div>
                </div>

                <div className="grid grid-cols-1 gap-2 rounded-md border border-border bg-bg/60 p-2.5 text-xs sm:grid-cols-2">
                  <div>
                    <div className="text-[10px] font-medium uppercase tracking-wider text-faint">Kedaluwarsa</div>
                    <div className="mt-0.5 text-foreground">
                      {t.expiresAt ? formatDateTime(t.expiresAt) : "Selamanya"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-medium uppercase tracking-wider text-faint">Terakhir Dipakai</div>
                    <div className="mt-0.5 text-foreground">{formatDateTime(t.lastUsedAt)}</div>
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 text-[10px] font-medium uppercase tracking-wider text-faint">
                    ACL ({t.acls.length})
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {t.acls.slice(0, 4).map((a) => (
                      <Badge key={a} variant="outline" className="break-all font-mono text-[10px]">
                        {a}
                      </Badge>
                    ))}
                    {t.acls.length > 4 && (
                      <button
                        type="button"
                        onClick={() => setInspectToken(t)}
                        className="inline-flex items-center rounded-md border border-border bg-bg px-1.5 py-0.5 text-[10px] font-semibold text-foreground hover:bg-surface-hover"
                      >
                        +{t.acls.length - 4} lainnya
                      </button>
                    )}
                  </div>
                </div>

                {(canEdit || canDelete) && (
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-2.5">
                    {canEdit && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => openEdit(t)}
                        >
                          <Pencil className="size-3.5" /> {canCustomizeAcl ? "ACL" : "Edit"}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => handleRegenerate(t)}
                        >
                          <RefreshCw className="size-3.5" /> Regenerate
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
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
                        disabled={isBusy}
                        aria-label={`Hapus token ${t.name}`}
                        className="ml-auto text-destructive hover:border-destructive/40"
                        onClick={() => handleDelete(t)}
                      >
                        <Trash2 className="size-3.5" /> Hapus
                      </Button>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        <TablePagination
          page={safePage}
          totalItems={filteredTokens.length}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          itemLabel="token"
        />
      </section>

      <Modal
        isOpen={Boolean(editTarget)}
        onClose={() => !isBusy && setEditTarget(null)}
        labelledBy="edit-token-title"
        panelClassName="max-w-2xl"
      >
        {editTarget && (
          <form onSubmit={handleSaveEdit} className="flex flex-col gap-4">
            <h2 id="edit-token-title" className="text-base font-semibold text-foreground">
              {canCustomizeAcl ? "Edit ACL & Masa Berlaku Token" : "Edit Token"}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Nama Token</label>
                <Input
                  type="text"
                  required
                  disabled={isBusy}
                  value={editTarget.name}
                  onChange={(e) => setEditTarget({ ...editTarget, name: e.target.value })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Masa Berlaku</label>
                <select
                  value={editTarget.expiryMode}
                  disabled={isBusy}
                  onChange={(e) => setEditTarget({ ...editTarget, expiryMode: e.target.value as ExpiryMode })}
                  className="h-9 w-full rounded-md border border-border bg-bg px-3 text-sm text-foreground disabled:opacity-60"
                >
                  <option value="forever">Selamanya</option>
                  <option value="7d">+7 Hari dari Sekarang</option>
                  <option value="30d">+30 Hari dari Sekarang</option>
                  <option value="90d">+90 Hari dari Sekarang</option>
                  <option value="365d">+365 Hari dari Sekarang</option>
                  <option value="custom">Tanggal & Jam Kustom</option>
                </select>
              </div>
            </div>
            {editTarget.expiryMode === "custom" && (
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Tanggal Kedaluwarsa</label>
                <Input
                  type="datetime-local"
                  required
                  disabled={isBusy}
                  value={editTarget.customExpiry}
                  onChange={(e) => setEditTarget({ ...editTarget, customExpiry: e.target.value })}
                />
              </div>
            )}
            {canCustomizeAcl && (
              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-muted">ACL Token</label>
                  <span className="text-[11px] text-faint">
                    {editTarget.acls.length} dari {aclMeta.length} dipilih
                  </span>
                </div>
                <AclPicker
                  items={aclMeta}
                  selected={editTarget.acls}
                  onChange={(next) => setEditTarget({ ...editTarget, acls: next })}
                  disabled={isBusy}
                  maxHeightClass="max-h-72"
                />
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isBusy}
                onClick={() => setEditTarget(null)}
              >
                Batal
              </Button>
              <Button type="submit" size="sm" disabled={isBusy}>
                {busyAction === "Menyimpan perubahan token..." && (
                  <Loader2 className="size-3.5 animate-spin" />
                )}
                {busyAction === "Menyimpan perubahan token..." ? "Menyimpan..." : "Simpan Perubahan"}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        isOpen={Boolean(inspectToken)}
        onClose={() => setInspectToken(null)}
        labelledBy="inspect-token-acl-title"
        panelClassName="max-w-lg"
      >
        {inspectToken && (
          <div className="flex flex-col gap-3">
            <div>
              <h2 id="inspect-token-acl-title" className="text-base font-semibold text-foreground">
                Daftar ACL: {inspectToken.name}
              </h2>
              <p className="mt-0.5 font-mono text-xs text-faint">
                {inspectToken.prefix}... ({inspectToken.acls.length} izin)
              </p>
            </div>
            <div className="max-h-72 space-y-1.5 overflow-y-auto pr-0.5">
              {inspectToken.acls.map((acl) => {
                const meta = aclMetaMap.get(acl);
                return (
                  <div key={acl} className="rounded-md border border-border bg-bg px-3 py-2">
                    <div className="break-all font-mono text-xs font-medium text-foreground">{acl}</div>
                    {meta?.description && (
                      <div className="mt-0.5 text-[11px] text-muted">{meta.description}</div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="flex justify-end">
              <Button type="button" variant="outline" size="sm" onClick={() => setInspectToken(null)}>
                Tutup
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
