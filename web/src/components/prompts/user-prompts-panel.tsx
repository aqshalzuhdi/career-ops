"use client";

import { useCallback, useEffect, useState } from "react";
import { BookOpen, Check, Copy, FlaskConical, Loader2, Pencil, Sparkles, Trash2 } from "@/components/icons";
import { confirmAction, notifyMsg } from "@/lib/swal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { invalidatePipelineCache } from "@/components/prompt-pipeline-picker";
import { AnnotatedExcerpt, PresetComparePanel, type SampleOutputData } from "@/components/prompts/preset-compare-panel";
import { PromptGuidePanel } from "@/components/prompts/prompt-guide-panel";
import { PromptPlayground } from "@/components/prompts/prompt-playground";

type PromptSlotInfo = {
  id: string;
  label: string;
  description: string;
  variables: string[];
  hasLockedOutputContract: boolean;
};

type PromptTemplate = {
  id: string;
  slot: string;
  name: string;
  description: string;
  systemPrompt: string;
  userPromptTemplate: string;
  variables: string[];
  isDefault?: boolean;
  owner: string;
  basedOnId?: string;
  defaultPresetId?: string;
  sampleOutput?: SampleOutputData;
};

type PipelinePreset = {
  id: string;
  name: string;
  description: string;
  isDefault?: boolean;
  enableGuardrails: boolean;
  enableToon: boolean;
  enableH47: boolean;
  h47Level: string;
  enableZodRetry: boolean;
  enableGroundingCheck: boolean;
  maxRetries: number;
  temperature: number;
  humanizeMode?: "off" | "sanitize_only" | "auto_rewrite";
  sampleOutput?: SampleOutputData;
};

export function UserPromptsPanel() {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const setMsg = useCallback((next: { text: string; tone: "ok" | "error" } | null) => {
    notifyMsg(next);
  }, []);
  const [masterTemplates, setMasterTemplates] = useState<PromptTemplate[]>([]);
  const [userTemplates, setUserTemplates] = useState<PromptTemplate[]>([]);
  const [selections, setSelections] = useState<Record<string, { templateId: string; presetId: string }>>({});
  const [presets, setPresets] = useState<PipelinePreset[]>([]);
  const [slots, setSlots] = useState<PromptSlotInfo[]>([]);
  const [caps, setCaps] = useState({ create: false, edit: false, delete: false, playground: false });
  const [telemetry, setTelemetry] = useState<{
    entries: Array<{ ts: string; slot: string; presetId: string; rawTokens: number; savedTokens: number; savedPercent: number; groundingScore?: number; slopScore?: number; guardrailBlocked?: boolean }>;
    summary: { totalRuns: number; totalSavedTokens: number; avgSavedPercent: number; avgGroundingScore: number | null; avgSlopScore: number | null; blockedCount: number };
  } | null>(null);
  const [activeSlot, setActiveSlot] = useState("tailored_cv");

  const [showCompare, setShowCompare] = useState(false);
  const [viewMode, setViewMode] = useState<"studio" | "playground">("studio");
  const [showGuide, setShowGuide] = useState(false);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [editTarget, setEditTarget] = useState<{
    mode: "duplicate" | "edit";
    sourceId?: string;
    id?: string;
    slot: string;
    name: string;
    description: string;
    systemPrompt: string;
    userPromptTemplate: string;
    defaultPresetId: string;
    sampleOutput?: SampleOutputData;
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/prompts", { cache: "no-store" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg({ text: d.error || "Gagal memuat Prompt & Pipeline Studio.", tone: "error" });
        return;
      }
      setMasterTemplates(d.masterTemplates || []);
      setUserTemplates(d.userTemplates || []);
      setSelections(d.selections || {});
      setPresets(d.presets || []);
      setSlots(d.slots || []);
      if (d.capabilities) setCaps({ create: Boolean(d.capabilities.create), edit: Boolean(d.capabilities.edit), delete: Boolean(d.capabilities.delete), playground: Boolean(d.capabilities.playground) });
      if (d.telemetry) setTelemetry(d.telemetry);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function postAction(payload: Record<string, unknown>, okMsg?: string) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/prompts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg({ text: d.error || "Operasi gagal.", tone: "error" });
        return null;
      }
      if (Array.isArray(d.userTemplates)) setUserTemplates(d.userTemplates);
      if (d.selections) setSelections(d.selections);
      invalidatePipelineCache();
      if (okMsg) setMsg({ text: okMsg, tone: "ok" });
      return d;
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveModal(e: React.FormEvent) {
    e.preventDefault();
    if (!editTarget) return;
    if (editTarget.mode === "duplicate") {
      const d = await postAction(
        {
          action: "duplicate_template",
          sourceId: editTarget.sourceId,
          name: editTarget.name,
          description: editTarget.description,
          systemPrompt: editTarget.systemPrompt,
          userPromptTemplate: editTarget.userPromptTemplate,
          defaultPresetId: editTarget.defaultPresetId,
          ...(editTarget.sampleOutput ? { sampleOutput: editTarget.sampleOutput } : {}),
          activate: true,
        },
        "Template berhasil diduplikasi ke koleksi pribadi dan diaktifkan.",
      );
      if (d) setEditTarget(null);
    } else {
      const d = await postAction(
        {
          action: "update_user_template",
          id: editTarget.id,
          name: editTarget.name,
          description: editTarget.description,
          systemPrompt: editTarget.systemPrompt,
          userPromptTemplate: editTarget.userPromptTemplate,
          defaultPresetId: editTarget.defaultPresetId,
          ...(editTarget.sampleOutput ? { sampleOutput: editTarget.sampleOutput } : {}),
        },
        "Template pribadi diperbarui.",
      );
      if (d) setEditTarget(null);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-8 text-sm text-muted">
        <Loader2 className="size-4 animate-spin" /> Memuat Prompt &amp; Pipeline Studio...
      </div>
    );
  }

  const slotInfo = slots.find((s) => s.id === activeSlot);
  const slotMaster = masterTemplates.filter((t) => t.slot === activeSlot);
  const slotUser = userTemplates.filter((t) => t.slot === activeSlot);
  const combined = [...slotUser, ...slotMaster];

  const defaultMaster = slotMaster.find((t) => t.isDefault) || slotMaster[0];
  const activeSel = selections[activeSlot];
  const activeTemplate =
    (activeSel?.templateId ? combined.find((t) => t.id === activeSel.templateId) : undefined) || defaultMaster;
  const defaultPreset = presets.find((p) => p.isDefault) || presets[0];
  const activePreset =
    (activeSel?.presetId ? presets.find((p) => p.id === activeSel.presetId) : undefined) ||
    presets.find((p) => p.id === activeTemplate?.defaultPresetId) ||
    defaultPreset;

  async function handleGenerateTemplatePreview() {
    if (!editTarget) return;
    setPreviewBusy(true);
    try {
      const res = await fetch("/api/prompts/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "preview",
          presetId: editTarget.defaultPresetId || activePreset?.id || "",
          slot: activeSlot,
          templateId: editTarget.id || "",
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setMsg({ text: d?.error || "Gagal membuat preview hasil nyata.", tone: "error" });
      } else if (d?.preview) {
        setEditTarget({
          ...editTarget,
          sampleOutput: {
            summary: d.preview.summary,
            excerpt: d.preview.excerpt,
            annotations: d.preview.annotations,
            generatedAt: d.preview.generatedAt,
          },
        });
      }
    } catch {
      setMsg({ text: "Gagal terhubung saat membuat preview.", tone: "error" });
    } finally {
      setPreviewBusy(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5 px-6 py-8">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
        <div>
          <h1 className="font-display text-2xl tracking-tight text-foreground">Prompt &amp; Pipeline Studio</h1>
          <p className="mt-1 text-sm text-muted">
            Pilih template prompt per fitur, duplikasi untuk kustomisasi pribadi, dan pasangkan dengan Pipeline Preset hemat token &amp; anti-halusinasi.
          </p>
        </div>
        <Button
          type="button"
          variant={showGuide ? "primary" : "outline"}
          size="sm"
          onClick={() => setShowGuide((v) => !v)}
        >
          <BookOpen className="size-3.5" />
          {showGuide ? "Tutup Panduan" : "Panduan Penggunaan"}
        </Button>
      </div>

      {showGuide && <PromptGuidePanel onClose={() => setShowGuide(false)} />}

      {caps.playground && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-border pb-3">
          <button
            type="button"
            onClick={() => setViewMode("studio")}
            className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              viewMode === "studio"
                ? "bg-foreground text-background"
                : "border border-border bg-surface text-muted hover:bg-surface-hover hover:text-foreground"
            }`}
          >
            Template &amp; Preset
          </button>
          <button
            type="button"
            onClick={() => setViewMode("playground")}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              viewMode === "playground"
                ? "bg-foreground text-background"
                : "border border-border bg-surface text-muted hover:bg-surface-hover hover:text-foreground"
            }`}
          >
            <FlaskConical className="size-3.5" /> Prompt Playground
          </button>
        </div>
      )}

      {viewMode === "playground" && caps.playground ? (
        <PromptPlayground mode="user" onPromoted={() => { loadData(); invalidatePipelineCache(); }} />
      ) : (
      <>
      <div className="flex flex-wrap gap-1.5 border-b border-border pb-3">
        {slots.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setActiveSlot(s.id)}
            className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              activeSlot === s.id
                ? "bg-foreground text-background"
                : "border border-border bg-surface text-muted hover:bg-surface-hover hover:text-foreground"
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {slotInfo && (
        <div className="grid gap-4 rounded-md border border-border bg-surface p-4 md:grid-cols-2">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-foreground">{slotInfo.label}</span>
              {slotInfo.hasLockedOutputContract && (
                <Badge variant="outline">Skema Output JSON Terkunci Aman</Badge>
              )}
            </div>
            <p className="mt-1 text-xs text-muted">{slotInfo.description}</p>
            <div className="mt-2 text-xs text-foreground">
              Template Aktif: <span className="font-semibold">{activeTemplate?.name || "-"}</span>
            </div>
          </div>

          <div className="flex flex-col justify-between gap-2">
            <label className="text-xs font-medium text-muted">
              Pipeline Preset Aktif (Optimizer &amp; Guardrails)
            </label>
            <div className="flex items-center gap-2">
              <SearchableSelect
                className="w-full"
                disabled={!caps.edit || busy}
                value={activePreset?.id || ""}
                searchPlaceholder="Cari preset pipeline..."
                options={presets.map((pr) => ({
                  value: pr.id,
                  label: pr.name,
                  description: pr.description,
                  badge: pr.isDefault ? "Default" : undefined,
                }))}
                onChange={(val) =>
                  postAction(
                    {
                      action: "select_active",
                      slot: activeSlot,
                      templateId: activeTemplate?.id || "",
                      presetId: val,
                    },
                    "Pipeline Preset aktif diperbarui.",
                  )
                }
              />
            </div>
            {activePreset && (
              <div className="flex flex-wrap gap-1.5">
                {activePreset.enableToon && <Badge tone="good">TOON</Badge>}
                {activePreset.enableH47 && <Badge tone="good">H47 ({activePreset.h47Level})</Badge>}
                {activePreset.enableGuardrails && <Badge tone="good">Guardrails</Badge>}
                {activePreset.enableZodRetry && <Badge tone="good">Zod Retry</Badge>}
                {activePreset.enableGroundingCheck && <Badge tone="good">Anti-Halu Check</Badge>}
                {activePreset.humanizeMode && activePreset.humanizeMode !== "off" && (
                  <Badge tone="good">Humanize ({activePreset.humanizeMode === "auto_rewrite" ? "Auto-Rewrite" : "Sanitize"})</Badge>
                )}
              </div>
            )}
            {presets.length >= 2 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-faint">
                  {activePreset?.sampleOutput?.excerpt ? "Contoh Hasil Nyata Preset Aktif" : "Perbandingan Preset"}
                </span>
                <button
                  type="button"
                  onClick={() => setShowCompare((v) => !v)}
                  className="cursor-pointer text-xs font-medium text-brand-text hover:underline"
                >
                  {showCompare ? "Tutup Bandingkan Preset" : "Bandingkan Preset (A vs B)"}
                </button>
              </div>
            )}
            {activePreset?.sampleOutput?.excerpt && (
              <AnnotatedExcerpt
                excerpt={activePreset.sampleOutput.excerpt}
                annotations={activePreset.sampleOutput.annotations}
              />
            )}
          </div>
        </div>
      )}

      {showCompare && presets.length >= 2 && (
        <PresetComparePanel presets={presets} templates={combined} canRunLive={caps.edit} />
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {combined.map((tpl) => {
          const isPersonal = userTemplates.some((u) => u.id === tpl.id);
          const isActive = activeTemplate?.id === tpl.id;
          return (
            <div
              key={tpl.id}
              className={`flex flex-col justify-between gap-3 rounded-md border p-4 ${
                isActive ? "border-brand/60 bg-surface" : "border-border bg-surface"
              }`}
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Badge tone={isPersonal ? "good" : "muted"}>
                      {isPersonal ? "Custom Pribadi" : "Template Admin"}
                    </Badge>
                    {tpl.isDefault && <Badge variant="outline">Default Universal</Badge>}
                  </div>
                  {isActive && (
                    <Badge tone="good">
                      <Check className="mr-1 size-3" /> Aktif
                    </Badge>
                  )}
                </div>
                <div className="text-sm font-semibold text-foreground">{tpl.name}</div>
                <p className="text-xs text-muted">{tpl.description || "-"}</p>
                <pre className="max-h-24 overflow-hidden whitespace-pre-wrap rounded border border-border bg-bg p-2 font-mono text-[11px] text-faint">
                  {tpl.systemPrompt}
                </pre>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                <span className="font-mono text-[11px] text-faint">
                  ~{Math.ceil((tpl.systemPrompt.length + tpl.userPromptTemplate.length) / 4)} tok
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {caps.edit && !isActive && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        postAction(
                          {
                            action: "select_active",
                            slot: activeSlot,
                            templateId: tpl.id,
                            presetId: tpl.defaultPresetId || activePreset?.id || "",
                          },
                          `Template "${tpl.name}" diaktifkan.`,
                        )
                      }
                    >
                      <Sparkles className="size-3.5" /> Pakai
                    </Button>
                  )}
                  {caps.create && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setEditTarget({
                          mode: "duplicate",
                          sourceId: tpl.id,
                          slot: tpl.slot,
                          name: `${tpl.name} (Custom)`,
                          description: tpl.description,
                          systemPrompt: tpl.systemPrompt,
                          userPromptTemplate: tpl.userPromptTemplate,
                          defaultPresetId: tpl.defaultPresetId || activePreset?.id || "balanced-recommended",
                        })
                      }
                    >
                      <Copy className="size-3.5" /> Duplicate &amp; Edit
                    </Button>
                  )}
                  {isPersonal && caps.edit && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setEditTarget({
                          mode: "edit",
                          id: tpl.id,
                          slot: tpl.slot,
                          name: tpl.name,
                          description: tpl.description,
                          systemPrompt: tpl.systemPrompt,
                          userPromptTemplate: tpl.userPromptTemplate,
                          defaultPresetId: tpl.defaultPresetId || activePreset?.id || "balanced-recommended",
                          sampleOutput: tpl.sampleOutput,
                        })
                      }
                    >
                      <Pencil className="size-3.5" /> Edit
                    </Button>
                  )}
                  {isPersonal && caps.delete && (
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      disabled={busy}
                      onClick={async () => {
                        if (!(await confirmAction({ title: "Hapus Template Pribadi?", text: `Hapus template "${tpl.name}"?`, confirmText: "Ya, Hapus", danger: true }))) return;
                        await postAction({ action: "delete_user_template", id: tpl.id }, "Template pribadi dihapus.");
                      }}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {telemetry && (
        <div className="rounded-md border border-border bg-surface p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Telemetri Pipeline</h2>
              <p className="text-xs text-muted">Ringkasan eksekusi Prompt &amp; AI Pipeline terbaru untuk akun Anda.</p>
            </div>
            <div className="flex flex-wrap gap-2 text-xs font-mono">
              <Badge variant="outline">Runs: {telemetry.summary.totalRuns}</Badge>
              <Badge variant="outline">Hemat: {telemetry.summary.totalSavedTokens.toLocaleString()} tok ({telemetry.summary.avgSavedPercent}%)</Badge>
              {telemetry.summary.avgGroundingScore !== null && <Badge variant="outline">Grounding: {telemetry.summary.avgGroundingScore}/100</Badge>}
              {telemetry.summary.avgSlopScore !== null && <Badge variant="outline">Slop: {telemetry.summary.avgSlopScore}/100</Badge>}
              <Badge variant="outline">Blokir Guardrails: {telemetry.summary.blockedCount}</Badge>
            </div>
          </div>
          {telemetry.entries.length > 0 && (
            <div className="overflow-x-auto rounded border border-border">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-bg text-[11px] uppercase text-faint">
                  <tr>
                    <th className="px-2.5 py-1.5">Waktu</th>
                    <th className="px-2.5 py-1.5">Slot</th>
                    <th className="px-2.5 py-1.5">Preset</th>
                    <th className="px-2.5 py-1.5">Hemat Token</th>
                    <th className="px-2.5 py-1.5">Grounding / Slop</th>
                    <th className="px-2.5 py-1.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {telemetry.entries.slice(0, 8).map((e, i) => (
                    <tr key={i}>
                      <td className="px-2.5 py-1.5 whitespace-nowrap text-faint">{new Date(e.ts).toLocaleString()}</td>
                      <td className="px-2.5 py-1.5 font-mono text-foreground">{e.slot}</td>
                      <td className="px-2.5 py-1.5 text-muted">{e.presetId}</td>
                      <td className="px-2.5 py-1.5 font-mono text-foreground">{e.savedTokens} ({e.savedPercent}%)</td>
                      <td className="px-2.5 py-1.5 font-mono text-muted">
                        {typeof e.groundingScore === "number" ? `G:${e.groundingScore}` : "-"}{" "}
                        {typeof e.slopScore === "number" ? `S:${e.slopScore}` : ""}
                      </td>
                      <td className="px-2.5 py-1.5">
                        <Badge tone={e.guardrailBlocked ? "bad" : "good"}>
                          {e.guardrailBlocked ? "Blocked" : "OK"}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <Modal isOpen={Boolean(editTarget)} onClose={() => setEditTarget(null)} labelledBy="user-tpl-modal" panelClassName="max-w-2xl">
        {editTarget && (
          <form onSubmit={handleSaveModal} className="space-y-3">
            <h3 id="user-tpl-modal" className="text-base font-semibold text-foreground">
              {editTarget.mode === "duplicate" ? "Duplicate & Edit Prompt Template" : "Edit Prompt Pribadi"}
            </h3>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Nama Template</label>
              <Input
                required
                value={editTarget.name}
                onChange={(e) => setEditTarget({ ...editTarget, name: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Deskripsi</label>
              <Input
                value={editTarget.description}
                onChange={(e) => setEditTarget({ ...editTarget, description: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Pipeline Preset Default</label>
              <SearchableSelect
                value={editTarget.defaultPresetId}
                onChange={(val) => setEditTarget({ ...editTarget, defaultPresetId: val })}
                options={presets.map((p) => ({
                  value: p.id,
                  label: p.name,
                  description: p.description,
                }))}
                placeholder="Pilih Pipeline Preset..."
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">System Prompt</label>
              <textarea
                required
                rows={4}
                value={editTarget.systemPrompt}
                onChange={(e) => setEditTarget({ ...editTarget, systemPrompt: e.target.value })}
                className="w-full rounded-md border border-border bg-surface p-2.5 font-mono text-xs text-foreground"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">User Prompt Template</label>
              <textarea
                rows={5}
                value={editTarget.userPromptTemplate}
                onChange={(e) => setEditTarget({ ...editTarget, userPromptTemplate: e.target.value })}
                className="w-full rounded-md border border-border bg-surface p-2.5 font-mono text-xs text-foreground"
              />
              <div className="mt-1.5 flex flex-wrap items-center gap-1">
                <span className="text-[11px] text-faint">Variabel tersedia:</span>
                {(slotInfo?.variables || []).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() =>
                      setEditTarget({
                        ...editTarget,
                        userPromptTemplate: `${editTarget.userPromptTemplate}${editTarget.userPromptTemplate ? "\n" : ""}${v}`,
                      })
                    }
                    className="cursor-pointer rounded border border-border bg-bg px-1.5 py-0.5 font-mono text-[10px] text-muted hover:text-foreground"
                  >
                    + {v}
                  </button>
                ))}
              </div>
            </div>
            {editTarget.sampleOutput?.excerpt && (
              <div className="space-y-1.5 border-t border-border pt-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-faint">Preview Hasil Nyata</div>
                <AnnotatedExcerpt
                  excerpt={editTarget.sampleOutput.excerpt}
                  annotations={editTarget.sampleOutput.annotations}
                />
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
              <span className="font-mono text-[11px] text-faint">
                Estimasi panjang prompt: ~{Math.ceil((editTarget.systemPrompt.length + editTarget.userPromptTemplate.length) / 4)} token
              </span>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" onClick={handleGenerateTemplatePreview} disabled={previewBusy}>
                  {previewBusy ? "Membuat Preview..." : "Preview Hasil Nyata"}
                </Button>
                <Button type="button" variant="outline" onClick={() => setEditTarget(null)}>Batal</Button>
                <Button type="submit" disabled={busy}>
                  {editTarget.mode === "duplicate" ? "Simpan & Aktifkan" : "Simpan Perubahan"}
                </Button>
              </div>
            </div>
          </form>
        )}
      </Modal>
      </>
      )}
    </div>
  );
}
