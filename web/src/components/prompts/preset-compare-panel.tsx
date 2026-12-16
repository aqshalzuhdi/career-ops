"use client";

import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SearchableSelect } from "@/components/ui/searchable-select";

export type AnnotationCategory = "fact" | "keyword" | "tone" | "concise";

export interface SampleAnnotation {
  phrase: string;
  category: AnnotationCategory;
  reason: string;
}

export interface SampleOutputData {
  summary: string;
  excerpt: string;
  annotations?: SampleAnnotation[];
  generatedAt?: string;
}

export interface ComparePresetItem {
  id: string;
  name: string;
  description: string;
  enableGuardrails: boolean;
  enableToon: boolean;
  enableH47: boolean;
  h47Level: string;
  enableZodRetry: boolean;
  maxRetries: number;
  enableGroundingCheck: boolean;
  temperature: number;
  humanizeMode?: string;
  sampleOutput?: SampleOutputData;
}

export interface CompareTemplateItem {
  id: string;
  slot: string;
  name: string;
}

type LiveSideResult = {
  presetId: string;
  presetName: string;
  summary: string;
  excerpt: string;
  annotations: SampleAnnotation[];
  generatedAt: string;
  metrics: {
    rawTokens: number;
    optimizedTokens: number;
    savedTokens: number;
    savedPercent: number;
    slopScore: number;
    groundingScore: number;
  };
};

const CATEGORY_META: Record<
  AnnotationCategory,
  { label: string; highlightClass: string; badgeClass: string }
> = {
  fact: {
    label: "Fakta CV",
    highlightClass:
      "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border-b-2 border-emerald-500/70 px-1 rounded-sm cursor-pointer",
    badgeClass: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
  },
  keyword: {
    label: "Keyword JD",
    highlightClass:
      "bg-sky-500/15 text-sky-800 dark:text-sky-200 border-b-2 border-sky-500/70 px-1 rounded-sm cursor-pointer",
    badgeClass: "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30",
  },
  tone: {
    label: "Gaya Bahasa",
    highlightClass:
      "bg-amber-500/15 text-amber-800 dark:text-amber-200 border-b-2 border-amber-500/70 px-1 rounded-sm cursor-pointer",
    badgeClass: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
  },
  concise: {
    label: "Ringkas",
    highlightClass:
      "bg-violet-500/15 text-violet-800 dark:text-violet-200 border-b-2 border-violet-500/70 px-1 rounded-sm cursor-pointer",
    badgeClass: "bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/30",
  },
};

export function AnnotatedExcerpt({
  excerpt,
  annotations = [],
}: {
  excerpt: string;
  annotations?: SampleAnnotation[];
}) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  const segments = useMemo(() => {
    const text = String(excerpt || "");
    if (!text || !annotations.length) return [{ text, annIdx: -1 }];

    const lower = text.toLowerCase();
    const matches: Array<{ start: number; end: number; annIdx: number }> = [];

    annotations.forEach((ann, idx) => {
      const phrase = String(ann.phrase || "").trim();
      if (!phrase) return;
      const pos = lower.indexOf(phrase.toLowerCase());
      if (pos === -1) return;
      const end = pos + phrase.length;
      const overlaps = matches.some((m) => pos < m.end && end > m.start);
      if (!overlaps) {
        matches.push({ start: pos, end, annIdx: idx });
      }
    });

    matches.sort((a, b) => a.start - b.start);
    const out: Array<{ text: string; annIdx: number }> = [];
    let cursor = 0;
    for (const m of matches) {
      if (m.start > cursor) {
        out.push({ text: text.slice(cursor, m.start), annIdx: -1 });
      }
      out.push({ text: text.slice(m.start, m.end), annIdx: m.annIdx });
      cursor = m.end;
    }
    if (cursor < text.length) {
      out.push({ text: text.slice(cursor), annIdx: -1 });
    }
    return out;
  }, [excerpt, annotations]);

  return (
    <div className="space-y-2.5">
      <div className="rounded-md border border-border bg-bg-elevated/70 p-3 text-[13px] leading-relaxed text-foreground">
        {segments.map((seg, i) => {
          if (seg.annIdx < 0) return <span key={i}>{seg.text}</span>;
          const ann = annotations[seg.annIdx];
          const meta = CATEGORY_META[ann.category] || CATEGORY_META.fact;
          const isFocused = activeIdx === seg.annIdx;
          return (
            <mark
              key={i}
              title={ann.reason}
              onClick={() => setActiveIdx(isFocused ? null : seg.annIdx)}
              onMouseEnter={() => setActiveIdx(seg.annIdx)}
              className={`${meta.highlightClass} ${isFocused ? "ring-1 ring-foreground/40" : ""}`}
            >
              {seg.text}
            </mark>
          );
        })}
      </div>

      {annotations.length > 0 && (
        <div className="space-y-1.5">
          {annotations.map((ann, idx) => {
            const meta = CATEGORY_META[ann.category] || CATEGORY_META.fact;
            const isFocused = activeIdx === idx;
            return (
              <div
                key={idx}
                onMouseEnter={() => setActiveIdx(idx)}
                className={`flex items-start gap-2 rounded-md border px-2.5 py-1.5 text-xs transition-colors ${
                  isFocused ? "border-accent/50 bg-accent/5" : "border-border/70 bg-bg-card"
                }`}
              >
                <span className={`mt-0.5 shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium ${meta.badgeClass}`}>
                  {meta.label}
                </span>
                <div className="min-w-0">
                  <span className="font-medium text-foreground">&ldquo;{ann.phrase}&rdquo;</span>
                  <span className="text-muted"> : {ann.reason}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function PresetComparePanel({
  presets,
  templates = [],
  canRunLive = true,
}: {
  presets: ComparePresetItem[];
  templates?: CompareTemplateItem[];
  canRunLive?: boolean;
}) {
  const [presetAId, setPresetAId] = useState<string>(() => presets[0]?.id || "");
  const [presetBId, setPresetBId] = useState<string>(() => presets[4]?.id || presets[1]?.id || presets[0]?.id || "");
  const [templateId, setTemplateId] = useState<string>("");
  const [showCustomInput, setShowCustomInput] = useState(false);
  const [sampleCv, setSampleCv] = useState("");
  const [sampleJd, setSampleJd] = useState("");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [liveResult, setLiveResult] = useState<{ left: LiveSideResult; right: LiveSideResult } | null>(null);

  const presetA = presets.find((p) => p.id === presetAId) || presets[0];
  const presetB = presets.find((p) => p.id === presetBId) || presets[1] || presets[0];

  async function handleRunLiveCompare() {
    if (!presetA || !presetB) return;
    setRunning(true);
    setError(null);
    try {
      const res = await fetch("/api/prompts/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "compare",
          presetAId: presetA.id,
          presetBId: presetB.id,
          ...(templateId ? { templateId } : {}),
          ...(sampleCv.trim() ? { sampleCv: sampleCv.trim() } : {}),
          ...(sampleJd.trim() ? { sampleJd: sampleJd.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Gagal menjalankan perbandingan preset.");
      } else if (data?.left && data?.right) {
        setLiveResult({ left: data.left, right: data.right });
      }
    } catch {
      setError("Koneksi ke server gagal saat menjalankan perbandingan.");
    } finally {
      setRunning(false);
    }
  }

  function renderSideCard(
    label: string,
    preset: ComparePresetItem | undefined,
    liveSide: LiveSideResult | undefined,
  ) {
    if (!preset) return null;
    const excerpt = liveSide?.excerpt || preset.sampleOutput?.excerpt || "";
    const summary = liveSide?.summary || preset.sampleOutput?.summary || preset.description;
    const annotations = liveSide?.annotations || preset.sampleOutput?.annotations || [];

    return (
      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-faint">{label}</div>
            <h3 className="text-sm font-semibold text-foreground">{preset.name}</h3>
            <p className="mt-0.5 text-xs text-muted">{summary}</p>
          </div>
          {liveSide && <Badge tone="good">Live AI</Badge>}
        </div>

        <div className="flex flex-wrap gap-1.5">
          <Badge tone="muted">Kreativitas: {preset.temperature}</Badge>
          {preset.enableH47 ? (
            <Badge tone="good">Hemat Token ({preset.h47Level})</Badge>
          ) : (
            <Badge tone="muted">Konteks Penuh (Tanpa Potong)</Badge>
          )}
          {preset.enableGroundingCheck && <Badge tone="good">Cek Anti-Ngarang</Badge>}
          {preset.humanizeMode === "auto_rewrite" && <Badge tone="good">Auto-Rewrite Natural</Badge>}
          {preset.humanizeMode === "off" && <Badge tone="warn">Tanpa Filter Klise</Badge>}
        </div>

        {liveSide && (
          <div className="grid grid-cols-3 gap-2 rounded-md border border-border bg-bg-elevated p-2 text-center text-xs">
            <div>
              <div className="text-[10px] text-faint">Hemat Token</div>
              <div className="font-mono font-semibold text-foreground">{liveSide.metrics.savedPercent}%</div>
            </div>
            <div>
              <div className="text-[10px] text-faint">Akurasi Fakta</div>
              <div className="font-mono font-semibold text-foreground">{liveSide.metrics.groundingScore}%</div>
            </div>
            <div>
              <div className="text-[10px] text-faint">Skor Klise AI</div>
              <div className="font-mono font-semibold text-foreground">{liveSide.metrics.slopScore}/100</div>
            </div>
          </div>
        )}

        <div>
          <div className="mb-1.5 text-[11px] font-medium text-muted">
            {liveSide ? "Hasil Uji Langsung & Marking Alasan:" : "Contoh Hasil Nyata & Marking Alasan:"}
          </div>
          {excerpt ? (
            <AnnotatedExcerpt excerpt={excerpt} annotations={annotations} />
          ) : (
            <div className="rounded-md border border-dashed border-border p-3 text-xs text-faint">
              Belum ada contoh hasil. Klik &ldquo;Uji Kedua Preset (Live AI)&rdquo; di atas untuk melihat contohnya.
            </div>
          )}
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Bandingkan Preset (A vs B)</h2>
            <p className="text-xs text-muted">
              Pilih dua preset untuk melihat perbedaan contoh tulisan beserta alasan kenapa kata/kalimat tertentu dipilih.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="rounded border px-1.5 py-0.5 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30">
              Fakta CV
            </span>
            <span className="rounded border px-1.5 py-0.5 bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30">
              Keyword JD
            </span>
            <span className="rounded border px-1.5 py-0.5 bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30">
              Gaya Bahasa
            </span>
            <span className="rounded border px-1.5 py-0.5 bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/30">
              Ringkas
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted">Preset Kiri (A)</label>
            <SearchableSelect
              value={presetA?.id || ""}
              options={presets.map((p) => ({ value: p.id, label: p.name }))}
              onChange={(val) => {
                setPresetAId(val);
                setLiveResult(null);
              }}
              placeholder="Pilih Preset A"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted">Preset Kanan (B)</label>
            <SearchableSelect
              value={presetB?.id || ""}
              options={presets.map((p) => ({ value: p.id, label: p.name }))}
              onChange={(val) => {
                setPresetBId(val);
                setLiveResult(null);
              }}
              placeholder="Pilih Preset B"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted">Gaya Prompt (Opsional untuk Uji Live)</label>
            <SearchableSelect
              value={templateId}
              options={[
                { value: "", label: "Default Sistem" },
                ...templates.map((t) => ({ value: t.id, label: `${t.name} (${t.slot})` })),
              ]}
              onChange={setTemplateId}
              placeholder="Default Sistem"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={() => setShowCustomInput((v) => !v)}
            className="text-xs font-medium text-accent hover:underline"
          >
            {showCustomInput ? "Sembunyikan teks sampel custom" : "Pakai teks CV / lowongan sendiri untuk uji live"}
          </button>

          {canRunLive && (
            <Button size="sm" onClick={handleRunLiveCompare} disabled={running || !presetA || !presetB}>
              {running ? "Sedang Menguji A vs B..." : "Uji Kedua Preset (Live AI)"}
            </Button>
          )}
        </div>

        {showCustomInput && (
          <div className="grid grid-cols-1 gap-3 pt-1 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Cuplikan CV (Opsional)</label>
              <textarea
                rows={4}
                value={sampleCv}
                onChange={(e) => setSampleCv(e.target.value)}
                placeholder="Kosongkan untuk memakai contoh CV standar..."
                className="w-full rounded-md border border-border bg-bg-elevated px-2.5 py-2 text-xs text-foreground"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Cuplikan Lowongan / JD (Opsional)</label>
              <textarea
                rows={4}
                value={sampleJd}
                onChange={(e) => setSampleJd(e.target.value)}
                placeholder="Kosongkan untuk memakai contoh lowongan standar..."
                className="w-full rounded-md border border-border bg-bg-elevated px-2.5 py-2 text-xs text-foreground"
              />
            </div>
          </div>
        )}

        {error && <div className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-500">{error}</div>}
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {renderSideCard("Preset Kiri (A)", presetA, liveResult?.left)}
        {renderSideCard("Preset Kanan (B)", presetB, liveResult?.right)}
      </div>
    </div>
  );
}
