"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Cpu, Loader2, Pencil, Plus, ShieldCheck, Sparkles, Trash2 } from "@/components/icons";
import { confirmAction, notifyMsg } from "@/lib/swal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { AnnotatedExcerpt, PresetComparePanel, type SampleOutputData } from "@/components/prompts/preset-compare-panel";
import { AdminPlaygroundPanel } from "@/components/admin/admin-playground-panel";
import { invalidatePipelineCache } from "@/components/prompt-pipeline-picker";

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
  defaultPresetId?: string;
  updatedAt: string;
};

type PipelinePreset = {
  id: string;
  name: string;
  description: string;
  isDefault?: boolean;
  isSystem?: boolean;
  enableGuardrails: boolean;
  enableToon: boolean;
  enableH47: boolean;
  h47Level: "conservative" | "balanced" | "aggressive";
  h47MaxTokens: number;
  enableZodRetry: boolean;
  maxRetries: number;
  enableGroundingCheck: boolean;
  temperature: number;
  humanizeMode?: "off" | "sanitize_only" | "auto_rewrite";
  slopThreshold?: number;
  sampleOutput?: SampleOutputData;
};

type LibraryItem = {
  id: string;
  name: string;
  packageName: string;
  role: string;
  description: string;
  installed: boolean;
};

export function AdminPromptsPanel() {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const setMsg = useCallback((next: { text: string; tone: "ok" | "error" } | null) => {
    notifyMsg(next);
  }, []);
  const [subTab, setSubTab] = useState<"templates" | "presets" | "compare" | "simulator" | "playground">("templates");
  const [presetPreviewBusy, setPresetPreviewBusy] = useState(false);
  const [templates, setTemplates] = useState<PromptTemplate[]>([]);
  const [presets, setPresets] = useState<PipelinePreset[]>([]);
  const [slots, setSlots] = useState<PromptSlotInfo[]>([]);
  const [libraries, setLibraries] = useState<LibraryItem[]>([]);
  const [caps, setCaps] = useState({ create: false, edit: false, delete: false, playground: false });
  const [slotFilter, setSlotFilter] = useState("ALL");

  const [editTemplate, setEditTemplate] = useState<Partial<PromptTemplate> | null>(null);
  const [editPreset, setEditPreset] = useState<Partial<PipelinePreset> | null>(null);

  const [simPresetId, setSimPresetId] = useState("");
  const [simText, setSimText] = useState(
    "We are looking for a Senior Fullstack Engineer with 5+ years of experience in TypeScript, Next.js, Node.js, and MySQL. Responsibilities include architecting scalable APIs, optimizing database queries, mentoring junior engineers, and collaborating closely with product managers in an agile environment. Benefits include remote flexibility, health insurance, annual learning budget, and competitive compensation.",
  );
  const [simJson, setSimJson] = useState(
    '[{"company":"Acme","role":"Backend Engineer","status":"applied"},{"company":"Beta","role":"Platform Engineer","status":"interview"}]',
  );
  const [simResult, setSimResult] = useState<{
    optimizedText: string;
    toonPreview: string | null;
    guardrailBlocked: boolean;
    guardrailReason: string | null;
    rawTokens: number;
    optimizedTokens: number;
    savedTokens: number;
    savedPercent: number;
  } | null>(null);
  const [slopSampleText, setSlopSampleText] = useState(
    "Certainly! Here is your cover letter:\n\nI am thrilled to apply for this role — I am a results-driven and dynamic professional who can leverage my skills to delve into cutting-edge challenges at [Company Name].",
  );
  const [slopResult, setSlopResult] = useState<{
    text: string;
    sanitizeChanges: string[];
    slopBefore: { slopScore: number; status: string; matchedPhrases: string[]; emDashCount: number; placeholderCount: number; sentenceUniformityWarning: boolean };
    slopAfter: { slopScore: number; status: string; matchedPhrases: string[]; emDashCount: number; placeholderCount: number; sentenceUniformityWarning: boolean };
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/prompts", { cache: "no-store" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg({ text: d.error || "Gagal memuat Master Prompt & Pipeline.", tone: "error" });
        return;
      }
      setTemplates(d.templates || []);
      setPresets(d.presets || []);
      setSlots(d.slots || []);
      setLibraries(d.libraries || []);
      if (d.capabilities) setCaps({ create: Boolean(d.capabilities.create), edit: Boolean(d.capabilities.edit), delete: Boolean(d.capabilities.delete), playground: Boolean(d.capabilities.playground) });
      if (!simPresetId && Array.isArray(d.presets) && d.presets[0]) {
        const def = d.presets.find((p: PipelinePreset) => p.isDefault) || d.presets[0];
        setSimPresetId(def.id);
      }
    } finally {
      setLoading(false);
    }
  }, [simPresetId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function postAction(payload: Record<string, unknown>, okMsg?: string) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/prompts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg({ text: d.error || "Operasi gagal.", tone: "error" });
        return null;
      }
      if (Array.isArray(d.templates)) setTemplates(d.templates);
      if (Array.isArray(d.presets)) setPresets(d.presets);
      invalidatePipelineCache();
      if (okMsg) setMsg({ text: okMsg, tone: "ok" });
      return d;
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveTemplate(e: React.FormEvent) {
    e.preventDefault();
    if (!editTemplate) return;
    const isNew = !templates.some((t) => t.id === editTemplate.id);
    const d = await postAction(
      {
        action: isNew ? "create_template" : "update_template",
        ...editTemplate,
      },
      "Master Prompt Template disimpan.",
    );
    if (d) setEditTemplate(null);
  }

  async function handleSavePreset(e: React.FormEvent) {
    e.preventDefault();
    if (!editPreset) return;
    const isNew = !presets.some((p) => p.id === editPreset.id);
    const d = await postAction(
      {
        action: isNew ? "create_preset" : "update_preset",
        ...editPreset,
      },
      "Pipeline Preset disimpan.",
    );
    if (d) setEditPreset(null);
  }

  async function handleSimulate() {
    const d = await postAction({
      action: "simulate_optimizer",
      presetId: simPresetId,
      text: simText,
      structuredJson: simJson,
    });
    if (d?.result) setSimResult(d.result);
  }

  async function handleSimulateHumanizer() {
    const d = await postAction({
      action: "simulate_humanizer",
      presetId: simPresetId,
      text: slopSampleText,
    });
    if (d?.result) setSlopResult(d.result);
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-8 text-sm text-muted">
        <Loader2 className="size-4 animate-spin" /> Memuat Master Prompt &amp; AI Pipeline...
      </div>
    );
  }

  const defaultSlotsCovered = slots.filter((s) =>
    templates.some((t) => t.slot === s.id && t.isDefault),
  ).length;
  const installedCount = libraries.filter((l) => l.installed).length;
  const filteredTemplates = templates.filter((t) => slotFilter === "ALL" || t.slot === slotFilter);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5 p-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="font-display text-2xl tracking-tight text-foreground">
            Prompt &amp; AI Pipeline (Master)
          </h1>
          <p className="mt-1 text-xs text-muted">
            Atur prompt default universal per fitur, kelola Pipeline Preset (anti-halusinasi &amp; hemat token), dan pantau library terpasang.
          </p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-md border border-border bg-surface p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-faint">Master Templates</div>
          <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-foreground">
            {templates.length}
          </div>
          <div className="mt-0.5 text-[11px] text-muted">Tersedia untuk seluruh user</div>
        </div>
        <div className="rounded-md border border-border bg-surface p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-faint">Default Universal</div>
          <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-foreground">
            {defaultSlotsCovered} <span className="text-xs font-normal text-faint">/ {slots.length} slot</span>
          </div>
          <div className="mt-0.5 text-[11px] text-muted">Slot fitur terkonfigurasi</div>
        </div>
        <div className="rounded-md border border-border bg-surface p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-faint">Pipeline Presets</div>
          <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-foreground">
            {presets.length}
          </div>
          <div className="mt-0.5 text-[11px] text-muted">
            Default: {presets.find((p) => p.isDefault)?.name || "-"}
          </div>
        </div>
        <div className="rounded-md border border-border bg-surface p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-faint">Library Pipeline</div>
          <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-foreground">
            {installedCount} <span className="text-xs font-normal text-faint">/ {libraries.length} aktif</span>
          </div>
          <div className="mt-0.5 text-[11px] text-muted">TOON, H47, Zod, Guardrails</div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1 border-b border-border pb-2">
        <button
          type="button"
          onClick={() => setSubTab("templates")}
          className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
            subTab === "templates" ? "bg-foreground text-background" : "text-muted hover:bg-surface-hover hover:text-foreground"
          }`}
        >
          Master Prompt Templates ({templates.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab("presets")}
          className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
            subTab === "presets" ? "bg-foreground text-background" : "text-muted hover:bg-surface-hover hover:text-foreground"
          }`}
        >
          Pipeline Presets &amp; Libraries ({presets.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab("compare")}
          className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
            subTab === "compare" ? "bg-foreground text-background" : "text-muted hover:bg-surface-hover hover:text-foreground"
          }`}
        >
          Bandingkan Preset (A vs B)
        </button>
        <button
          type="button"
          onClick={() => setSubTab("simulator")}
          className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
            subTab === "simulator" ? "bg-foreground text-background" : "text-muted hover:bg-surface-hover hover:text-foreground"
          }`}
        >
          Simulasi Hemat Token
        </button>
        {caps.playground && (
          <button
            type="button"
            onClick={() => setSubTab("playground")}
            className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              subTab === "playground" ? "bg-foreground text-background" : "text-muted hover:bg-surface-hover hover:text-foreground"
            }`}
          >
            Playground &amp; Aturan
          </button>
        )}
      </div>

      {subTab === "playground" && caps.playground && <AdminPlaygroundPanel />}

      {subTab === "templates" && (
        <div className="flex flex-col gap-4 rounded-md border border-border bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <SearchableSelect
                className="w-64"
                value={slotFilter}
                onChange={setSlotFilter}
                searchPlaceholder="Cari slot fitur..."
                options={[
                  { value: "ALL", label: "Semua Slot Fitur" },
                  ...slots.map((s) => ({
                    value: s.id,
                    label: s.label,
                    description: s.description,
                  })),
                ]}
              />
            </div>
            {caps.create && (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  const firstSlot = slots[0]?.id || "tailored_cv";
                  setEditTemplate({
                    slot: firstSlot,
                    name: "",
                    description: "",
                    systemPrompt: "",
                    userPromptTemplate: "",
                    isDefault: false,
                    defaultPresetId: presets.find((p) => p.isDefault)?.id || "balanced-recommended",
                  });
                }}
              >
                <Plus className="size-4" /> Tambah Master Prompt
              </Button>
            )}
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {filteredTemplates.map((tpl) => {
              const slotLabel = slots.find((s) => s.id === tpl.slot)?.label || tpl.slot;
              return (
                <div key={tpl.id} className="flex flex-col justify-between gap-3 rounded-md border border-border bg-bg p-4">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge variant="outline">{slotLabel}</Badge>
                      <div className="flex items-center gap-1.5">
                        {tpl.isDefault && <Badge tone="good">Default Universal</Badge>}
                      </div>
                    </div>
                    <div className="text-sm font-semibold text-foreground">{tpl.name}</div>
                    <p className="text-xs text-muted">{tpl.description || "-"}</p>
                    <pre className="max-h-24 overflow-hidden whitespace-pre-wrap rounded border border-border bg-surface p-2 font-mono text-[11px] text-faint">
                      {tpl.systemPrompt}
                    </pre>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                    <span className="font-mono text-[11px] text-faint">
                      Preset: {tpl.defaultPresetId || "balanced-recommended"}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {caps.edit && !tpl.isDefault && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() => postAction({ action: "set_default_template", id: tpl.id }, "Default universal diperbarui.")}
                        >
                          <Check className="size-3.5" /> Set Default
                        </Button>
                      )}
                      {caps.edit && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setEditTemplate({ ...tpl })}
                        >
                          <Pencil className="size-3.5" /> Edit
                        </Button>
                      )}
                      {caps.delete && (
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          disabled={busy}
                          onClick={async () => {
                            if (!(await confirmAction({ title: "Hapus Template Master?", text: `Hapus template "${tpl.name}"?`, confirmText: "Ya, Hapus", danger: true }))) return;
                            await postAction({ action: "delete_template", id: tpl.id }, "Template master dihapus.");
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
        </div>
      )}

      {subTab === "presets" && (
        <div className="flex flex-col gap-5">
          <div className="rounded-md border border-border bg-surface p-5">
            <h2 className="text-base font-semibold text-foreground">Library Pipeline Terpasang</h2>
            <p className="mb-3 text-xs text-faint">Modul ringan pure TypeScript yang berjalan di antara Prompt Template dan Eksekusi AI.</p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {libraries.map((lib) => (
                <div key={lib.id} className="rounded-md border border-border bg-bg p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">{lib.name}</span>
                    <Badge tone={lib.installed ? "good" : "muted"}>
                      {lib.installed ? "Terpasang" : "Tidak Ada"}
                    </Badge>
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-faint">{lib.packageName}</div>
                  <p className="mt-1.5 text-xs text-muted">{lib.description}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-md border border-border bg-surface p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-foreground">Pipeline Presets</h2>
                <p className="text-xs text-faint">Kombinasi modul Guardrails, TOON, H47 Optimizer, Zod Retry, dan Grounding Verifier.</p>
              </div>
              {caps.create && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() =>
                    setEditPreset({
                      name: "",
                      description: "",
                      enableGuardrails: true,
                      enableToon: true,
                      enableH47: true,
                      h47Level: "balanced",
                      h47MaxTokens: 1800,
                      enableZodRetry: true,
                      maxRetries: 2,
                      enableGroundingCheck: true,
                      temperature: 0.2,
                      humanizeMode: "sanitize_only",
                      slopThreshold: 25,
                      isDefault: false,
                    })
                  }
                >
                  <Plus className="size-4" /> Tambah Preset
                </Button>
              )}
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              {presets.map((pr) => (
                <div key={pr.id} className="flex flex-col justify-between gap-3 rounded-md border border-border bg-bg p-4">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-foreground">{pr.name}</span>
                      {pr.isDefault && <Badge tone="good">Default</Badge>}
                    </div>
                    <p className="text-xs text-muted">{pr.description}</p>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <Badge tone={pr.enableGuardrails ? "good" : "muted"}>Guardrails</Badge>
                      <Badge tone={pr.enableToon ? "good" : "muted"}>TOON</Badge>
                      <Badge tone={pr.enableH47 ? "good" : "muted"}>
                        H47 ({pr.h47Level})
                      </Badge>
                      <Badge tone={pr.enableZodRetry ? "good" : "muted"}>
                        Zod Retry ({pr.maxRetries}x)
                      </Badge>
                      <Badge tone={pr.enableGroundingCheck ? "good" : "muted"}>Grounding Check</Badge>
                      <Badge tone={pr.humanizeMode && pr.humanizeMode !== "off" ? "good" : "muted"}>
                        {pr.humanizeMode === "auto_rewrite"
                          ? `Humanize (Auto <=${pr.slopThreshold ?? 25})`
                          : pr.humanizeMode === "off"
                            ? "Humanize Off"
                            : "Sanitize + Slop Check"}
                      </Badge>
                    </div>
                    {pr.sampleOutput?.excerpt && (
                      <div className="pt-1.5">
                        <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-faint">
                          Contoh Hasil Nyata
                        </div>
                        <AnnotatedExcerpt excerpt={pr.sampleOutput.excerpt} annotations={pr.sampleOutput.annotations} />
                      </div>
                    )}
                  </div>
                  <div className="flex items-center justify-between border-t border-border pt-3">
                    <span className="font-mono text-[11px] text-faint">Temp: {pr.temperature}</span>
                    <div className="flex items-center gap-1.5">
                      {caps.edit && !pr.isDefault && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() => postAction({ action: "set_default_preset", id: pr.id }, "Preset default diperbarui.")}
                        >
                          Set Default
                        </Button>
                      )}
                      {caps.edit && (
                        <Button type="button" variant="outline" size="sm" onClick={() => setEditPreset({ ...pr })}>
                          <Pencil className="size-3.5" /> Edit
                        </Button>
                      )}
                      {caps.delete && !pr.isSystem && (
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          disabled={busy}
                          onClick={async () => {
                            if (!(await confirmAction({ title: "Hapus Preset Prompt?", text: `Hapus preset "${pr.name}"?`, confirmText: "Ya, Hapus", danger: true }))) return;
                            await postAction({ action: "delete_preset", id: pr.id }, "Preset dihapus.");
                          }}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {subTab === "compare" && (
        <PresetComparePanel presets={presets} templates={templates} canRunLive={caps.edit} />
      )}

      {subTab === "simulator" && (
        <div className="flex flex-col gap-4 rounded-md border border-border bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-foreground">Simulasi Penghematan Token &amp; Guardrails</h2>
              <p className="text-xs text-faint">Uji langsung efek Pipeline Preset terhadap teks JD dan data JSON sebelum dipakai AI.</p>
            </div>
            <div className="flex items-center gap-2">
              <SearchableSelect
                className="w-64"
                value={simPresetId}
                onChange={setSimPresetId}
                searchPlaceholder="Cari preset..."
                options={presets.map((pr) => ({
                  value: pr.id,
                  label: pr.name,
                  badge: pr.isDefault ? "Default" : undefined,
                }))}
              />
              <Button type="button" size="sm" disabled={busy} onClick={handleSimulate}>
                <Sparkles className="size-3.5" /> Jalankan Simulasi
              </Button>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Contoh Job Description / Teks Panjang</label>
              <textarea
                rows={6}
                value={simText}
                onChange={(e) => setSimText(e.target.value)}
                className="w-full rounded-md border border-border bg-bg p-3 font-mono text-xs text-foreground"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Contoh Data JSON Terstruktur (TOON Test)</label>
              <textarea
                rows={6}
                value={simJson}
                onChange={(e) => setSimJson(e.target.value)}
                className="w-full rounded-md border border-border bg-bg p-3 font-mono text-xs text-foreground"
              />
            </div>
          </div>

          {simResult && (
            <div className="space-y-3 rounded-md border border-border bg-bg p-4">
              <div className="flex flex-wrap items-center gap-3">
                <Badge tone={simResult.guardrailBlocked ? "bad" : "good"}>
                  <ShieldCheck className="mr-1 size-3" />
                  {simResult.guardrailBlocked ? `Guardrails Blocked: ${simResult.guardrailReason}` : "Guardrails: Aman"}
                </Badge>
                <span className="font-mono text-xs text-foreground">
                  Raw: {simResult.rawTokens} tok &rarr; Optimized: {simResult.optimizedTokens} tok (Hemat {simResult.savedTokens} tok / {simResult.savedPercent}%)
                </span>
              </div>
              {simResult.toonPreview && (
                <div>
                  <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-faint">Hasil Serialisasi TOON</div>
                  <pre className="overflow-x-auto whitespace-pre-wrap rounded border border-border bg-surface p-2.5 font-mono text-xs text-foreground">
                    {simResult.toonPreview}
                  </pre>
                </div>
              )}
            </div>
          )}

          <div className="mt-2 border-t border-border pt-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Uji Anti-AI (SLOP), Sanitize &amp; Humanize Checker</h3>
                <p className="text-xs text-faint">Deteksi kata klise AI, em dash, placeholder tertinggal, serta bersihkan teks agar lebih natural.</p>
              </div>
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={handleSimulateHumanizer}>
                <ShieldCheck className="size-3.5" /> Cek Slop &amp; Sanitize
              </Button>
            </div>
            <textarea
              rows={4}
              value={slopSampleText}
              onChange={(e) => setSlopSampleText(e.target.value)}
              className="w-full rounded-md border border-border bg-bg p-3 font-mono text-xs text-foreground"
            />
            {slopResult && (
              <div className="mt-3 space-y-2 rounded-md border border-border bg-bg p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={slopResult.slopAfter.status === "clean" ? "good" : slopResult.slopAfter.status === "warn" ? "muted" : "bad"}>
                    Slop Score: {slopResult.slopBefore.slopScore} &rarr; {slopResult.slopAfter.slopScore}/100 ({slopResult.slopAfter.status})
                  </Badge>
                  <Badge tone={slopResult.slopAfter.emDashCount === 0 ? "good" : "bad"}>
                    Em/En Dash: {slopResult.slopAfter.emDashCount}
                  </Badge>
                  {slopResult.slopAfter.placeholderCount > 0 && (
                    <Badge tone="bad">Placeholder Tertinggal: {slopResult.slopAfter.placeholderCount}</Badge>
                  )}
                  {slopResult.slopAfter.sentenceUniformityWarning && (
                    <Badge tone="muted">Ritme Kalimat Terlalu Seragam</Badge>
                  )}
                </div>
                {slopResult.slopAfter.matchedPhrases.length > 0 && (
                  <div className="text-xs text-muted">
                    Frasa AI terdeteksi: <span className="font-mono text-foreground">{slopResult.slopAfter.matchedPhrases.join(", ")}</span>
                  </div>
                )}
                {slopResult.sanitizeChanges.length > 0 && (
                  <div className="text-xs text-faint">
                    Sanitize diterapkan: {slopResult.sanitizeChanges.join(" · ")}
                  </div>
                )}
                <pre className="overflow-x-auto whitespace-pre-wrap rounded border border-border bg-surface p-2.5 font-mono text-xs text-foreground">
                  {slopResult.text}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}

      <Modal isOpen={Boolean(editTemplate)} onClose={() => setEditTemplate(null)} labelledBy="tpl-modal-title" panelClassName="max-w-2xl">
        {editTemplate && (
          <form onSubmit={handleSaveTemplate} className="space-y-3">
            <h3 id="tpl-modal-title" className="text-base font-semibold text-foreground">
              {templates.some((t) => t.id === editTemplate.id) ? "Edit Master Prompt" : "Tambah Master Prompt"}
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Slot Fitur</label>
                <SearchableSelect
                  value={editTemplate.slot || "tailored_cv"}
                  searchPlaceholder="Cari slot fitur..."
                  options={slots.map((s) => ({
                    value: s.id,
                    label: s.label,
                    description: s.description,
                  }))}
                  onChange={(val) => setEditTemplate({ ...editTemplate, slot: val })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Preset Pipeline Default</label>
                <SearchableSelect
                  value={editTemplate.defaultPresetId || "balanced-recommended"}
                  searchPlaceholder="Cari preset..."
                  options={presets.map((p) => ({
                    value: p.id,
                    label: p.name,
                    badge: p.isDefault ? "Default" : undefined,
                  }))}
                  onChange={(val) => setEditTemplate({ ...editTemplate, defaultPresetId: val })}
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Nama Template</label>
              <Input
                required
                value={editTemplate.name || ""}
                onChange={(e) => setEditTemplate({ ...editTemplate, name: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Deskripsi Singkat</label>
              <Input
                value={editTemplate.description || ""}
                onChange={(e) => setEditTemplate({ ...editTemplate, description: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">System Prompt</label>
              <textarea
                required
                rows={4}
                value={editTemplate.systemPrompt || ""}
                onChange={(e) => setEditTemplate({ ...editTemplate, systemPrompt: e.target.value })}
                className="w-full rounded-md border border-border bg-surface p-2.5 font-mono text-xs text-foreground"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">User Prompt Template</label>
              <textarea
                rows={4}
                value={editTemplate.userPromptTemplate || ""}
                onChange={(e) => setEditTemplate({ ...editTemplate, userPromptTemplate: e.target.value })}
                className="w-full rounded-md border border-border bg-surface p-2.5 font-mono text-xs text-foreground"
              />
              <div className="mt-1 flex flex-wrap gap-1">
                {(slots.find((s) => s.id === editTemplate.slot)?.variables || []).map((v) => (
                  <span key={v} className="rounded border border-border bg-bg px-1.5 py-0.5 font-mono text-[10px] text-faint">
                    {v}
                  </span>
                ))}
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={Boolean(editTemplate.isDefault)}
                onChange={(e) => setEditTemplate({ ...editTemplate, isDefault: e.target.checked })}
              />
              Jadikan Default Universal untuk slot ini
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setEditTemplate(null)}>Batal</Button>
              <Button type="submit" disabled={busy}>Simpan Template</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal isOpen={Boolean(editPreset)} onClose={() => setEditPreset(null)} labelledBy="preset-modal-title" panelClassName="max-w-lg">
        {editPreset && (
          <form onSubmit={handleSavePreset} className="space-y-3">
            <h3 id="preset-modal-title" className="text-base font-semibold text-foreground">
              {presets.some((p) => p.id === editPreset.id) ? "Edit Pipeline Preset" : "Tambah Pipeline Preset"}
            </h3>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Nama Preset</label>
              <Input
                required
                value={editPreset.name || ""}
                onChange={(e) => setEditPreset({ ...editPreset, name: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Deskripsi</label>
              <Input
                value={editPreset.description || ""}
                onChange={(e) => setEditPreset({ ...editPreset, description: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Level H47 Optimizer</label>
                <SearchableSelect
                  value={editPreset.h47Level || "balanced"}
                  searchPlaceholder="Cari level..."
                  options={[
                    { value: "conservative", label: "conservative", description: "Pemadatan ringan, menjaga detail penuh" },
                    { value: "balanced", label: "balanced", description: "Seimbang antara hemat token dan konteks" },
                    { value: "aggressive", label: "aggressive", description: "Kompresi maksimal untuk konteks panjang" },
                  ]}
                  onChange={(val) => setEditPreset({ ...editPreset, h47Level: val as PipelinePreset["h47Level"] })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Max Tokens H47</label>
                <Input
                  type="number"
                  min={300}
                  max={8000}
                  value={editPreset.h47MaxTokens ?? 1800}
                  onChange={(e) => setEditPreset({ ...editPreset, h47MaxTokens: Number(e.target.value) || 1800 })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Zod Max Retry</label>
                <Input
                  type="number"
                  min={0}
                  max={3}
                  value={editPreset.maxRetries ?? 2}
                  onChange={(e) => setEditPreset({ ...editPreset, maxRetries: Number(e.target.value) || 0 })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Temperature (0 - 1)</label>
                <Input
                  type="number"
                  step="0.1"
                  min={0}
                  max={1}
                  value={editPreset.temperature ?? 0.2}
                  onChange={(e) => setEditPreset({ ...editPreset, temperature: Number(e.target.value) })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Mode Anti-Slop &amp; Humanize</label>
                <SearchableSelect
                  value={editPreset.humanizeMode || "sanitize_only"}
                  searchPlaceholder="Cari mode..."
                  options={[
                    { value: "off", label: "off", description: "Tanpa sanitize atau humanize" },
                    { value: "sanitize_only", label: "sanitize_only", description: "Bersihkan em dash, basa-basi, dan cek slop" },
                    { value: "auto_rewrite", label: "auto_rewrite", description: "Parafrase otomatis jika slop di atas threshold" },
                  ]}
                  onChange={(val) => setEditPreset({ ...editPreset, humanizeMode: val as PipelinePreset["humanizeMode"] })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Ambang Slop Score (0 - 100)</label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={editPreset.slopThreshold ?? 25}
                  onChange={(e) => setEditPreset({ ...editPreset, slopThreshold: Number(e.target.value) || 25 })}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2 border-t border-border pt-2 text-xs sm:grid-cols-2">
              <label className="flex items-center gap-2"><input type="checkbox" checked={Boolean(editPreset.enableGuardrails)} onChange={(e) => setEditPreset({ ...editPreset, enableGuardrails: e.target.checked })} /> Guardrails</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={Boolean(editPreset.enableToon)} onChange={(e) => setEditPreset({ ...editPreset, enableToon: e.target.checked })} /> TOON Serializer</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={Boolean(editPreset.enableH47)} onChange={(e) => setEditPreset({ ...editPreset, enableH47: e.target.checked })} /> H47 Optimizer</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={Boolean(editPreset.enableZodRetry)} onChange={(e) => setEditPreset({ ...editPreset, enableZodRetry: e.target.checked })} /> Zod Auto-Retry</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={Boolean(editPreset.enableGroundingCheck)} onChange={(e) => setEditPreset({ ...editPreset, enableGroundingCheck: e.target.checked })} /> Grounding Verifier</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={Boolean(editPreset.isDefault)} onChange={(e) => setEditPreset({ ...editPreset, isDefault: e.target.checked })} /> Default Preset</label>
            </div>
            {editPreset.sampleOutput?.excerpt && (
              <div className="space-y-1.5 border-t border-border pt-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-faint">Preview Hasil Nyata</div>
                <AnnotatedExcerpt
                  excerpt={editPreset.sampleOutput.excerpt}
                  annotations={editPreset.sampleOutput.annotations}
                />
              </div>
            )}
            <div className="flex flex-wrap justify-between gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                disabled={presetPreviewBusy}
                onClick={async () => {
                  setPresetPreviewBusy(true);
                  try {
                    const res = await fetch("/api/prompts/compare", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        mode: "preview",
                        presetId: editPreset.id || "",
                        presetOverride: editPreset,
                      }),
                    });
                    const d = await res.json();
                    if (res.ok && d?.preview) {
                      setEditPreset({
                        ...editPreset,
                        sampleOutput: {
                          summary: d.preview.summary,
                          excerpt: d.preview.excerpt,
                          annotations: d.preview.annotations,
                          generatedAt: d.preview.generatedAt,
                        },
                      });
                    } else {
                      setMsg({ text: d?.error || "Gagal membuat preview preset.", tone: "error" });
                    }
                  } catch {
                    setMsg({ text: "Gagal terhubung saat membuat preview.", tone: "error" });
                  } finally {
                    setPresetPreviewBusy(false);
                  }
                }}
              >
                {presetPreviewBusy ? "Membuat Preview..." : "Preview Hasil Nyata"}
              </Button>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => setEditPreset(null)}>Batal</Button>
                <Button type="submit" disabled={busy}>Simpan Preset</Button>
              </div>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
