"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  FlaskConical,
  Layers,
  Loader2,
  Play,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { confirmAction, notifyMsg } from "@/lib/swal";

type PlaygroundSlot = "tailored_cv" | "cover_letter";

type DuplicateTermMatch = {
  term: string;
  count: number;
};

type RunSnapshot = {
  ts: string;
  model: string;
  provider: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  costUsd: number;
  latencyMs: number;
  outputText: string;
  compareOutputText?: string;
  compareModel?: string;
  compareTokens?: number;
  compareLatencyMs?: number;
  duplicateTerms: DuplicateTermMatch[];
  estimatedInputTokens: number;
};

type PlaygroundProject = {
  id: string;
  owner: string;
  title: string;
  slot: PlaygroundSlot;
  basePromptId: string;
  presetId: string;
  systemPrompt: string;
  userTemplate: string;
  modelOverride: string;
  compareModel: string;
  temperature: number;
  maxTokens: number;
  attachedPipelineId: string;
  manualJd: string;
  customCv: string;
  lastRunSnapshot: RunSnapshot | null;
  updatedAt: string;
};

type PlaygroundPolicy = {
  allowedSlots: PlaygroundSlot[];
  allowedModels: string[];
  maxTokensCap: number;
  maxTemp: number;
  dailyRunQuota: number;
  allowSystemPromptEdit: boolean;
  requireGuardrails: boolean;
};

type PipelineJob = {
  id: string;
  n: string;
  company: string;
  role: string;
  score: string;
  status: string;
  jd: string;
  customizationPlan: string;
  matchWithCv: string;
  cvSnippet: string;
};

type SimpleTemplate = {
  id: string;
  slot: string;
  name: string;
  systemPrompt: string;
  userPromptTemplate: string;
  defaultPresetId?: string;
};

type SimplePreset = {
  id: string;
  name: string;
  isDefault?: boolean;
};

const VARIABLE_CHIPS = [
  "{{cv_content}}",
  "{{job_description}}",
  "{{customization_plan}}",
  "{{match_with_cv}}",
  "{{company}}",
  "{{role}}",
];

function estimateLocalTokens(text: string): number {
  const clean = text.trim();
  return clean ? Math.max(1, Math.ceil(clean.length / 4)) : 0;
}

export function PromptPlayground({
  mode = "user",
  onPromoted,
}: {
  mode?: "user" | "admin";
  onPromoted?: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [promoting, setPromoting] = useState(false);

  const [projects, setProjects] = useState<PlaygroundProject[]>([]);
  const [policy, setPolicy] = useState<PlaygroundPolicy | null>(null);
  const [dailyRuns, setDailyRuns] = useState(0);
  const [pipelineJobs, setPipelineJobs] = useState<PipelineJob[]>([]);
  const [templates, setTemplates] = useState<SimpleTemplate[]>([]);
  const [presets, setPresets] = useState<SimplePreset[]>([]);
  const [models, setModels] = useState<string[]>([]);
  const [caps, setCaps] = useState({
    create: true,
    update: true,
    delete: true,
    execute: true,
    promote: true,
    adminRead: false,
    adminUpdate: false,
  });

  const [activeId, setActiveId] = useState<string>("");
  const [title, setTitle] = useState("Eksperimen Tailored CV");
  const [slot, setSlot] = useState<PlaygroundSlot>("tailored_cv");
  const [basePromptId, setBasePromptId] = useState("");
  const [presetId, setPresetId] = useState("");
  const [systemPrompt, setSystemPrompt] = useState("");
  const [userTemplate, setUserTemplate] = useState(
    "Analisa JD dan CV berikut. Berikan rekomendasi spesifik yang BELUM ada di CV agar tidak duplikat.\n\nJD:\n{{job_description}}\n\nRencana Kustomisasi:\n{{customization_plan}}\n\nCV Aktif:\n{{cv_content}}",
  );
  const [modelOverride, setModelOverride] = useState("");
  const [compareMode, setCompareMode] = useState(false);
  const [compareModel, setCompareModel] = useState("");
  const [temperature, setTemperature] = useState(0.2);
  const [maxTokens, setMaxTokens] = useState(2048);
  const [attachedPipelineId, setAttachedPipelineId] = useState("");
  const [manualJd, setManualJd] = useState("");
  const [customCv, setCustomCv] = useState("");
  const [snapshot, setSnapshot] = useState<RunSnapshot | null>(null);
  const [copied, setCopied] = useState(false);

  const hydrateProject = useCallback((p: PlaygroundProject) => {
    setActiveId(p.id);
    setTitle(p.title);
    setSlot(p.slot);
    setBasePromptId(p.basePromptId || "");
    setPresetId(p.presetId || "");
    setSystemPrompt(p.systemPrompt || "");
    setUserTemplate(p.userTemplate || "");
    setModelOverride(p.modelOverride || "");
    setCompareModel(p.compareModel || "");
    setCompareMode(Boolean(p.compareModel));
    setTemperature(p.temperature ?? 0.2);
    setMaxTokens(p.maxTokens ?? 2048);
    setAttachedPipelineId(p.attachedPipelineId || "");
    setManualJd(p.manualJd || "");
    setCustomCv(p.customCv || "");
    setSnapshot(p.lastRunSnapshot || null);
  }, []);

  const loadPlayground = useCallback(async () => {
    setLoading(true);
    try {
      const qs = mode === "admin" ? "?scope=admin" : "";
      const res = await fetch(`/api/prompts/playground${qs}`, { cache: "no-store" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        notifyMsg({ text: d.error || "Gagal memuat Prompt Playground.", tone: "error" });
        return;
      }
      const list = Array.isArray(d.projects) ? (d.projects as PlaygroundProject[]) : [];
      setProjects(list);
      setPolicy(d.policy || null);
      setDailyRuns(Number(d.dailyRuns || 0));
      setPipelineJobs(Array.isArray(d.pipelineJobs) ? d.pipelineJobs : []);
      setTemplates(Array.isArray(d.templates) ? d.templates : []);
      setPresets(Array.isArray(d.presets) ? d.presets : []);
      setModels(Array.isArray(d.models) ? d.models : []);
      if (d.capabilities) setCaps(d.capabilities);
      if (list.length > 0 && !activeId) {
        hydrateProject(list[0]);
      }
    } finally {
      setLoading(false);
    }
  }, [activeId, hydrateProject, mode]);

  useEffect(() => {
    loadPlayground();
  }, [loadPlayground]);

  const attachedJob = useMemo(
    () => pipelineJobs.find((j) => j.id === attachedPipelineId || j.n === attachedPipelineId) || null,
    [pipelineJobs, attachedPipelineId],
  );

  const preflightTokens = useMemo(() => {
    const jdLen = manualJd || attachedJob?.jd || "";
    const cvLen = customCv || attachedJob?.cvSnippet || "";
    return estimateLocalTokens([systemPrompt, userTemplate, jdLen, cvLen, attachedJob?.customizationPlan || ""].join("\n"));
  }, [attachedJob, customCv, manualJd, systemPrompt, userTemplate]);

  const isAdmin = mode === "admin" || caps.adminUpdate;
  const maxTempAllowed = isAdmin ? 2 : policy?.maxTemp ?? 1;
  const maxTokensAllowed = isAdmin ? 16384 : policy?.maxTokensCap ?? 4096;
  const systemLocked = !isAdmin && policy?.allowSystemPromptEdit === false;
  const allowedSlots: PlaygroundSlot[] = isAdmin
    ? ["tailored_cv", "cover_letter"]
    : policy?.allowedSlots?.length
      ? policy.allowedSlots
      : ["tailored_cv", "cover_letter"];

  function applyBaseTemplate(tplId: string) {
    setBasePromptId(tplId);
    const tpl = templates.find((t) => t.id === tplId);
    if (!tpl) return;
    if (!systemLocked) setSystemPrompt(tpl.systemPrompt || "");
    if (tpl.userPromptTemplate) setUserTemplate(tpl.userPromptTemplate);
    if (tpl.defaultPresetId) setPresetId(tpl.defaultPresetId);
  }

  function applyPipelineJob(jobId: string) {
    setAttachedPipelineId(jobId);
    if (!jobId) return;
    const job = pipelineJobs.find((j) => j.id === jobId);
    if (!job) return;
    if (job.jd && job.jd.trim()) {
      setManualJd(job.jd.trim());
    } else {
      setManualJd("");
      notifyMsg({
        text: `Report #${job.n} (${job.company}) belum memiliki teks Job Description yang valid di arsip. Tempel JD manual jika diperlukan.`,
        tone: "error",
      });
    }
    if (!customCv.trim() && job.cvSnippet) setCustomCv(job.cvSnippet);
  }

  async function handleCreateProject() {
    setSaving(true);
    try {
      const defSlot: PlaygroundSlot = allowedSlots.includes(slot) ? slot : allowedSlots[0];
      const res = await fetch("/api/prompts/playground", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: `Proyek ${defSlot === "tailored_cv" ? "Tailored CV" : "Cover Letter"} ${projects.length + 1}`,
          slot: defSlot,
          systemPrompt,
          userTemplate,
          presetId,
          modelOverride,
          temperature: Math.min(temperature, maxTempAllowed),
          maxTokens: Math.min(maxTokens, maxTokensAllowed),
          attachedPipelineId,
          manualJd,
          customCv,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        notifyMsg({ text: d.error || "Gagal membuat proyek baru.", tone: "error" });
        return;
      }
      const created = d.project as PlaygroundProject;
      setProjects((prev) => [created, ...prev]);
      hydrateProject(created);
      notifyMsg({ text: "Proyek playground baru dibuat.", tone: "ok" });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveProject() {
    if (!activeId) {
      await handleCreateProject();
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/prompts/playground/${encodeURIComponent(activeId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          slot,
          basePromptId,
          presetId,
          systemPrompt,
          userTemplate,
          modelOverride,
          compareModel: compareMode ? compareModel : "",
          temperature,
          maxTokens,
          attachedPipelineId,
          manualJd,
          customCv,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        notifyMsg({ text: d.error || "Gagal menyimpan proyek.", tone: "error" });
        return;
      }
      const updated = d.project as PlaygroundProject;
      setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      notifyMsg({ text: "Proyek tersimpan ke database.", tone: "ok" });
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteProject(id: string) {
    const ok = await confirmAction({
      title: "Hapus proyek playground?",
      text: "Pengaturan prompt dan snapshot uji coba proyek ini akan dihapus permanen.",
      confirmText: "Hapus",
    });
    if (!ok) return;
    const res = await fetch(`/api/prompts/playground/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      notifyMsg({ text: d.error || "Gagal menghapus proyek.", tone: "error" });
      return;
    }
    const next = projects.filter((p) => p.id !== id);
    setProjects(next);
    if (activeId === id) {
      if (next.length > 0) hydrateProject(next[0]);
      else {
        setActiveId("");
        setSnapshot(null);
      }
    }
    notifyMsg({ text: "Proyek dihapus.", tone: "ok" });
  }

  async function handleRun() {
    setRunning(true);
    try {
      const res = await fetch("/api/prompts/playground/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: activeId || undefined,
          slot,
          systemPrompt,
          userTemplate,
          presetId,
          modelOverride,
          compareMode,
          compareModel,
          temperature,
          maxTokens,
          attachedPipelineId,
          manualJd,
          customCv,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        notifyMsg({ text: d.error || "Eksekusi playground gagal.", tone: "error" });
        return;
      }
      if (d.snapshot) {
        setSnapshot(d.snapshot as RunSnapshot);
        setDailyRuns((n) => n + 1);
        if (activeId) {
          setProjects((prev) =>
            prev.map((p) => (p.id === activeId ? { ...p, lastRunSnapshot: d.snapshot as RunSnapshot } : p)),
          );
        }
        notifyMsg({ text: "Uji coba selesai.", tone: "ok" });
      }
    } finally {
      setRunning(false);
    }
  }

  async function handlePromote() {
    if (!activeId) {
      notifyMsg({ text: "Simpan proyek terlebih dahulu sebelum dipromosikan.", tone: "error" });
      return;
    }
    const ok = await confirmAction({
      title: "Promosikan ke Template Aktif?",
      text: `Prompt ini akan disimpan ke koleksi pribadi slot ${slot === "tailored_cv" ? "Tailored CV" : "Cover Letter"} dan langsung diaktifkan.`,
      confirmText: "Promosikan",
    });
    if (!ok) return;
    setPromoting(true);
    try {
      const res = await fetch(`/api/prompts/playground/${encodeURIComponent(activeId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "promote" }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        notifyMsg({ text: d.error || "Gagal mempromosikan template.", tone: "error" });
        return;
      }
      notifyMsg({ text: `Berhasil dipromosikan sebagai "${d.name || "Template Aktif"}".`, tone: "ok" });
      onPromoted?.();
    } finally {
      setPromoting(false);
    }
  }

  function insertChip(chip: string) {
    setUserTemplate((prev) => `${prev}${prev.endsWith("\n") || !prev ? "" : " "}${chip}`);
  }

  function copyOutput() {
    if (!snapshot?.outputText) return;
    navigator.clipboard?.writeText(snapshot.outputText).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 rounded-md border border-border bg-surface p-8 text-sm text-muted">
        <Loader2 className="size-4 animate-spin" /> Memuat Prompt Playground...
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <FlaskConical className="size-4 text-foreground" />
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="h-8 w-56 text-xs font-medium"
            placeholder="Judul proyek playground"
          />
          <SearchableSelect
            className="w-40"
            value={slot}
            onChange={(v) => setSlot(v as PlaygroundSlot)}
            searchPlaceholder="Cari slot..."
            options={[
              ...(allowedSlots.includes("tailored_cv") ? [{ value: "tailored_cv", label: "Tailored CV" }] : []),
              ...(allowedSlots.includes("cover_letter") ? [{ value: "cover_letter", label: "Cover Letter" }] : []),
            ]}
          />
          {policy?.requireGuardrails && (
            <Badge variant="outline" className="gap-1 text-[10px]">
              <ShieldCheck className="size-3" /> Guardrails Aktif
            </Badge>
          )}
          {!isAdmin && policy && policy.dailyRunQuota > 0 && (
            <Badge variant="outline" className="text-[10px]">
              Kuota {dailyRuns}/{policy.dailyRunQuota}
            </Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {caps.create && (
            <Button type="button" variant="outline" size="sm" onClick={handleCreateProject} disabled={saving}>
              <Plus className="size-3.5" /> Baru
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" onClick={handleSaveProject} disabled={saving || (!caps.update && !isAdmin)}>
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />} Simpan
          </Button>
          {(caps.promote || isAdmin) && (
            <Button type="button" variant="outline" size="sm" onClick={handlePromote} disabled={promoting || !activeId}>
              {promoting ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />} Jadikan Aktif
            </Button>
          )}
          <Button type="button" variant="primary" size="sm" onClick={handleRun} disabled={running || (!caps.execute && !isAdmin)}>
            {running ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />}
            {compareMode ? "Run A/B" : "Run"}
          </Button>
        </div>
      </div>

      {/* 3-Column Studio Grid */}
      <div className="grid gap-3 lg:grid-cols-12">
        {/* Left: Projects + Pipeline Picker */}
        <div className="flex flex-col gap-3 rounded-md border border-border bg-surface p-3 lg:col-span-3">
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">Proyek ({projects.length})</span>
            </div>
            <div className="flex max-h-44 flex-col gap-1 overflow-y-auto pr-1">
              {projects.length === 0 && (
                <div className="rounded border border-dashed border-border p-2.5 text-[11px] text-muted">
                  Belum ada proyek. Klik Baru untuk menyimpan eksperimen.
                </div>
              )}
              {projects.map((p) => (
                <div
                  key={p.id}
                  className={`group flex items-center justify-between gap-1 rounded-md border px-2 py-1.5 text-xs ${
                    activeId === p.id
                      ? "border-foreground bg-foreground/5 text-foreground"
                      : "border-border bg-background text-muted hover:text-foreground"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => hydrateProject(p)}
                    className="min-w-0 flex-1 cursor-pointer truncate text-left"
                  >
                    <div className="truncate font-medium">{p.title}</div>
                    <div className="text-[10px] text-muted">{p.slot === "tailored_cv" ? "Tailored CV" : "Cover Letter"}</div>
                  </button>
                  {(caps.delete || isAdmin) && (
                    <button
                      type="button"
                      onClick={() => handleDeleteProject(p.id)}
                      className="cursor-pointer rounded p-1 text-muted opacity-70 hover:text-foreground hover:opacity-100"
                      title="Hapus proyek"
                    >
                      <Trash2 className="size-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="border-t border-border pt-2.5">
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-muted">
              Ambil JD dari Pipeline
            </label>
            <SearchableSelect
              className="w-full"
              value={attachedPipelineId}
              onChange={applyPipelineJob}
              placeholder="-- Tempel JD Manual --"
              searchPlaceholder="Cari perusahaan / posisi..."
              options={[
                { value: "", label: "-- Tempel JD Manual --" },
                ...pipelineJobs.map((j) => ({
                  value: j.id,
                  label: `#${j.n} ${j.company} - ${j.role}`,
                  badge: j.score,
                  description: j.jd ? "JD tersedia" : "JD belum diarsipkan",
                })),
              ]}
            />
            {attachedJob && (
              <div className="mt-1.5 rounded border border-border bg-background p-2 text-[10px] text-muted">
                <div className="font-medium text-foreground">{attachedJob.company}</div>
                <div>{attachedJob.role}</div>
                <div className="mt-1 flex flex-wrap gap-1">
                  <Badge variant="outline" className="text-[9px]">Score {attachedJob.score}</Badge>
                  <Badge variant="outline" className="text-[9px]">{attachedJob.status}</Badge>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-1.5 border-t border-border pt-2.5">
            <label className="text-[11px] font-semibold uppercase tracking-wide text-muted">Job Description (JD)</label>
            <textarea
              value={manualJd}
              onChange={(e) => setManualJd(e.target.value)}
              rows={5}
              placeholder="Tempel JD di sini atau pilih dari Pipeline di atas..."
              className="w-full rounded-md border border-border bg-background p-2 font-mono text-[11px] text-foreground outline-none focus:border-foreground"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[11px] font-semibold uppercase tracking-wide text-muted">CV Pembanding (Anti-Duplikat)</label>
            <textarea
              value={customCv}
              onChange={(e) => setCustomCv(e.target.value)}
              rows={4}
              placeholder="Opsional: isi CV aktif untuk deteksi rekomendasi duplikat..."
              className="w-full rounded-md border border-border bg-background p-2 font-mono text-[11px] text-foreground outline-none focus:border-foreground"
            />
          </div>
        </div>

        {/* Center: Prompt & Model Editor */}
        <div className="flex flex-col gap-3 rounded-md border border-border bg-surface p-3 lg:col-span-5">
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-muted">Muat Template Dasar</label>
              <SearchableSelect
                className="w-full"
                value={basePromptId}
                onChange={applyBaseTemplate}
                placeholder="-- Pilih Template --"
                searchPlaceholder="Cari template..."
                options={[
                  { value: "", label: "-- Pilih Template --" },
                  ...templates
                    .filter((t) => t.slot === slot)
                    .map((t) => ({ value: t.id, label: t.name })),
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-muted">Pipeline Preset</label>
              <SearchableSelect
                className="w-full"
                value={presetId}
                onChange={setPresetId}
                placeholder="Default Preset"
                searchPlaceholder="Cari preset..."
                options={[
                  { value: "", label: "Default Preset" },
                  ...presets.map((p) => ({ value: p.id, label: p.name })),
                ]}
              />
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-muted">Model</label>
              <SearchableSelect
                className="w-full"
                value={modelOverride}
                onChange={setModelOverride}
                placeholder="Default Aktif"
                searchPlaceholder="Cari model..."
                options={[
                  { value: "", label: "Default Aktif" },
                  ...models.map((m) => ({ value: m, label: m })),
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-muted">
                Temp ({temperature.toFixed(2)} / max {maxTempAllowed})
              </label>
              <input
                type="range"
                min={0}
                max={maxTempAllowed}
                step={0.05}
                value={Math.min(temperature, maxTempAllowed)}
                onChange={(e) => setTemperature(Number(e.target.value))}
                className="mt-2 w-full"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-muted">
                Max Tokens (max {maxTokensAllowed})
              </label>
              <Input
                type="number"
                min={256}
                max={maxTokensAllowed}
                step={128}
                value={Math.min(maxTokens, maxTokensAllowed)}
                onChange={(e) => setMaxTokens(Math.min(Number(e.target.value) || 256, maxTokensAllowed))}
                className="h-8 text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded border border-border bg-background px-2.5 py-1.5 text-xs">
            <label className="flex cursor-pointer items-center gap-1.5 text-foreground">
              <input
                type="checkbox"
                checked={compareMode}
                onChange={(e) => setCompareMode(e.target.checked)}
              />
              <Layers className="size-3.5 text-muted" /> Bandingkan A/B Model
            </label>
            {compareMode && (
              <SearchableSelect
                className="min-w-48 flex-1"
                value={compareModel}
                onChange={setCompareModel}
                placeholder="-- Pilih Model B --"
                searchPlaceholder="Cari model pembanding..."
                options={[
                  { value: "", label: "-- Pilih Model B --" },
                  ...models.map((m) => ({ value: m, label: m })),
                ]}
              />
            )}
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-[11px] font-semibold uppercase tracking-wide text-muted">System Prompt</label>
              {systemLocked && <span className="text-[10px] text-muted">Dikunci oleh Admin</span>}
            </div>
            <textarea
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              disabled={systemLocked}
              rows={5}
              placeholder="Instruksi peran, gaya bahasa, dan larangan duplikasi..."
              className="w-full rounded-md border border-border bg-background p-2.5 font-mono text-xs text-foreground outline-none focus:border-foreground disabled:opacity-60"
            />
          </div>

          <div>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
              <label className="text-[11px] font-semibold uppercase tracking-wide text-muted">User Prompt Template</label>
              <span className="text-[10px] text-muted">Klik chip untuk sisipkan</span>
            </div>
            <div className="mb-1.5 flex flex-wrap gap-1">
              {VARIABLE_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => insertChip(chip)}
                  className="cursor-pointer rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted hover:border-foreground hover:text-foreground"
                >
                  {chip}
                </button>
              ))}
            </div>
            <textarea
              value={userTemplate}
              onChange={(e) => setUserTemplate(e.target.value)}
              rows={9}
              className="w-full rounded-md border border-border bg-background p-2.5 font-mono text-xs text-foreground outline-none focus:border-foreground"
            />
          </div>
        </div>

        {/* Right: Output, Telemetry & Duplicate Check */}
        <div className="flex flex-col gap-3 rounded-md border border-border bg-surface p-3 lg:col-span-4">
          <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">Output &amp; Diagnostik</div>
              <div className="text-[10px] text-muted">Estimasi input: ~{preflightTokens} token</div>
            </div>
            {snapshot?.outputText && (
              <Button type="button" variant="outline" size="sm" onClick={copyOutput}>
                {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                {copied ? "Disalin" : "Salin"}
              </Button>
            )}
          </div>

          {snapshot ? (
            <>
              <div className="grid grid-cols-1 gap-1.5 text-[11px] sm:grid-cols-2">
                <div className="rounded border border-border bg-background px-2 py-1.5">
                  <div className="text-[10px] text-muted">Model</div>
                  <div className="truncate font-mono font-medium text-foreground">{snapshot.model}</div>
                </div>
                <div className="rounded border border-border bg-background px-2 py-1.5">
                  <div className="text-[10px] text-muted">Token / Latensi</div>
                  <div className="font-mono font-medium text-foreground">
                    {snapshot.totalTokens} tok · {(snapshot.latencyMs / 1000).toFixed(1)}s
                  </div>
                </div>
              </div>

              {snapshot.duplicateTerms.length > 0 ? (
                <div className="rounded-md border border-border bg-background p-2.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
                    <AlertTriangle className="size-3.5" />
                    Deteksi Duplikat ({snapshot.duplicateTerms.length} istilah sudah ada di CV)
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {snapshot.duplicateTerms.map((d) => (
                      <Badge key={d.term} variant="outline" className="font-mono text-[10px]">
                        {d.term}
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="rounded-md border border-border bg-background px-2.5 py-2 text-[11px] text-muted">
                  Tidak ada istilah rekomendasi duplikat yang terdeteksi terhadap CV pembanding.
                </div>
              )}

              <div className="flex flex-1 flex-col gap-2">
                <div>
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted">
                    {snapshot.compareOutputText ? `Model A (${snapshot.model})` : "Hasil Output"}
                  </div>
                  <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-md border border-border bg-background p-2.5 font-mono text-[11px] leading-relaxed text-foreground">
                    {snapshot.outputText}
                  </pre>
                </div>

                {snapshot.compareOutputText && (
                  <div>
                    <div className="mb-1 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-muted">
                      <span>Model B ({snapshot.compareModel})</span>
                      <span>{snapshot.compareTokens || 0} tok · {((snapshot.compareLatencyMs || 0) / 1000).toFixed(1)}s</span>
                    </div>
                    <pre className="max-h-60 overflow-y-auto whitespace-pre-wrap rounded-md border border-border bg-background p-2.5 font-mono text-[11px] leading-relaxed text-foreground">
                      {snapshot.compareOutputText}
                    </pre>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center rounded-md border border-dashed border-border p-6 text-center text-xs text-muted">
              <FlaskConical className="mb-2 size-5 opacity-60" />
              Pilih JD dari Pipeline atau tempel manual, lalu klik Run untuk menguji prompt.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
