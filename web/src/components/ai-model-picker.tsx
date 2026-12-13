"use client";

import { useEffect, useState } from "react";

export type FeatureModelKey = "explore-ai" | "assistant" | "evaluate";

type ModelItem = {
  id?: string;
  provider: string;
  model: string;
  label?: string;
};

type ModelsPayload = {
  models: ModelItem[];
  defaultLabel: string;
};

let cachedModelsPromise: Promise<ModelsPayload> | null = null;

function loadModels(): Promise<ModelsPayload> {
  if (!cachedModelsPromise) {
    cachedModelsPromise = fetch("/api/models", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => ({
        models: Array.isArray(d?.models) ? d.models : [],
        defaultLabel: d?.defaultProvider && d?.defaultModel ? `${d.defaultProvider} / ${d.defaultModel}` : "",
      }))
      .catch(() => ({ models: [], defaultLabel: "" }));
  }
  return cachedModelsPromise;
}

export function readFeatureModelOverride(featureKey: FeatureModelKey): { aiProvider?: string; aiModel?: string } {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(`career-ops:model:${featureKey}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as { provider?: string; model?: string };
    const out: { aiProvider?: string; aiModel?: string } = {};
    if (typeof parsed.provider === "string" && parsed.provider.trim()) out.aiProvider = parsed.provider.trim();
    if (typeof parsed.model === "string" && parsed.model.trim()) out.aiModel = parsed.model.trim();
    return out;
  } catch {
    return {};
  }
}

export function AiModelPicker({
  featureKey,
  compact = false,
  className = "",
}: {
  featureKey: FeatureModelKey;
  compact?: boolean;
  className?: string;
}) {
  const [models, setModels] = useState<ModelItem[]>([]);
  const [defaultLabel, setDefaultLabel] = useState("");
  const [selected, setSelected] = useState("");

  useEffect(() => {
    let active = true;
    loadModels().then((data) => {
      if (!active) return;
      setModels(data.models);
      setDefaultLabel(data.defaultLabel);
    });
    const ov = readFeatureModelOverride(featureKey);
    if (ov.aiProvider && ov.aiModel) {
      setSelected(`${ov.aiProvider}::${ov.aiModel}`);
    }
    return () => {
      active = false;
    };
  }, [featureKey]);

  function onChange(value: string) {
    setSelected(value);
    try {
      if (!value) {
        localStorage.removeItem(`career-ops:model:${featureKey}`);
      } else {
        const [provider, ...rest] = value.split("::");
        localStorage.setItem(
          `career-ops:model:${featureKey}`,
          JSON.stringify({ provider, model: rest.join("::") }),
        );
      }
    } catch {
    }
  }

  return (
    <select
      value={selected}
      onChange={(e) => onChange(e.target.value)}
      aria-label={`Model AI (${featureKey})`}
      title="Pilih model AI khusus halaman ini"
      className={`rounded-md border border-border bg-background text-foreground outline-none focus:border-brand/50 ${
        compact ? "max-w-[180px] px-2 py-1 text-[11px]" : "px-2.5 py-1.5 text-xs"
      } ${className}`}
    >
      <option value="">Default ({defaultLabel || "Config"})</option>
      {models.map((m) => (
        <option key={m.id || `${m.provider}::${m.model}`} value={`${m.provider}::${m.model}`}>
          {m.label ? `${m.label} (${m.provider})` : `${m.provider} / ${m.model}`}
        </option>
      ))}
    </select>
  );
}
