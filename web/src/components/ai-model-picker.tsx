"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "@/components/icons";

export type FeatureModelKey = "explore-ai" | "assistant" | "evaluate" | "portals-scan" | "application-kit" | "cv-ingest" | "cv-rewrite";

export type ModelItem = {
  id?: string;
  provider: string;
  model: string;
  label?: string;
  source?: "personal" | "detected" | "admin";
};

type ModelsPayload = {
  models: ModelItem[];
  defaultLabel: string;
};

let cachedModelsPromise: Promise<ModelsPayload> | null = null;

export function invalidateModelsCache() {
  cachedModelsPromise = null;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("co-models-changed"));
  }
}

function loadModels(force = false): Promise<ModelsPayload> {
  if (force || !cachedModelsPromise) {
    cachedModelsPromise = fetch(force ? "/api/models?refresh=1" : "/api/models", { cache: "no-store" })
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

function sourceBadge(source?: "personal" | "detected" | "admin"): string | null {
  if (source === "personal") return "Pribadi";
  if (source === "detected") return "API";
  if (source === "admin") return "Admin";
  return null;
}

export function SearchableModelSelect({
  models,
  value,
  onChange,
  defaultOptionLabel = "Default",
  compact = false,
  dropUp = false,
  className = "",
  ariaLabel = "Pilih model AI",
}: {
  models: ModelItem[];
  value: string;
  onChange: (next: string) => void;
  defaultOptionLabel?: string;
  compact?: boolean;
  dropUp?: boolean;
  className?: string;
  ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    setTimeout(() => inputRef.current?.focus(), 0);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return models;
    return models.filter((m) => {
      const hay = `${m.provider} ${m.model} ${m.label || ""} ${m.source || ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [models, query]);

  const selectedItem = useMemo(
    () => models.find((m) => `${m.provider}::${m.model}` === value),
    [models, value],
  );

  const displayText = selectedItem
    ? selectedItem.label && selectedItem.label !== selectedItem.model
      ? `${selectedItem.label} (${selectedItem.provider})`
      : `${selectedItem.provider} / ${selectedItem.model}`
    : value
      ? value.replace("::", " / ")
      : defaultOptionLabel;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={ariaLabel}
        title={displayText}
        className={`flex items-center justify-between gap-1.5 rounded-md border border-border bg-background text-left text-foreground outline-none transition-colors hover:bg-surface-hover focus:border-brand/50 ${
          compact ? "w-full max-w-[210px] px-2 py-1 text-[11px]" : "w-full px-3 py-2 text-xs"
        }`}
      >
        <span className="truncate">{displayText}</span>
        <ChevronDown className="size-3.5 shrink-0 text-muted" />
      </button>

      {open && (
        <div
          className={`absolute z-50 rounded-md border border-border bg-surface ${
            dropUp ? "bottom-full mb-1" : "mt-1"
          } ${
            compact ? "right-0 w-72 max-w-[calc(100vw-2rem)]" : "left-0 w-full min-w-0 sm:min-w-[280px] max-w-[calc(100vw-2rem)]"
          }`}
        >
          <div className="flex items-center gap-1.5 border-b border-border px-2.5 py-2">
            <Search className="size-3.5 shrink-0 text-muted" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari model atau provider..."
              className="w-full bg-transparent text-xs text-foreground outline-none placeholder:text-faint"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="text-muted hover:text-foreground"
                aria-label="Hapus pencarian"
              >
                <X className="size-3" />
              </button>
            )}
          </div>

          <div className="max-h-64 overflow-y-auto p-1">
            <button
              type="button"
              onClick={() => {
                onChange("");
                setOpen(false);
                setQuery("");
              }}
              className={`flex w-full items-center justify-between gap-2 rounded px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-surface-hover ${
                value === "" ? "bg-brand-soft text-brand-text" : "text-foreground"
              }`}
            >
              <span className="truncate">{defaultOptionLabel}</span>
              {value === "" && <Check className="size-3.5 shrink-0" />}
            </button>

            {filtered.length === 0 ? (
              <div className="px-2.5 py-3 text-center text-[11px] text-faint">
                Model tidak ditemukan.
              </div>
            ) : (
              filtered.map((m) => {
                const itemVal = `${m.provider}::${m.model}`;
                const active = value === itemVal;
                const badge = sourceBadge(m.source);
                return (
                  <button
                    key={m.id || itemVal}
                    type="button"
                    onClick={() => {
                      onChange(itemVal);
                      setOpen(false);
                      setQuery("");
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-surface-hover ${
                      active ? "bg-brand-soft text-brand-text" : "text-foreground"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">
                        {m.label || m.model}
                      </div>
                      <div className="truncate font-mono text-[10px] text-faint">
                        {m.provider} / {m.model}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {badge && (
                        <span className="rounded border border-border px-1.5 py-0.5 text-[10px] text-muted">
                          {badge}
                        </span>
                      )}
                      {active && <Check className="size-3.5 text-brand-text" />}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function AiModelPicker({
  featureKey,
  compact = false,
  dropUp = false,
  className = "",
}: {
  featureKey: FeatureModelKey;
  compact?: boolean;
  dropUp?: boolean;
  className?: string;
}) {
  const [models, setModels] = useState<ModelItem[]>([]);
  const [defaultLabel, setDefaultLabel] = useState("");
  const [selected, setSelected] = useState("");

  useEffect(() => {
    let active = true;
    const refresh = () => {
      loadModels().then((data) => {
        if (!active) return;
        setModels(data.models);
        setDefaultLabel(data.defaultLabel);
      });
    };
    refresh();
    const ov = readFeatureModelOverride(featureKey);
    if (ov.aiProvider && ov.aiModel) {
      setSelected(`${ov.aiProvider}::${ov.aiModel}`);
    }
    const onChanged = () => {
      cachedModelsPromise = null;
      refresh();
    };
    const onOverrideChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ featureKey?: string; value?: string }>).detail;
      if (detail?.featureKey === featureKey && typeof detail.value === "string") {
        setSelected(detail.value);
      }
    };
    window.addEventListener("co-models-changed", onChanged);
    window.addEventListener("co-model-override-changed", onOverrideChanged);
    return () => {
      active = false;
      window.removeEventListener("co-models-changed", onChanged);
      window.removeEventListener("co-model-override-changed", onOverrideChanged);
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
      window.dispatchEvent(new CustomEvent("co-model-override-changed", { detail: { featureKey, value } }));
    } catch {
    }
  }

  return (
    <SearchableModelSelect
      models={models}
      value={selected}
      onChange={onChange}
      defaultOptionLabel={`Default (${defaultLabel || "Config"})`}
      compact={compact}
      dropUp={dropUp}
      className={className}
      ariaLabel={`Model AI (${featureKey})`}
    />
  );
}
