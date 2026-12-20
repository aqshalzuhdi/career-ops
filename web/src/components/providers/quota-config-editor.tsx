"use client";

import { useState } from "react";
import { Loader2, Sparkles, TestTube2 } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";

export type QuotaMode = "none" | "openrouter_credits" | "openrouter_key" | "custom_endpoint" | "headers_only";
export type QuotaUnit = "USD" | "IDR" | "TOKENS" | "CREDITS";

export type QuotaConfigValue = {
  enabled: boolean;
  mode: QuotaMode;
  url?: string;
  method?: "GET" | "POST";
  authHeader?: string;
  authPrefix?: string;
  timeoutMs?: number;
  mapping?: {
    totalPath?: string;
    usedPath?: string;
    remainingPath?: string;
    resetAtPath?: string;
    unit?: QuotaUnit;
  };
};

type DetectedField = {
  path: string;
  value: string;
  type: "number" | "string" | "boolean";
};

interface QuotaConfigEditorProps {
  value: QuotaConfigValue | undefined;
  onChange: (next: QuotaConfigValue) => void;
  testEndpoint: string;
  envKey?: string;
  inlineApiKey?: string;
  canTest?: boolean;
  disabled?: boolean;
}

const DEFAULT_CFG: QuotaConfigValue = {
  enabled: false,
  mode: "none",
  url: "",
  method: "GET",
  authHeader: "Authorization",
  authPrefix: "Bearer ",
  timeoutMs: 4000,
  mapping: {
    totalPath: "",
    usedPath: "",
    remainingPath: "",
    resetAtPath: "",
    unit: "USD",
  },
};

export function QuotaConfigEditor({
  value,
  onChange,
  testEndpoint,
  envKey,
  inlineApiKey,
  canTest = true,
  disabled = false,
}: QuotaConfigEditorProps) {
  const cfg: QuotaConfigValue = {
    ...DEFAULT_CFG,
    ...(value || {}),
    mapping: {
      ...DEFAULT_CFG.mapping,
      ...(value?.mapping || {}),
    },
  };

  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState("");
  const [fields, setFields] = useState<DetectedField[]>([]);
  const [sampleJson, setSampleJson] = useState<unknown>(null);

  function update(patch: Partial<QuotaConfigValue>) {
    onChange({ ...cfg, ...patch });
  }

  function updateMapping(patch: NonNullable<QuotaConfigValue["mapping"]>) {
    onChange({ ...cfg, mapping: { ...(cfg.mapping || {}), ...patch } });
  }

  function applyOpenRouterPreset() {
    onChange({
      enabled: true,
      mode: "openrouter_key",
      url: "https://openrouter.ai/api/v1/key",
      method: "GET",
      authHeader: "Authorization",
      authPrefix: "Bearer ",
      timeoutMs: 3000,
      mapping: {
        totalPath: "data.limit",
        usedPath: "data.usage",
        remainingPath: "data.limit_remaining",
        resetAtPath: "data.limit_reset",
        unit: "USD",
      },
    });
  }

  async function handleTest() {
    if (!cfg.url?.trim()) {
      setTestError("Isi URL endpoint quota terlebih dahulu.");
      return;
    }
    setTesting(true);
    setTestError("");
    try {
      const res = await fetch(testEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: cfg.url.trim(),
          method: cfg.method || "GET",
          authHeader: cfg.authHeader || "Authorization",
          authPrefix: cfg.authPrefix ?? "Bearer ",
          timeoutMs: cfg.timeoutMs || 4000,
          envKey: envKey || "",
          apiKey: inlineApiKey || "",
        }),
      });
      const d = await res.json().catch(() => ({}));
      setFields(Array.isArray(d.fields) ? d.fields : []);
      setSampleJson(d.sampleJson ?? null);
      if (!res.ok || !d.ok) {
        setTestError(d.error || `Gagal tes endpoint (HTTP ${res.status}).`);
      }
    } catch {
      setTestError("Gagal terhubung ke server saat menguji endpoint quota.");
    } finally {
      setTesting(false);
    }
  }

  const fieldOptions = fields.map((f) => ({
    value: f.path,
    label: f.path,
    description: `Nilai: ${f.value}`,
    badge: f.type,
  }));

  return (
    <div className="space-y-3 rounded-md border border-border bg-bg p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-semibold text-foreground">Konfigurasi Cek Quota / Usage (Opsional)</div>
          <p className="text-[11px] text-faint">Atur endpoint cek saldo &amp; pilih field JSON langsung dari hasil tes.</p>
        </div>
        <div className="flex items-center gap-1.5">
          {!disabled && (
            <Button type="button" variant="outline" size="sm" onClick={applyOpenRouterPreset}>
              <Sparkles className="size-3" /> Preset OpenRouter
            </Button>
          )}
          <Badge variant="outline">{cfg.mode}</Badge>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-[11px] font-medium text-muted">Mode Quota</label>
          <select
            disabled={disabled}
            value={cfg.mode}
            onChange={(e) => {
              const mode = e.target.value as QuotaMode;
              update({ mode, enabled: mode !== "none" });
            }}
            className="w-full rounded-md border border-border bg-surface px-2.5 py-2 text-xs text-foreground"
          >
            <option value="none">Tidak Aktif (Fallback Ledger)</option>
            <option value="openrouter_key">OpenRouter (/api/v1/key)</option>
            <option value="openrouter_credits">OpenRouter (/api/v1/credits)</option>
            <option value="headers_only">Header Rate-Limit (OpenAI / Anthropic)</option>
            <option value="custom_endpoint">Custom Endpoint JSON</option>
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-medium text-muted">Satuan (Unit)</label>
          <select
            disabled={disabled || cfg.mode === "none"}
            value={cfg.mapping?.unit || "USD"}
            onChange={(e) => updateMapping({ unit: e.target.value as QuotaUnit })}
            className="w-full rounded-md border border-border bg-surface px-2.5 py-2 text-xs text-foreground"
          >
            <option value="USD">USD</option>
            <option value="IDR">IDR</option>
            <option value="TOKENS">TOKENS</option>
            <option value="CREDITS">CREDITS</option>
          </select>
        </div>
      </div>

      {(cfg.mode === "custom_endpoint" || cfg.mode === "openrouter_key" || cfg.mode === "openrouter_credits") && (
        <div className="space-y-3 border-t border-border pt-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] font-medium text-muted">URL Endpoint Quota</label>
              <Input
                type="url"
                disabled={disabled}
                placeholder="https://api.provider.com/v1/credits"
                value={cfg.url || ""}
                onChange={(e) => update({ url: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-muted">Method</label>
              <select
                disabled={disabled}
                value={cfg.method || "GET"}
                onChange={(e) => update({ method: e.target.value === "POST" ? "POST" : "GET" })}
                className="w-full rounded-md border border-border bg-surface px-2.5 py-2 text-xs text-foreground"
              >
                <option value="GET">GET</option>
                <option value="POST">POST</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-muted">Auth Header</label>
              <Input
                type="text"
                disabled={disabled}
                placeholder="Authorization"
                value={cfg.authHeader || "Authorization"}
                onChange={(e) => update({ authHeader: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-muted">Auth Prefix</label>
              <Input
                type="text"
                disabled={disabled}
                placeholder="Bearer "
                value={cfg.authPrefix ?? "Bearer "}
                onChange={(e) => update({ authPrefix: e.target.value })}
              />
            </div>
          </div>

          {canTest && !disabled && (
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={handleTest} disabled={testing}>
                {testing ? <Loader2 className="size-3.5 animate-spin" /> : <TestTube2 className="size-3.5" />}
                {testing ? "Menguji..." : "Test & Deteksi Field JSON"}
              </Button>
              {fields.length > 0 && <Badge tone="good">{fields.length} field terdeteksi</Badge>}
            </div>
          )}

          {testError && <p className="text-[11px] text-bad">{testError}</p>}

          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                { key: "totalPath", label: "Total / Limit Path", placeholder: "data.total_credits" },
                { key: "usedPath", label: "Used Path", placeholder: "data.total_usage" },
                { key: "remainingPath", label: "Remaining Path", placeholder: "data.limit_remaining" },
                { key: "resetAtPath", label: "Reset At Path (Opsional)", placeholder: "data.limit_reset" },
              ] as const
            ).map((f) => (
              <div key={f.key} className="space-y-1">
                <label className="block text-[11px] font-medium text-muted">{f.label}</label>
                {fieldOptions.length > 0 && (
                  <SearchableSelect
                    value={cfg.mapping?.[f.key] || ""}
                    disabled={disabled}
                    onChange={(val) => updateMapping({ [f.key]: val })}
                    options={fieldOptions}
                    placeholder="Pilih dari hasil tes JSON..."
                    searchPlaceholder="Cari key JSON..."
                  />
                )}
                <Input
                  type="text"
                  disabled={disabled}
                  placeholder={f.placeholder}
                  value={cfg.mapping?.[f.key] || ""}
                  onChange={(e) => updateMapping({ [f.key]: e.target.value })}
                />
              </div>
            ))}
          </div>

          {sampleJson !== null && (
            <details className="rounded border border-border bg-surface p-2 text-[11px]">
              <summary className="cursor-pointer font-medium text-muted hover:text-foreground">
                Lihat Sample JSON Response
              </summary>
              <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[10px] text-faint">
                {JSON.stringify(sampleJson, null, 2)}
              </pre>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
