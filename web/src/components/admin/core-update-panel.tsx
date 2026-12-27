"use client";

import { formatDateDisplay, formatDateTimeDisplay } from "@/lib/datetime-format";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileDiff,
  History,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldOff,
  Sparkles,
  Trash2,
  X,
} from "@/components/icons";
import { confirmAction, notifyMsg } from "@/lib/swal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";

type CoreFileStatus = "NEW" | "MODIFIED" | "PROTECTED" | "LOCAL_ONLY";

type CoreUpdateRule = {
  pattern: string;
  ruleType: "blacklist" | "whitelist";
  note: string | null;
  updatedBy: string | null;
  updatedAt: number;
};

type CoreFileRow = {
  path: string;
  status: CoreFileStatus;
  category: string;
  localSha: string | null;
  upstreamSha: string | null;
  protected: boolean;
  protectionSource?: "default_blacklist" | "rule_blacklist" | "rule_whitelist" | "none";
  matchedRule?: string | null;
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
  rules: CoreUpdateRule[];
  maxPatchFiles: number;
  history: HistoryItem[];
  canApply: boolean;
  canDelete: boolean;
  u3Enabled: boolean;
};

type InsightUsage = {
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  costUsd: number | null;
  costIdr: number | null;
  priced: boolean;
  costSource: "provider" | "estimated" | "unpriced";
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
  const [insightResult, setInsightResult] = useState<{ mode: string; insight: string; provider?: string; model?: string; usage?: InsightUsage | null } | null>(null);
  const [insightMode, setInsightMode] = useState<"full_release" | "selected">("full_release");
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiCatalogLoading, setAiCatalogLoading] = useState(false);
  const [aiProviders, setAiProviders] = useState<Array<{ id: string; name: string }>>([]);
  const [aiModels, setAiModels] = useState<Array<{ provider: string; model: string; label?: string }>>([]);
  const [selectedAiProvider, setSelectedAiProvider] = useState("");
  const [selectedAiModel, setSelectedAiModel] = useState("");
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [rulePattern, setRulePattern] = useState("");
  const [ruleType, setRuleType] = useState<"blacklist" | "whitelist">("blacklist");
  const [ruleNote, setRuleNote] = useState("");
  const [ruleBusy, setRuleBusy] = useState<string | null>(null);
  const [tab, setTab] = useState<"compare" | "rules" | "migrate" | "history">("compare");
  const [filterMode, setFilterMode] = useState<"selectable" | "all" | "NEW" | "MODIFIED" | "PROTECTED" | "LOCAL_ONLY">("selectable");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectedRules, setSelectedRules] = useState<Set<string>>(new Set());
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

  const maxFiles = data?.maxPatchFiles || 100;
  const maxBulkRules = 200;
  const aiModelsForProvider = useMemo(
    () =>
      selectedAiProvider
        ? aiModels.filter((m) => m.provider.toLowerCase() === selectedAiProvider.toLowerCase())
        : aiModels,
    [aiModels, selectedAiProvider],
  );
  const selectedArr = useMemo(() => Array.from(selected), [selected]);
  const selectedRulesArr = useMemo(() => Array.from(selectedRules), [selectedRules]);
  const fileMap = useMemo(() => {
    const m = new Map<string, CoreFileRow>();
    for (const f of data?.files || []) m.set(f.path, f);
    return m;
  }, [data?.files]);
  const selectedPatchable = useMemo(
    () =>
      selectedArr.filter((p) => {
        const f = fileMap.get(p);
        return f && !f.protected && f.status !== "LOCAL_ONLY";
      }),
    [selectedArr, fileMap],
  );

  function canCheckFile(file: CoreFileRow): boolean {
    if (data?.canApply) return true;
    return !file.protected && file.status !== "LOCAL_ONLY";
  }

  function toggleSelect(file: CoreFileRow) {
    if (!canCheckFile(file)) return;
    const cap = data?.canApply ? maxBulkRules : maxFiles;
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(file.path)) {
        next.delete(file.path);
      } else {
        if (next.size >= cap) {
          notifyMsg({
            text: data?.canApply
              ? `Maksimal ${maxBulkRules} file dipilih dalam satu aksi bulk.`
              : `Maksimal ${maxFiles} file per export patch sinkron.`,
            tone: "error",
          });
          return prev;
        }
        next.add(file.path);
      }
      return next;
    });
  }

  const visibleCheckable = useMemo(
    () => filtered.filter((f) => canCheckFile(f)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filtered, data?.canApply],
  );
  const checkAllCap = filterMode === "selectable" ? maxFiles : maxBulkRules;
  const allVisibleSelected = useMemo(
    () =>
      visibleCheckable.length > 0 &&
      visibleCheckable.slice(0, checkAllCap).every((f) => selected.has(f.path)),
    [visibleCheckable, checkAllCap, selected],
  );

  function handleToggleCheckAll() {
    if (visibleCheckable.length === 0) return;
    if (allVisibleSelected) {
      const visibleSet = new Set(visibleCheckable.map((f) => f.path));
      setSelected((prev) => new Set(Array.from(prev).filter((p) => !visibleSet.has(p))));
      return;
    }
    const next = new Set(selected);
    let capped = false;
    for (const f of visibleCheckable) {
      if (next.has(f.path)) continue;
      if (next.size >= checkAllCap) {
        capped = true;
        break;
      }
      next.add(f.path);
    }
    setSelected(next);
    if (capped) {
      notifyMsg({
        text: `Maksimal ${checkAllCap} file dipilih sekaligus. ${next.size} file pertama dipilih.`,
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
    if (!data?.canApply || selectedPatchable.length === 0 || selectedPatchable.length > maxFiles || exporting) return;
    setExporting(true);
    try {
      const res = await fetch("/api/admin/core-update/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paths: selectedPatchable }),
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

  async function handleUpsertRule(pattern: string, type: "blacklist" | "whitelist", note?: string) {
    if (!data?.canApply || ruleBusy) return;
    const clean = pattern.trim();
    if (!clean) {
      notifyMsg({ text: "Path/pattern rule wajib diisi.", tone: "error" });
      return;
    }
    setRuleBusy(`${clean}:${type}`);
    try {
      const res = await fetch("/api/admin/core-update/rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pattern: clean, ruleType: type, note: note?.trim() || undefined }),
      });
      const json = await res.json();
      if (!res.ok) {
        notifyMsg({ text: json.error || "Gagal menyimpan rule.", tone: "error" });
        return;
      }
      setRuleModalOpen(false);
      setRulePattern("");
      setRuleNote("");
      notifyMsg({
        text: type === "whitelist" ? `"${clean}" diubah ke Whitelist.` : `"${clean}" ditambahkan ke Protected / Blacklist.`,
        tone: "ok",
      });
      await load(false);
    } catch {
      notifyMsg({ text: "Gagal terhubung ke server.", tone: "error" });
    } finally {
      setRuleBusy(null);
    }
  }

  async function handleDeleteRule(pattern: string) {
    if (!data?.canApply || ruleBusy) return;
    const ok = await confirmAction({
      title: "Hapus Rule Dinamis?",
      text: `Rule untuk "${pattern}" akan dihapus dan path kembali mengikuti aturan default.`,
      confirmText: "Ya, Hapus Rule",
      danger: true,
    });
    if (!ok) return;
    setRuleBusy(`del:${pattern}`);
    try {
      const res = await fetch(`/api/admin/core-update/rules?pattern=${encodeURIComponent(pattern)}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) {
        notifyMsg({ text: json.error || "Gagal menghapus rule.", tone: "error" });
        return;
      }
      notifyMsg({ text: `Rule "${pattern}" berhasil dihapus.`, tone: "ok" });
      await load(false);
    } catch {
      notifyMsg({ text: "Gagal terhubung ke server.", tone: "error" });
    } finally {
      setRuleBusy(null);
    }
  }

  async function handleBulkUpsertRules(patterns: string[], type: "blacklist" | "whitelist", clearSource: "files" | "rules") {
    if (!data?.canApply || ruleBusy || patterns.length === 0) return;
    const label = type === "whitelist" ? "Whitelist" : "Protected / Blacklist";
    const ok = await confirmAction({
      title: `Ubah ${patterns.length} File ke ${label}?`,
      text:
        type === "whitelist"
          ? `${patterns.length} file/pattern terpilih akan di-override ke Whitelist sehingga boleh masuk patch.`
          : `${patterns.length} file/pattern terpilih akan dikunci sebagai Protected / Blacklist.`,
      confirmText: `Ya, ${type === "whitelist" ? "Ubah ke Whitelist" : "Jadikan Protected"}`,
      danger: false,
    });
    if (!ok) return;
    setRuleBusy(`bulk:${type}`);
    try {
      const res = await fetch("/api/admin/core-update/rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patterns, ruleType: type }),
      });
      const json = await res.json();
      if (!res.ok) {
        notifyMsg({ text: json.error || "Gagal menyimpan rule bulk.", tone: "error" });
        return;
      }
      if (clearSource === "files") setSelected(new Set());
      else setSelectedRules(new Set());
      notifyMsg({
        text: `${json.updatedCount ?? patterns.length} path berhasil diubah ke ${label}.`,
        tone: "ok",
      });
      await load(false);
    } catch {
      notifyMsg({ text: "Gagal terhubung ke server.", tone: "error" });
    } finally {
      setRuleBusy(null);
    }
  }

  async function handleBulkDeleteRules() {
    if (!data?.canApply || ruleBusy || selectedRulesArr.length === 0) return;
    const ok = await confirmAction({
      title: `Hapus ${selectedRulesArr.length} Rule Dinamis?`,
      text: `${selectedRulesArr.length} rule terpilih akan dihapus dan path kembali mengikuti aturan default.`,
      confirmText: "Ya, Hapus Semua",
      danger: true,
    });
    if (!ok) return;
    setRuleBusy("bulk:delete");
    try {
      const res = await fetch("/api/admin/core-update/rules", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patterns: selectedRulesArr }),
      });
      const json = await res.json();
      if (!res.ok) {
        notifyMsg({ text: json.error || "Gagal menghapus rule bulk.", tone: "error" });
        return;
      }
      setSelectedRules(new Set());
      notifyMsg({ text: `${json.deletedCount ?? selectedRulesArr.length} rule berhasil dihapus.`, tone: "ok" });
      await load(false);
    } catch {
      notifyMsg({ text: "Gagal terhubung ke server.", tone: "error" });
    } finally {
      setRuleBusy(null);
    }
  }

  function toggleSelectRule(pattern: string) {
    setSelectedRules((prev) => {
      const next = new Set(prev);
      if (next.has(pattern)) next.delete(pattern);
      else next.add(pattern);
      return next;
    });
  }

  async function openInsightModal() {
    if (insightBusy) return;
    setInsightMode(selectedArr.length > 0 ? "selected" : "full_release");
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
    if (insightBusy) return;
    if (insightMode === "selected" && selectedArr.length === 0) {
      notifyMsg({ text: "Pilih minimal 1 file untuk mode Selected Files Only.", tone: "error" });
      return;
    }
    setInsightBusy(true);
    try {
      const res = await fetch("/api/admin/core-update/insight", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: insightMode,
          paths: selectedArr.slice(0, 10),
          ...(selectedAiProvider ? { aiProvider: selectedAiProvider } : {}),
          ...(selectedAiModel ? { aiModel: selectedAiModel } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        notifyMsg({ text: json.error || "Gagal membuat AI insight perubahan.", tone: "error" });
        return;
      }
      setAiModalOpen(false);
      setInsightResult({
        mode: String(json.mode || insightMode),
        insight: String(json.insight || ""),
        provider: json.provider ? String(json.provider) : undefined,
        model: json.model ? String(json.model) : undefined,
        usage: json.usage && typeof json.usage === "object" ? (json.usage as InsightUsage) : null,
      });
      notifyMsg({
        text: insightMode === "full_release" ? "Full Release AI Insight berhasil dibuat." : "AI Insight file terpilih berhasil dibuat.",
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
        title: "Step 2: Verifikasi kontrak core & unit test manual (dengan ALLOW_CORE_CHANGES=1 sementara)",
        cmd: `cd /opt/career-ops/web\nALLOW_CORE_CHANGES=1 npm run test:guard`,
      },
      {
        title: "Step 3: Aktifkan flag build, hentikan sementara cloudflared, dan build memory-limited",
        cmd: `touch /tmp/co-sync.building\npkill -x cloudflared || true\ncd /opt/career-ops/web\nRAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack`,
      },
      {
        title: "Step 4: Restart via co-run.sh, nyalakan cloudflared dari /tmp/co-cf.cmd, dan hapus flag build",
        cmd: `pkill -f "ui-server.mjs" || true\npkill -f "next-server" || true\nif ! pgrep -f "/opt/career-ops/scripts/deploy/co-run.sh" >/dev/null 2>&1; then\n  nohup /opt/career-ops/scripts/deploy/co-run.sh >/dev/null 2>&1 &\nfi\nCF_RUN="$(cat /tmp/co-cf.cmd)"\nnohup $CF_RUN >/tmp/cloudflared.log 2>&1 &\nrm -f /tmp/co-sync.building`,
      },
      {
        title: "Step 5: Commit dan push branch untuk review PR",
        cmd: `cd /opt/career-ops\ngit add -A\ngit commit -m "chore(core): selective upstream update (${data?.localVersion || "?"} -> ${data?.upstreamVersion || "?"})"\ngit push -u origin ${branchName}`,
      },
      {
        title: "Step 6: Pasca-Merge (VPS 1 & VPS 2)",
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
            Bandingkan file inti lokal terhadap repositori upstream (perbandingan blob SHA/konten), preview diff, lalu export patch selektif secara sinkron. File custom terkunci otomatis.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" disabled={loading || exporting} onClick={() => load(true)}>
            <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} /> Cek Ulang
          </Button>
          {data?.canApply && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setRulePattern("");
                setRuleType("blacklist");
                setRuleNote("");
                setRuleModalOpen(true);
              }}
            >
              <Plus className="size-4" /> Tambah Rule
            </Button>
          )}
          {data?.canApply && (
            <Button
              type="button"
              size="sm"
              disabled={selectedPatchable.length === 0 || selectedPatchable.length > maxFiles || exporting || loading}
              onClick={handleExportPatch}
            >
              {exporting ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
              Export .patch ({selectedPatchable.length}/{maxFiles})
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
                <span className="text-faint">{formatDateDisplay(data.release.publishedAt)}</span>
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
          onClick={() => setTab("rules")}
          className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-3 py-1.5 text-xs font-medium ${
            tab === "rules" ? "bg-foreground text-background" : "border border-border bg-surface text-muted hover:text-foreground"
          }`}
        >
          <Shield className="size-3.5" /> Rules ({data?.rules?.length ?? 0})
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
            {(filterMode === "selectable" || data?.canApply) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={visibleCheckable.length === 0}
                onClick={handleToggleCheckAll}
              >
                {allVisibleSelected ? "Uncheck All" : `Check All (${Math.min(visibleCheckable.length, checkAllCap)})`}
              </Button>
            )}
                        <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={insightBusy}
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

          {data?.canApply && selectedArr.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface px-3 py-2 text-xs">
              <div className="text-muted">
                <strong className="text-foreground">{selectedArr.length}</strong> file dipilih
                {selectedPatchable.length !== selectedArr.length && (
                  <span className="ml-1 text-faint">({selectedPatchable.length} core siap patch)</span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={Boolean(ruleBusy)}
                  onClick={() => handleBulkUpsertRules(selectedArr, "blacklist", "files")}
                >
                  {ruleBusy === "bulk:blacklist" ? <Loader2 className="size-3.5 animate-spin" /> : <Shield className="size-3.5" />}
                  Jadikan Protected ({selectedArr.length})
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={Boolean(ruleBusy)}
                  onClick={() => handleBulkUpsertRules(selectedArr, "whitelist", "files")}
                >
                  {ruleBusy === "bulk:whitelist" ? <Loader2 className="size-3.5 animate-spin" /> : <ShieldOff className="size-3.5" />}
                  Ubah ke Whitelist ({selectedArr.length})
                </Button>
              </div>
            </div>
          )}

          {insightResult && (
            <div className="rounded-md border border-border bg-surface p-3.5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <Sparkles className="size-3.5" />
                  <span>
                    Insight Perubahan ({insightResult.mode === "full_release" ? "Full Release AI" : "Selected Files AI"})
                  </span>
                  {(insightResult.provider || insightResult.model) && (
                    <Badge variant="outline" className="font-mono text-[10px]">
                      {insightResult.provider || "default"}/{insightResult.model || "default"}
                    </Badge>
                  )}
                </div>
                <button type="button" onClick={() => setInsightResult(null)} className="text-faint hover:text-foreground">
                  <X className="size-4" />
                </button>
              </div>
              <pre className="whitespace-pre-wrap rounded border border-border bg-bg p-3 font-sans text-xs leading-relaxed text-muted">
                {insightResult.insight}
              </pre>
              {insightResult.usage && (
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded border border-border bg-bg px-3 py-2 text-[11px] text-muted">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono">
                    <span>Input: <strong className="text-foreground">{insightResult.usage.inputTokens.toLocaleString("id-ID")}</strong> tok</span>
                    <span>Output: <strong className="text-foreground">{insightResult.usage.outputTokens.toLocaleString("id-ID")}</strong> tok</span>
                    <span>Total: <strong className="text-foreground">{insightResult.usage.totalTokens.toLocaleString("id-ID")}</strong> tok</span>
                    {insightResult.usage.costUsd !== null && (
                      <span>
                        Biaya:{" "}
                        <strong className="text-foreground">
                          ${insightResult.usage.costUsd.toFixed(insightResult.usage.costUsd < 0.01 ? 6 : 4)}
                        </strong>
                        {insightResult.usage.costIdr !== null && (
                          <> (Rp {Math.round(insightResult.usage.costIdr).toLocaleString("id-ID")})</>
                        )}
                        {insightResult.usage.costSource === "estimated" ? " ~est" : ""}
                      </span>
                    )}
                  </div>
                  <span className="text-faint">Tercatat ke AI &amp; Usage</span>
                </div>
              )}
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
                const isCheckable = canCheckFile(f);
                const checked = selected.has(f.path);
                return (
                  <div
                    key={f.path}
                    className={`flex flex-col gap-2 rounded-md border border-border bg-surface px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between ${
                      f.protected ? "opacity-80" : ""
                    }`}
                  >
                    <label className={`flex min-w-0 flex-1 items-start gap-2.5 ${isCheckable ? "cursor-pointer" : "cursor-not-allowed"}`}>
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        disabled={!isCheckable}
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
                              <Shield className="size-3" /> Protected{f.protectionSource === "rule_blacklist" ? " (Rule)" : ""}
                            </Badge>
                          )}
                          {!f.protected && f.protectionSource === "rule_whitelist" && (
                            <Badge tone="good" className="text-[10px]">
                              Whitelist (Rule)
                            </Badge>
                          )}
                          <Badge variant="outline" className="text-[10px]">{f.category}</Badge>
                        </div>
                        <div className="mt-0.5 font-mono text-[10px] text-faint">
                          Lokal: {f.localSha ? f.localSha.slice(0, 7) : "-"} | Upstream: {f.upstreamSha ? f.upstreamSha.slice(0, 7) : "-"}
                        </div>
                      </div>
                    </label>
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5 self-start sm:self-center">
                      {isSelectable && (
                        <Button type="button" size="sm" variant="outline" onClick={() => openDiff(f.path)}>
                          <FileDiff className="size-3.5" /> Preview Diff
                        </Button>
                      )}
                      {data?.canApply && (
                        f.protected ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={Boolean(ruleBusy)}
                            onClick={() => handleUpsertRule(f.path, "whitelist")}
                          >
                            {ruleBusy === `${f.path}:whitelist` ? <Loader2 className="size-3.5 animate-spin" /> : <ShieldOff className="size-3.5" />}
                            Ubah ke Whitelist
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={Boolean(ruleBusy)}
                            onClick={() => handleUpsertRule(f.path, "blacklist")}
                          >
                            {ruleBusy === `${f.path}:blacklist` ? <Loader2 className="size-3.5 animate-spin" /> : <Shield className="size-3.5" />}
                            Jadikan Protected
                          </Button>
                        )
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {tab === "rules" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface p-3 text-xs text-muted">
            <span>
              Rule dinamis untuk menimpa blacklist bawaan. Prefix folder diakhiri <code className="font-mono">/</code>.
            </span>
            {data?.canApply && (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setRulePattern("");
                  setRuleType("blacklist");
                  setRuleNote("");
                  setRuleModalOpen(true);
                }}
              >
                <Plus className="size-3.5" /> Tambah Rule
              </Button>
            )}
          </div>
          {!data?.rules || data.rules.length === 0 ? (
            <div className="rounded-md border border-border bg-surface p-8 text-center text-xs text-muted">
              Belum ada rule dinamis. Saat ini semua path mengikuti blacklist default.
            </div>
          ) : (
            <div className="space-y-2">
              {data?.canApply && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface px-3 py-2 text-xs">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-muted">
                    <input
                      type="checkbox"
                      checked={data.rules.length > 0 && data.rules.every((r) => selectedRules.has(r.pattern))}
                      onChange={() => {
                        if (data.rules.every((r) => selectedRules.has(r.pattern))) {
                          setSelectedRules(new Set());
                        } else {
                          setSelectedRules(new Set(data.rules.map((r) => r.pattern)));
                        }
                      }}
                    />
                    <span>Pilih semua ({data.rules.length})</span>
                  </label>
                  {selectedRulesArr.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={Boolean(ruleBusy)}
                        onClick={() => handleBulkUpsertRules(selectedRulesArr, "blacklist", "rules")}
                      >
                        Jadikan Protected ({selectedRulesArr.length})
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={Boolean(ruleBusy)}
                        onClick={() => handleBulkUpsertRules(selectedRulesArr, "whitelist", "rules")}
                      >
                        Ubah ke Whitelist ({selectedRulesArr.length})
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={Boolean(ruleBusy)}
                        onClick={handleBulkDeleteRules}
                      >
                        <Trash2 className="size-3.5 text-destructive" /> Hapus ({selectedRulesArr.length})
                      </Button>
                    </div>
                  )}
                </div>
              )}
              {data.rules.map((r) => (
                <div key={r.pattern} className="flex flex-col gap-2 rounded-md border border-border bg-surface p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 flex-1 items-start gap-2.5">
                    {data?.canApply && (
                      <input
                        type="checkbox"
                        className="mt-0.5 cursor-pointer"
                        checked={selectedRules.has(r.pattern)}
                        onChange={() => toggleSelectRule(r.pattern)}
                      />
                    )}
                    <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="break-all font-mono text-xs font-semibold text-foreground">{r.pattern}</span>
                      {r.ruleType === "blacklist" ? (
                        <Badge tone="info" className="text-[10px]"><Shield className="size-3" /> Protected / Blacklist</Badge>
                      ) : (
                        <Badge tone="good" className="text-[10px]"><ShieldOff className="size-3" /> Whitelist</Badge>
                      )}
                    </div>
                    {r.note && <div className="mt-1 text-xs text-muted">{r.note}</div>}
                    <div className="mt-0.5 text-[11px] text-faint">
                      Diperbarui oleh {r.updatedBy || "admin"} · {formatDateTimeDisplay(r.updatedAt, { showTzLabel: true })}
                    </div>
                    </div>
                  </div>
                  {data?.canApply && (
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5 self-start sm:self-center">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={Boolean(ruleBusy)}
                        onClick={() => handleUpsertRule(r.pattern, r.ruleType === "blacklist" ? "whitelist" : "blacklist", r.note || undefined)}
                      >
                        {r.ruleType === "blacklist" ? "Ubah ke Whitelist" : "Jadikan Protected"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={Boolean(ruleBusy)}
                        onClick={() => handleDeleteRule(r.pattern)}
                      >
                        <Trash2 className="size-3.5 text-destructive" /> Hapus
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "migrate" && (
        <div className="space-y-3">
          <div className="rounded-md border border-border bg-surface p-3 text-xs text-muted">
            Patch terbaru: <code className="font-mono font-semibold text-foreground">{lastPatchName}</code> | Branch rekomendasi: <code className="font-mono font-semibold text-foreground">{branchName}</code>
          </div>
          {migrationSteps.map((st) => (
            <div key={st.title} className="overflow-hidden rounded-md border border-border bg-surface">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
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
                    {h.stats.fileCount} file | Oleh {h.createdBy || "admin"} | {formatDateTimeDisplay(h.createdAt, { showTzLabel: true })}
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
              Generate AI Insight
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Pilih mode analisis dan model AI untuk merangkum perubahan upstream secara akurat.
            </p>
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-muted">Mode Analisis</label>
            <div className="grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                disabled={insightBusy}
                onClick={() => setInsightMode("full_release")}
                className={`cursor-pointer rounded-md border p-2.5 text-left text-xs ${
                  insightMode === "full_release"
                    ? "border-foreground bg-foreground text-background"
                    : "border-border bg-bg text-foreground hover:bg-surface"
                }`}
              >
                <div className="font-semibold">Full Release Insight</div>
                <div className={`mt-0.5 text-[11px] ${insightMode === "full_release" ? "opacity-80" : "text-muted"}`}>
                  CHANGELOG, releases, dan ringkasan file berubah
                </div>
              </button>
              <button
                type="button"
                disabled={insightBusy || selectedArr.length === 0}
                onClick={() => setInsightMode("selected")}
                className={`rounded-md border p-2.5 text-left text-xs disabled:cursor-not-allowed disabled:opacity-50 ${
                  insightMode === "selected"
                    ? "border-foreground bg-foreground text-background"
                    : "cursor-pointer border-border bg-bg text-foreground hover:bg-surface"
                }`}
              >
                <div className="font-semibold">Selected Files Only</div>
                <div className={`mt-0.5 text-[11px] ${insightMode === "selected" ? "opacity-80" : "text-muted"}`}>
                  {selectedArr.length > 0 ? `${Math.min(selectedArr.length, 10)} file terpilih` : "Centang file dulu"}
                </div>
              </button>
            </div>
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
        isOpen={ruleModalOpen}
        onClose={() => !ruleBusy && setRuleModalOpen(false)}
        labelledBy="core-rule-modal-title"
        panelClassName="max-w-md"
      >
        <div className="space-y-4">
          <div>
            <h2 id="core-rule-modal-title" className="text-base font-semibold text-foreground">
              Tambah Rule Protected / Whitelist
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Masukkan path file relatif (contoh: <code className="font-mono">scripts/scan.mjs</code>) atau prefix folder berakhiran <code className="font-mono">/</code>.
            </p>
          </div>
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Path / Pattern</label>
              <Input
                value={rulePattern}
                onChange={(e) => setRulePattern(e.target.value)}
                placeholder="contoh: scripts/custom-script.mjs atau templates/"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Tipe Rule</label>
              <select
                value={ruleType}
                onChange={(e) => setRuleType(e.target.value as "blacklist" | "whitelist")}
                className="h-9 w-full rounded-md border border-border bg-bg px-3 text-xs text-foreground"
              >
                <option value="blacklist">Protected / Blacklist (kunci dari patch)</option>
                <option value="whitelist">Whitelist (izinkan override & patch)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Catatan (opsional)</label>
              <Input
                value={ruleNote}
                onChange={(e) => setRuleNote(e.target.value)}
                placeholder="Alasan proteksi atau whitelist..."
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" size="sm" disabled={Boolean(ruleBusy)} onClick={() => setRuleModalOpen(false)}>
              Batal
            </Button>
            <Button type="button" size="sm" disabled={Boolean(ruleBusy) || !rulePattern.trim()} onClick={() => handleUpsertRule(rulePattern, ruleType, ruleNote)}>
              {ruleBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
              Simpan Rule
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
