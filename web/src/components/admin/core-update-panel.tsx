"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileDiff,
  History,
  Loader2,
  RefreshCw,
  Search,
  Shield,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { confirmAction, notifyMsg } from "@/lib/swal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";

type CoreFileStatus = "NEW" | "MODIFIED" | "PROTECTED" | "LOCAL_ONLY";

type CoreFileRow = {
  path: string;
  status: CoreFileStatus;
  category: string;
  localSha: string | null;
  upstreamSha: string | null;
  protected: boolean;
};

type ReleaseInfo = {
  tagName: string;
  name: string;
  publishedAt: string | null;
  body: string;
  htmlUrl: string;
};

type HistoryItem = {
  id: string;
  localVersion: string;
  upstreamVersion: string;
  upstreamSha: string | null;
  selectedFiles: string[];
  stats: { fileCount: number; additions: number; deletions: number; newCount: number; modifiedCount: number };
  patchFilename: string;
  u3Key: string | null;
  patchSizeBytes: number | null;
  createdBy: string | null;
  createdAt: number;
};

type ApiResponse = {
  upstreamRepo: string;
  localVersion: string;
  upstreamVersion: string;
  upstreamSha: string;
  hasUpdate: boolean;
  checkedAt: number;
  release: ReleaseInfo | null;
  counts: {
    totalCompared: number;
    newFiles: number;
    modifiedFiles: number;
    protectedFiles: number;
    localOnlyFiles: number;
  };
  files: CoreFileRow[];
  maxPatchFiles: number;
  history: HistoryItem[];
  canApply: boolean;
  canDelete: boolean;
  u3Enabled: boolean;
};

type DiffPayload = {
  path: string;
  status: "NEW" | "MODIFIED" | "UNCHANGED";
  additions: number;
  deletions: number;
  diff: string;
};

export function CoreUpdatePanel() {
  const [data, setData] = useState<ApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [insightBusy, setInsightBusy] = useState(false);
  const [insightResult, setInsightResult] = useState<{ mode: string; insight: string } | null>(null);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiCatalogLoading, setAiCatalogLoading] = useState(false);
  const [aiProviders, setAiProviders] = useState<Array<{ id: string; name: string }>>([]);
  const [aiModels, setAiModels] = useState<Array<{ provider: string; model: string; label?: string }>>([]);
  const [selectedAiProvider, setSelectedAiProvider] = useState("");
  const [selectedAiModel, setSelectedAiModel] = useState("");
  const [tab, setTab] = useState<"compare" | "migrate" | "history">("compare");
  const [filterMode, setFilterMode] = useState<"selectable" | "all" | "NEW" | "MODIFIED" | "PROTECTED" | "LOCAL_ONLY">("selectable");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [lastPatchName, setLastPatchName] = useState("core-update-latest.patch");
  const [historyBusyId, setHistoryBusyId] = useState<string | null>(null);

  const [diffModal, setDiffModal] = useState<{ open: boolean; loading: boolean; payload: DiffPayload | null; error: string }>({
    open: false,
    loading: false,
    payload: null,
    error: "",
  });

  const load = useCallback(async (refresh = false) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/core-update${refresh ? "?refresh=1" : ""}`);
      const json = await res.json();
      if (!res.ok) {
        notifyMsg({ text: json.error || "Gagal memeriksa upstream core.", tone: "error" });
        return;
      }
      setData(json as ApiResponse);
      if (Array.isArray(json.history) && json.history[0]?.patchFilename) {
        setLastPatchName(String(json.history[0].patchFilename));
      }
    } catch {
      notifyMsg({ text: "Gagal terhubung ke server.", tone: "error" });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  const filtered = useMemo(() => {
    const files = data?.files || [];
    const q = query.trim().toLowerCase();
    return files.filter((f) => {
      if (filterMode === "selectable" && (f.protected || f.status === "LOCAL_ONLY")) return false;
      if (filterMode !== "all" && filterMode !== "selectable" && f.status !== filterMode) return false;
      if (!q) return true;
      return f.path.toLowerCase().includes(q) || f.category.toLowerCase().includes(q);
    });
  }, [data, filterMode, query]);

  const maxFiles = data?.maxPatchFiles || 30;
  const aiModelsForProvider = useMemo(
    () =>
      selectedAiProvider
        ? aiModels.filter((m) => m.provider.toLowerCase() === selectedAiProvider.toLowerCase())
        : aiModels,
    [aiModels, selectedAiProvider],
  );
  const selectedArr = useMemo(() => Array.from(selected), [selected]);

  function toggleSelect(file: CoreFileRow) {
    if (file.protected || file.status === "LOCAL_ONLY") return;
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(file.path)) {
        next.delete(file.path);
      } else {
        if (next.size >= maxFiles) {
          notifyMsg({ text: `Maksimal ${maxFiles} file per export patch sinkron.`, tone: "error" });
          return prev;
        }
        next.add(file.path);
      }
      return next;
    });
  }

  const visibleSelectable = useMemo(
    () => filtered.filter((f) => !f.protected && f.status !== "LOCAL_ONLY"),
    [filtered],
  );
  const allVisibleSelected = useMemo(
    () =>
      visibleSelectable.length > 0 &&
      visibleSelectable.slice(0, maxFiles).every((f) => selected.has(f.path)),
    [visibleSelectable, maxFiles, selected],
  );

  function handleToggleCheckAll() {
    if (filterMode !== "selectable" || visibleSelectable.length === 0) return;
    if (allVisibleSelected) {
      const visibleSet = new Set(visibleSelectable.map((f) => f.path));
      setSelected((prev) => new Set(Array.from(prev).filter((p) => !visibleSet.has(p))));
      return;
    }
    const next = new Set(selected);
    let capped = false;
    for (const f of visibleSelectable) {
      if (next.has(f.path)) continue;
      if (next.size >= maxFiles) {
        capped = true;
        break;
      }
      next.add(f.path);
    }
    setSelected(next);
    if (capped) {
      notifyMsg({
        text: `Maksimal ${maxFiles} file per export patch sinkron. ${next.size} file pertama dipilih.`,
        tone: "ok",
      });
    }
  }

    async function openDiff(filePath: string) {
    setDiffModal({ open: true, loading: true, payload: null, error: "" });
    try {
      const res = await fetch(`/api/admin/core-update/diff?path=${encodeURIComponent(filePath)}`);
      const json = await res.json();
      if (!res.ok) {
        setDiffModal({ open: true, loading: false, payload: null, error: json.error || "Gagal memuat diff." });
        return;
      }
      setDiffModal({ open: true, loading: false, payload: json as DiffPayload, error: "" });
    } catch {
      setDiffModal({ open: true, loading: false, payload: null, error: "Gagal terhubung ke server." });
    }
  }

  async function handleExportPatch() {
    if (!data?.canApply || selectedArr.length === 0 || exporting) return;
    setExporting(true);
    try {
      const res = await fetch("/api/admin/core-update/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paths: selectedArr }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: "Gagal meng-export file .patch." }));
        notifyMsg({ text: err.error || "Gagal meng-export file .patch.", tone: "error" });
        return;
      }
      const filename = res.headers.get("X-Patch-Filename") || `core-update-${data.localVersion}-to-${data.upstreamVersion}.patch`;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setLastPatchName(filename);
      setTab("migrate");
      notifyMsg({ text: `Berhasil mengunduh ${filename}. Panduan migrasi dibuka.`, tone: "ok" });
      await load(false);
    } catch {
      notifyMsg({ text: "Gagal terhubung ke server.", tone: "error" });
    } finally {
      setExporting(false);
    }
  }

  async function openInsightModal() {
    if (selectedArr.length === 0 || insightBusy) return;
    setAiModalOpen(true);
    if (aiProviders.length > 0) return;
    setAiCatalogLoading(true);
    try {
      const [pRes, mRes] = await Promise.all([fetch("/api/providers"), fetch("/api/models")]);
      if (pRes.ok) {
        const pj = await pRes.json();
        const list = Array.isArray(pj.effectiveProviders) ? pj.effectiveProviders : [];
        setAiProviders(
          list
            .filter((x: { status?: string; id?: string }) => x && x.id && x.status === "active")
            .map((x: { id: string; name?: string }) => ({ id: x.id, name: x.name || x.id })),
        );
      }
      if (mRes.ok) {
        const mj = await mRes.json();
        const list = Array.isArray(mj.models) ? mj.models : Array.isArray(mj.items) ? mj.items : [];
        setAiModels(
          list
            .filter((x: { provider?: string; model?: string }) => x && x.provider && x.model)
            .map((x: { provider: string; model: string; label?: string }) => ({
              provider: x.provider,
              model: x.model,
              label: x.label || x.model,
            })),
        );
      }
    } catch {
    } finally {
      setAiCatalogLoading(false);
    }
  }

  async function handleGenerateInsight() {
    if (selectedArr.length === 0 || insightBusy) return;
    setInsightBusy(true);
    try {
      const res = await fetch("/api/admin/core-update/insight", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paths: selectedArr.slice(0, 10),
          ...(selectedAiProvider ? { aiProvider: selectedAiProvider } : {}),
          ...(selectedAiModel ? { aiModel: selectedAiModel } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        notifyMsg({ text: json.error || "Gagal membuat insight perubahan.", tone: "error" });
        return;
      }
      setAiModalOpen(false);
      setInsightResult({ mode: String(json.mode || "deterministic"), insight: String(json.insight || "") });
      notifyMsg({
        text: json.mode === "ai" ? "AI Insight berhasil dibuat." : "Ringkasan otomatis dibuat (AI belum aktif).",
        tone: "ok",
      });
    } catch {
      notifyMsg({ text: "Gagal terhubung ke server.", tone: "error" });
    } finally {
      setInsightBusy(false);
    }
  }

  function formatBytes(bytes: number | null): string {
    if (!bytes || bytes <= 0) return "";
    if (bytes < 1024) return `${bytes} B`;
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  async function handleDownloadArchivedPatch(h: HistoryItem) {
    if (!h.u3Key || historyBusyId) return;
    setHistoryBusyId(`${h.id}:dl`);
    try {
      const res = await fetch(`/api/admin/core-update/history/${encodeURIComponent(h.id)}/download`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: "Gagal mengunduh arsip patch dari U3." }));
        notifyMsg({ text: err.error || "Gagal mengunduh arsip patch dari U3.", tone: "error" });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = h.patchFilename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notifyMsg({ text: `Arsip ${h.patchFilename} berhasil diunduh dari U3.`, tone: "ok" });
    } catch {
      notifyMsg({ text: "Gagal terhubung ke server.", tone: "error" });
    } finally {
      setHistoryBusyId(null);
    }
  }

  async function handleDeleteHistory(h: HistoryItem, mode: "u3_only" | "all") {
    if (!data?.canDelete || historyBusyId) return;
    const ok = await confirmAction({
      title: mode === "u3_only" ? "Hapus File U3 Saja?" : "Hapus Riwayat & File U3?",
      text:
        mode === "u3_only"
          ? `File arsip "${h.patchFilename}" akan dihapus dari U3 untuk menghemat storage, tetapi catatan riwayat di MySQL tetap disimpan.`
          : `Catatan riwayat "${h.patchFilename}" di MySQL${h.u3Key ? " beserta file arsipnya di U3" : ""} akan dihapus permanen.`,
      confirmText: mode === "u3_only" ? "Ya, Hapus File U3" : "Ya, Hapus Semua",
      danger: true,
    });
    if (!ok) return;
    setHistoryBusyId(`${h.id}:${mode}`);
    try {
      const qs = mode === "u3_only" ? "?mode=u3_only" : "";
      const res = await fetch(`/api/admin/core-update/history/${encodeURIComponent(h.id)}${qs}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) {
        notifyMsg({ text: json.error || "Gagal menghapus arsip/riwayat.", tone: "error" });
        return;
      }
      notifyMsg({
        text:
          mode === "u3_only"
            ? `File U3 untuk "${h.patchFilename}" dihapus. Riwayat MySQL tetap tersimpan.`
            : `Riwayat "${h.patchFilename}" dan file U3 berhasil dihapus.`,
        tone: "ok",
      });
      await load(false);
    } catch {
      notifyMsg({ text: "Gagal terhubung ke server.", tone: "error" });
    } finally {
      setHistoryBusyId(null);
    }
  }

    function copyText(text: string) {
    navigator.clipboard.writeText(text).then(() => notifyMsg({ text: "Perintah disalin.", tone: "ok" })).catch(() => {});
  }

  const branchName = useMemo(() => {
    const ver = (data?.upstreamVersion || "upstream").replace(/[^a-zA-Z0-9]/g, "");
    return `chore/core-update-${ver}`;
  }, [data?.upstreamVersion]);

  const migrationSteps = useMemo(
    () => [
      {
        title: "Step 1: Simpan patch ke /tmp/, buat branch baru, dan apply",
        cmd: `cd /opt/career-ops\ngit fetch origin\ngit checkout main\ngit pull origin main\ngit checkout -b ${branchName}\ngit apply --check /tmp/${lastPatchName}\ngit apply /tmp/${lastPatchName}`,
      },
      {
        title: "Step 2: Aktifkan flag build, hentikan sementara cloudflared, dan build memory-limited",
        cmd: `touch /tmp/co-sync.building\npkill -x cloudflared || true\ncd /opt/career-ops/web\nRAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack`,
      },
      {
        title: "Step 3: Restart via co-run.sh, nyalakan cloudflared dari /tmp/co-cf.cmd, dan hapus flag build",
        cmd: `pkill -f "ui-server.mjs" || true\npkill -f "next-server" || true\nif ! pgrep -f "/opt/career-ops/scripts/deploy/co-run.sh" >/dev/null 2>&1; then\n  nohup /opt/career-ops/scripts/deploy/co-run.sh >/dev/null 2>&1 &\nfi\nCF_RUN="$(cat /tmp/co-cf.cmd)"\nnohup $CF_RUN >/tmp/cloudflared.log 2>&1 &\nrm -f /tmp/co-sync.building`,
      },
      {
        title: "Step 4: Commit dan push branch untuk review PR",
        cmd: `cd /opt/career-ops\ngit add -A\ngit commit -m "chore(core): selective upstream update (${data?.localVersion || "?"} -> ${data?.upstreamVersion || "?"})"\ngit push -u origin ${branchName}`,
      },
      {
        title: "Step 5: Pasca-Merge (VPS 1 & VPS 2)",
        cmd: `cd /opt/career-ops\ngit checkout main\ngit pull origin main\ngit branch -D ${branchName}\n# VPS 2 otomatis tersinkronisasi lewat co-sync.sh`,
      },
    ],
    [branchName, lastPatchName, data?.localVersion, data?.upstreamVersion],
  );

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-4 pb-24 sm:p-6">
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground">Upstream Core Update</h1>
          <p className="mt-1 text-sm text-muted">
            Bandingkan file core lokal terhadap <code className="font-mono">career-ops-hq/career-ops</code> (perbandingan blob SHA/konten), preview diff, lalu export patch selektif secara sinkron. File custom terkunci otomatis.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" disabled={loading || exporting} onClick={() => load(true)}>
            <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} /> Cek Ulang
          </Button>
          {data?.canApply && (
            <Button
              type="button"
              size="sm"
              disabled={selectedArr.length === 0 || exporting || loading}
              onClick={handleExportPatch}
            >
              {exporting ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
              Export .patch ({selectedArr.length}/{maxFiles})
            </Button>
          )}
        </div>
      </div>

      {data && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-md border border-border bg-surface p-3">
            <div className="text-[11px] uppercase text-faint">Lokal → Upstream</div>
            <div className="mt-1 flex items-center gap-2 font-mono text-sm font-semibold text-foreground">
              <span>{data.localVersion}</span>
              <span className="text-faint">→</span>
              <span>{data.upstreamVersion}</span>
            </div>
            <div className="mt-1">
              {data.hasUpdate ? (
                <Badge tone="warn" className="text-[10px]">Update Tersedia</Badge>
              ) : (
                <Badge tone="good" className="text-[10px]">
                  <CheckCircle2 className="size-3" /> Sama
                </Badge>
              )}
            </div>
          </div>
          <div className="rounded-md border border-border bg-surface p-3">
            <div className="text-[11px] uppercase text-faint">Baru di Upstream</div>
            <div className="mt-1 text-xl font-bold text-foreground tabular-nums">{data.counts.newFiles}</div>
          </div>
          <div className="rounded-md border border-border bg-surface p-3">
            <div className="text-[11px] uppercase text-faint">Berubah (Core)</div>
            <div className="mt-1 text-xl font-bold text-foreground tabular-nums">{data.counts.modifiedFiles}</div>
          </div>
          <div className="rounded-md border border-border bg-surface p-3">
            <div className="text-[11px] uppercase text-faint">Protected / Blacklist</div>
            <div className="mt-1 text-xl font-bold text-foreground tabular-nums">{data.counts.protectedFiles}</div>
          </div>
          <div className="rounded-md border border-border bg-surface p-3">
            <div className="text-[11px] uppercase text-faint">Dipilih untuk Patch</div>
            <div className="mt-1 text-xl font-bold text-foreground tabular-nums">
              {selectedArr.length} <span className="text-xs font-normal text-muted">/ {maxFiles}</span>
            </div>
          </div>
        </div>
      )}

      {data?.release && (
        <div className="rounded-md border border-border bg-surface p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="font-mono text-[10px]">{data.release.tagName}</Badge>
              <span className="font-semibold text-foreground">{data.release.name}</span>
              {data.release.publishedAt && (
                <span className="text-faint">{new Date(data.release.publishedAt).toLocaleDateString("id-ID")}</span>
              )}
            </div>
            <a
              href={data.release.htmlUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-foreground"
            >
              Release Notes <ExternalLink className="size-3" />
            </a>
          </div>
          {data.release.body && (
            <pre className="mt-2 max-h-36 overflow-y-auto whitespace-pre-wrap rounded border border-border bg-bg p-2.5 font-mono text-[11px] text-muted">
              {data.release.body}
            </pre>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-1.5 border-b border-border pb-2">
        <button
          type="button"
          onClick={() => setTab("compare")}
          className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium ${
            tab === "compare" ? "bg-foreground text-background" : "border border-border bg-surface text-muted hover:text-foreground"
          }`}
        >
          Perbandingan File ({data?.counts.totalCompared ?? 0})
        </button>
        <button
          type="button"
          onClick={() => setTab("migrate")}
          className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium ${
            tab === "migrate" ? "bg-foreground text-background" : "border border-border bg-surface text-muted hover:text-foreground"
          }`}
        >
          Panduan Migrasi
        </button>
        <button
          type="button"
          onClick={() => setTab("history")}
          className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-3 py-1.5 text-xs font-medium ${
            tab === "history" ? "bg-foreground text-background" : "border border-border bg-surface text-muted hover:text-foreground"
          }`}
        >
          <History className="size-3.5" /> Riwayat Export ({data?.history?.length ?? 0})
        </button>
      </div>

      {tab === "compare" && (
        <div className="space-y-3">
          <div className="flex flex-col gap-2 rounded-md border border-border bg-surface p-3 lg:flex-row lg:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-faint" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari path file atau kategori..."
                className="pl-9 pr-8"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 text-faint hover:text-foreground"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>
            <select
              value={filterMode}
              onChange={(e) => setFilterMode(e.target.value as typeof filterMode)}
              className="h-9 rounded-md border border-border bg-bg px-3 text-xs font-medium text-foreground"
            >
              <option value="selectable">Core Boleh Dipilih</option>
              <option value="NEW">Baru di Upstream</option>
              <option value="MODIFIED">Berubah</option>
              <option value="PROTECTED">Protected / Blacklist</option>
              <option value="LOCAL_ONLY">Hanya di Lokal</option>
              <option value="all">Semua</option>
            </select>
            {filterMode === "selectable" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={visibleSelectable.length === 0}
                onClick={handleToggleCheckAll}
              >
                {allVisibleSelected ? "Uncheck All" : `Check All (${Math.min(visibleSelectable.length, maxFiles)})`}
              </Button>
            )}
                        <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={selectedArr.length === 0 || insightBusy}
              onClick={openInsightModal}
            >
              {insightBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
              Generate AI Insight
            </Button>
            {selectedArr.length > 0 && (
              <Button type="button" variant="outline" size="sm" onClick={() => setSelected(new Set())}>
                Reset Pilihan
              </Button>
            )}
          </div>

          {insightResult && (
            <div className="rounded-md border border-border bg-surface p-3.5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <Sparkles className="size-3.5" />
                  <span>Insight Perubahan ({insightResult.mode === "ai" ? "AI Summary" : "Ringkasan Otomatis"})</span>
                </div>
                <button type="button" onClick={() => setInsightResult(null)} className="text-faint hover:text-foreground">
                  <X className="size-4" />
                </button>
              </div>
              <pre className="whitespace-pre-wrap rounded border border-border bg-bg p-3 font-sans text-xs leading-relaxed text-muted">
                {insightResult.insight}
              </pre>
            </div>
          )}

          <div className="space-y-1.5">
            {loading ? (
              <div className="rounded-md border border-border bg-surface p-8 text-center text-xs text-muted">
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="size-4 animate-spin" /> Membandingkan tree lokal vs upstream GitHub...
                </span>
              </div>
            ) : filtered.length === 0 ? (
              <div className="rounded-md border border-border bg-surface p-8 text-center text-xs text-muted">
                Tidak ada file pada filter ini.
              </div>
            ) : (
              filtered.map((f) => {
                const isSelectable = !f.protected && f.status !== "LOCAL_ONLY";
                const checked = selected.has(f.path);
                return (
                  <div
                    key={f.path}
                    className={`flex flex-col gap-2 rounded-md border border-border bg-surface px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between ${
                      f.protected ? "opacity-75" : ""
                    }`}
                  >
                    <label className={`flex min-w-0 flex-1 items-start gap-2.5 ${isSelectable ? "cursor-pointer" : "cursor-not-allowed"}`}>
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        disabled={!isSelectable}
                        checked={checked}
                        onChange={() => toggleSelect(f)}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="break-all font-mono text-xs font-semibold text-foreground">{f.path}</span>
                          {f.status === "NEW" && <Badge tone="good" className="text-[10px]">NEW</Badge>}
                          {f.status === "MODIFIED" && <Badge tone="warn" className="text-[10px]">MODIFIED</Badge>}
                          {f.status === "LOCAL_ONLY" && <Badge tone="muted" className="text-[10px]">LOCAL ONLY</Badge>}
                          {f.protected && (
                            <Badge tone="info" className="text-[10px]">
                              <Shield className="size-3" /> Protected
                            </Badge>
                          )}
                          <Badge variant="outline" className="text-[10px]">{f.category}</Badge>
                        </div>
                        <div className="mt-0.5 font-mono text-[10px] text-faint">
                          Lokal: {f.localSha ? f.localSha.slice(0, 7) : "-"} | Upstream: {f.upstreamSha ? f.upstreamSha.slice(0, 7) : "-"}
                        </div>
                      </div>
                    </label>
                    {isSelectable && (
                      <Button type="button" size="sm" variant="outline" onClick={() => openDiff(f.path)} className="shrink-0 self-start sm:self-center">
                        <FileDiff className="size-3.5" /> Preview Diff
                      </Button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {tab === "migrate" && (
        <div className="space-y-3">
          <div className="rounded-md border border-border bg-surface p-3 text-xs text-muted">
            Patch terbaru: <code className="font-mono font-semibold text-foreground">{lastPatchName}</code> | Branch rekomendasi: <code className="font-mono font-semibold text-foreground">{branchName}</code>
          </div>
          {migrationSteps.map((st) => (
            <div key={st.title} className="overflow-hidden rounded-md border border-border bg-surface">
              <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
                <span className="text-xs font-semibold text-foreground">{st.title}</span>
                <Button type="button" size="sm" variant="outline" onClick={() => copyText(st.cmd)}>
                  <Copy className="size-3.5" /> Salin
                </Button>
              </div>
              <pre className="overflow-x-auto bg-bg p-3 font-mono text-[11px] leading-relaxed text-foreground">{st.cmd}</pre>
            </div>
          ))}
        </div>
      )}

      {tab === "history" && (
        <div className="space-y-2">
          {!data?.history || data.history.length === 0 ? (
            <div className="rounded-md border border-border bg-surface p-8 text-center text-xs text-muted">
              Belum ada riwayat export patch.
            </div>
          ) : (
            data.history.map((h) => (
              <div key={h.id} className="flex flex-col gap-2 rounded-md border border-border bg-surface p-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-foreground">{h.patchFilename}</span>
                    <Badge variant="outline" className="font-mono text-[10px]">{h.localVersion} → {h.upstreamVersion}</Badge>
                    <Badge tone="good" className="font-mono text-[10px]">+{h.stats.additions}</Badge>
                    <Badge tone="bad" className="font-mono text-[10px]">-{h.stats.deletions}</Badge>
                    {h.u3Key ? (
                      <Badge tone="info" className="text-[10px]">
                        U3 {h.patchSizeBytes ? `(${formatBytes(h.patchSizeBytes)})` : "Arsip"}
                      </Badge>
                    ) : (
                      <Badge tone="muted" className="text-[10px]">Tanpa File U3</Badge>
                    )}
                  </div>
                  <div className="mt-1 text-[11px] text-faint">
                    {h.stats.fileCount} file | Oleh {h.createdBy || "admin"} | {new Date(h.createdAt).toLocaleString("id-ID")}
                  </div>
                  <div className="mt-1 line-clamp-2 font-mono text-[10px] text-muted">
                    {h.selectedFiles.join(", ")}
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5 self-start sm:self-center">
                  {h.u3Key && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={Boolean(historyBusyId)}
                      onClick={() => handleDownloadArchivedPatch(h)}
                    >
                      {historyBusyId === `${h.id}:dl` ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
                      Download U3
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={Boolean(historyBusyId)}
                    onClick={() => {
                      setSelected(new Set(h.selectedFiles.slice(0, maxFiles)));
                      setLastPatchName(h.patchFilename);
                      setTab("compare");
                      notifyMsg({ text: `${h.selectedFiles.length} file dari riwayat dipilih ulang.`, tone: "ok" });
                    }}
                  >
                    Pilih Ulang
                  </Button>
                  {data?.canDelete && h.u3Key && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={Boolean(historyBusyId)}
                      onClick={() => handleDeleteHistory(h, "u3_only")}
                    >
                      {historyBusyId === `${h.id}:u3_only` ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                      Hapus File U3
                    </Button>
                  )}
                  {data?.canDelete && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={Boolean(historyBusyId)}
                      onClick={() => handleDeleteHistory(h, "all")}
                    >
                      {historyBusyId === `${h.id}:all` ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5 text-destructive" />}
                      Hapus Riwayat
                    </Button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      <Modal
        isOpen={aiModalOpen}
        onClose={() => !insightBusy && setAiModalOpen(false)}
        labelledBy="core-ai-insight-title"
        panelClassName="max-w-md"
      >
        <div className="space-y-4">
          <div>
            <h2 id="core-ai-insight-title" className="text-base font-semibold text-foreground">
              Pilih Provider & Model AI
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Analisis diff untuk {Math.min(selectedArr.length, 10)} file core terpilih (maksimal 10 file per analisis).
            </p>
          </div>
          {aiCatalogLoading ? (
            <div className="py-4 text-center text-xs text-muted">
              <Loader2 className="mr-1.5 inline size-3.5 animate-spin" /> Memuat daftar provider & model...
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Provider AI</label>
                <select
                  disabled={insightBusy}
                  value={selectedAiProvider}
                  onChange={(e) => {
                    setSelectedAiProvider(e.target.value);
                    setSelectedAiModel("");
                  }}
                  className="h-9 w-full rounded-md border border-border bg-bg px-3 text-xs text-foreground"
                >
                  <option value="">Default Sistem (Otomatis)</option>
                  {aiProviders.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.id})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Model AI</label>
                <select
                  disabled={insightBusy}
                  value={selectedAiModel}
                  onChange={(e) => setSelectedAiModel(e.target.value)}
                  className="h-9 w-full rounded-md border border-border bg-bg px-3 text-xs text-foreground"
                >
                  <option value="">Default Provider</option>
                  {aiModelsForProvider.map((m) => (
                    <option key={`${m.provider}::${m.model}`} value={m.model}>
                      {m.label || m.model} ({m.provider})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" size="sm" disabled={insightBusy} onClick={() => setAiModalOpen(false)}>
              Batal
            </Button>
            <Button type="button" size="sm" disabled={insightBusy} onClick={handleGenerateInsight}>
              {insightBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
              {insightBusy ? "Menganalisis..." : "Analisis Sekarang"}
            </Button>
          </div>
        </div>
      </Modal>

            <Modal
        isOpen={diffModal.open}
        onClose={() => setDiffModal({ open: false, loading: false, payload: null, error: "" })}
        labelledBy="core-diff-title"
        panelClassName="max-w-4xl"
      >
        <div className="flex max-h-[80vh] flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
            <h2 id="core-diff-title" className="font-mono text-sm font-semibold text-foreground">
              {diffModal.payload?.path || "Preview Diff"}
            </h2>
            {diffModal.payload && (
              <div className="flex items-center gap-1.5">
                <Badge tone={diffModal.payload.status === "NEW" ? "good" : "warn"} className="text-[10px]">
                  {diffModal.payload.status}
                </Badge>
                <Badge tone="good" className="font-mono text-[10px]">+{diffModal.payload.additions}</Badge>
                <Badge tone="bad" className="font-mono text-[10px]">-{diffModal.payload.deletions}</Badge>
              </div>
            )}
          </div>
          {diffModal.loading ? (
            <div className="p-8 text-center text-xs text-muted">
              <Loader2 className="mr-2 inline size-4 animate-spin" /> Menghitung unified diff...
            </div>
          ) : diffModal.error ? (
            <div className="rounded border border-destructive-border bg-destructive-soft/40 p-3 text-xs text-destructive">
              {diffModal.error}
            </div>
          ) : !diffModal.payload?.diff ? (
            <div className="p-6 text-center text-xs text-muted">Isi file identik dengan upstream.</div>
          ) : (
            <pre className="overflow-auto rounded-md border border-border bg-bg p-3 font-mono text-[11px] leading-[1.5]">
              {diffModal.payload.diff.split("\n").map((line, i) => {
                const cls = line.startsWith("+") && !line.startsWith("+++")
                  ? "bg-success-soft/50 text-success"
                  : line.startsWith("-") && !line.startsWith("---")
                    ? "bg-destructive-soft/50 text-destructive"
                    : line.startsWith("@@")
                      ? "text-info font-semibold"
                      : "text-muted";
                return (
                  <div key={i} className={cls}>
                    {line || " "}
                  </div>
                );
              })}
            </pre>
          )}
        </div>
      </Modal>
    </div>
  );
}
