"use client";

import { useEffect, useMemo, useState } from "react";
import type { PromptSlot } from "@/lib/ai-pipeline";
import { SearchableSelect } from "@/components/ui/searchable-select";

type PromptOptionItem = {
  id: string;
  slot: string;
  name: string;
  owner: string;
};

type PresetOptionItem = {
  id: string;
  name: string;
};

type PromptsCachePayload = {
  templates: PromptOptionItem[];
  presets: PresetOptionItem[];
};

let cachedPayloadPromise: Promise<PromptsCachePayload> | null = null;

export function invalidatePipelineCache() {
  cachedPayloadPromise = null;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("co-pipeline-changed"));
  }
}

function loadPromptOptions(force = false): Promise<PromptsCachePayload> {
  if (force || !cachedPayloadPromise) {
    cachedPayloadPromise = fetch("/api/prompts", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => ({
        templates: [
          ...(Array.isArray(d?.userTemplates) ? d.userTemplates : []),
          ...(Array.isArray(d?.masterTemplates) ? d.masterTemplates : []),
        ],
        presets: Array.isArray(d?.presets) ? d.presets : [],
      }))
      .catch(() => ({ templates: [], presets: [] }));
  }
  return cachedPayloadPromise;
}

export function readFeaturePipelineOverride(slot: PromptSlot): { presetId?: string; promptId?: string } {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(`career-ops:pipeline:${slot}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as { presetId?: string; promptId?: string };
    const out: { presetId?: string; promptId?: string } = {};
    if (typeof parsed.presetId === "string" && parsed.presetId.trim()) out.presetId = parsed.presetId.trim();
    if (typeof parsed.promptId === "string" && parsed.promptId.trim()) out.promptId = parsed.promptId.trim();
    return out;
  } catch {
    return {};
  }
}

export function PromptPipelinePicker({
  slot,
  compact = false,
  className = "",
}: {
  slot: PromptSlot;
  compact?: boolean;
  className?: string;
}) {
  const [data, setData] = useState<PromptsCachePayload>({ templates: [], presets: [] });
  const [presetId, setPresetId] = useState("");
  const [promptId, setPromptId] = useState("");

  useEffect(() => {
    loadPromptOptions().then(setData);
    const saved = readFeaturePipelineOverride(slot);
    setPresetId(saved.presetId || "");
    setPromptId(saved.promptId || "");
    const onChanged = () => {
      loadPromptOptions(true).then(setData);
    };
    window.addEventListener("co-pipeline-changed", onChanged);
    return () => window.removeEventListener("co-pipeline-changed", onChanged);
  }, [slot]);

  const persist = (nextPresetId: string, nextPromptId: string) => {
    try {
      if (!nextPresetId && !nextPromptId) {
        localStorage.removeItem(`career-ops:pipeline:${slot}`);
      } else {
        localStorage.setItem(
          `career-ops:pipeline:${slot}`,
          JSON.stringify({ presetId: nextPresetId || undefined, promptId: nextPromptId || undefined }),
        );
      }
    } catch {
    }
  };

  const slotTemplates = useMemo(
    () => data.templates.filter((t) => t.slot === slot),
    [data.templates, slot],
  );

  const presetOptions = useMemo(
    () => [
      { value: "", label: "Preset: Default", description: "Menggunakan preset bawaan dari menu /prompts" },
      ...data.presets.map((p) => ({ value: p.id, label: `Preset: ${p.name}` })),
    ],
    [data.presets],
  );

  const templateOptions = useMemo(
    () => [
      { value: "", label: "Prompt: Default", description: "Menggunakan template bawaan dari menu /prompts" },
      ...slotTemplates.map((t) => ({
        value: t.id,
        label: t.owner === "admin" ? t.name : `${t.name} (Pribadi)`,
      })),
    ],
    [slotTemplates],
  );

  if (data.presets.length === 0 && slotTemplates.length === 0) {
    return null;
  }

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      <div className={compact ? "w-44" : "w-52"}>
        <SearchableSelect
          options={presetOptions}
          value={presetId}
          onChange={(v) => {
            setPresetId(v);
            persist(v, promptId);
          }}
          placeholder="Preset: Default"
          searchPlaceholder="Cari preset..."
        />
      </div>
      <div className={compact ? "w-48" : "w-56"}>
        <SearchableSelect
          options={templateOptions}
          value={promptId}
          onChange={(v) => {
            setPromptId(v);
            persist(presetId, v);
          }}
          placeholder="Prompt: Default"
          searchPlaceholder="Cari prompt..."
        />
      </div>
    </div>
  );
}
