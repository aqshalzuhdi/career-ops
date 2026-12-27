"use client";

import { formatDateTimeDisplay } from "@/lib/datetime-format";
import { useEffect, useState } from "react";
import { Loader2, RefreshCw, ShieldCheck, Save } from "@/components/icons";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type CategoryKey =
  | "rate_limit"
  | "transient_network"
  | "truncated_envelope"
  | "malformed_output"
  | "context_length"
  | "model_unavailable";

type SelfHealConfig = {
  enabled: boolean;
  maxAttempts: number;
  baseBackoffMs: number;
  fallbackModel: string;
  categories: Record<CategoryKey, boolean>;
  updatedAt: string | null;
  updatedBy: string | null;
};

const CATEGORY_LABELS: Array<{ key: CategoryKey; title: string; desc: string }> = [
  {
    key: "truncated_envelope",
    title: "Truncated Envelope (<<report-md>> / <<cv-json>>)",
    desc: "Otomatis meminta AI melanjutkan output hingga tag penutup muncul utuh.",
  },
  {
    key: "rate_limit",
    title: "Rate Limit (HTTP 429)",
    desc: "Menunggu backoff eksponensial lalu mengulang request AI.",
  },
  {
    key: "transient_network",
    title: "Timeout / Jaringan / 502-503-504",
    desc: "Mengulang request saat koneksi atau upstream AI terputus sementara.",
  },
  {
    key: "malformed_output",
    title: "Malformed JSON / Output",
    desc: "Meminta AI memperbaiki format output agar bisa diparsing sistem.",
  },
  {
    key: "context_length",
    title: "Context Length Exceeded",
    desc: "Memangkas konteks yang terlalu panjang lalu mengulang request.",
  },
  {
    key: "model_unavailable",
    title: "Model 404 / Deprecated",
    desc: "Beralih ke fallback model jika model utama tidak tersedia.",
  },
];

export type MasterModelOption = {
  id: string;
  provider: string;
  model: string;
  active: boolean;
};

export function SelfHealPanel({
  canRead,
  canUpdate,
  availableModels = [],
  defaultModel = "",
}: {
  canRead: boolean;
  canUpdate: boolean;
  availableModels?: MasterModelOption[];
  defaultModel?: string;
}) {
  const [config, setConfig] = useState<SelfHealConfig | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ text: string; tone: "ok" | "error" } | null>(null);

  async function loadConfig() {
    if (!canRead) return;
    setLoading(true);
    setMsg(null);
    try {
      const r = await fetch("/api/admin/self-heal", { cache: "no-store" });
      if (!r.ok) {
        setMsg({ text: "Gagal memuat konfigurasi AI Self-Healing.", tone: "error" });
        return;
      }
      const d = (await r.json()) as { config: SelfHealConfig };
      setConfig(d.config);
    } catch {
      setMsg({ text: "Koneksi gagal saat memuat konfigurasi AI Self-Healing.", tone: "error" });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadConfig();
  }, [canRead]);

  async function handleSave() {
    if (!config || !canUpdate) return;
    setSaving(true);
    setMsg(null);
    try {
      const r = await fetch("/api/admin/self-heal", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(config),
      });
      const d = (await r.json().catch(() => ({}))) as { config?: SelfHealConfig; error?: string };
      if (!r.ok || !d.config) {
        setMsg({ text: d.error || "Gagal menyimpan konfigurasi AI Self-Healing.", tone: "error" });
        return;
      }
      setConfig(d.config);
      setMsg({ text: "Konfigurasi AI Self-Healing berhasil disimpan.", tone: "ok" });
    } catch {
      setMsg({ text: "Gagal menghubungi server saat menyimpan konfigurasi.", tone: "error" });
    } finally {
      setSaving(false);
    }
  }

  if (!canRead) return null;

  return (
    <section className="rounded-md border border-border bg-surface p-4 flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-muted-foreground" />
            <h3 className="text-sm font-semibold text-foreground">Pemulihan Otomatis AI</h3>
          </div>
          <p className="text-xs text-muted-foreground">
            Mengatur batas percobaan ulang dan tindakan pemulihan otomatis saat proses AI mengalami error.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => void loadConfig()} disabled={loading}>
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Muat Ulang
          </Button>
          {canUpdate && (
            <Button type="button" size="sm" onClick={() => void handleSave()} disabled={saving || !config}>
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              Simpan
            </Button>
          )}
        </div>
      </div>

      {msg && (
        <Alert variant={msg.tone === "error" ? "destructive" : "default"}>
          <AlertDescription>{msg.text}</AlertDescription>
        </Alert>
      )}

      {loading && !config ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground py-2">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Memuat konfigurasi...
        </div>
      ) : config ? (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
            <label className="flex items-center justify-between gap-2 rounded-md border border-border bg-background px-3 py-2.5 text-xs">
              <span className="font-medium text-foreground">Aktifkan Self-Healing</span>
              <input
                type="checkbox"
                checked={config.enabled}
                disabled={!canUpdate}
                onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
                className="h-4 w-4 accent-foreground"
              />
            </label>

            <div className="flex flex-col gap-1 rounded-md border border-border bg-background px-3 py-2">
              <label className="text-[11px] text-muted-foreground">
                Rem Pengaman Retry (0 - 5)
              </label>
              <Input
                type="number"
                min={0}
                max={5}
                value={config.maxAttempts}
                disabled={!canUpdate}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    maxAttempts: Math.max(0, Math.min(5, Number(e.target.value) || 0)),
                  })
                }
                className="h-8 text-xs tabular-nums"
              />
              <span className="text-[10px] text-muted-foreground tabular-nums">
                Total eksekusi maks: {config.maxAttempts + 1}x
              </span>
            </div>

            <div className="flex flex-col gap-1 rounded-md border border-border bg-background px-3 py-2">
              <label className="text-[11px] text-muted-foreground">
                Backoff Awal (ms)
              </label>
              <Input
                type="number"
                min={200}
                max={15000}
                step={100}
                value={config.baseBackoffMs}
                disabled={!canUpdate}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    baseBackoffMs: Math.max(200, Math.min(15000, Number(e.target.value) || 1200)),
                  })
                }
                className="h-8 text-xs tabular-nums"
              />
            </div>

            <div className="flex flex-col gap-1 rounded-md border border-border bg-background px-3 py-2">
              <label className="text-[11px] text-muted-foreground">
                Model Cadangan (Default Global)
              </label>
              <select
                value={config.fallbackModel}
                disabled={!canUpdate}
                onChange={(e) => setConfig({ ...config, fallbackModel: e.target.value })}
                className="h-8 rounded-md border border-border bg-surface px-2 text-xs text-foreground"
              >
                <option value="">
                  {defaultModel ? `Ikuti Default Universal (${defaultModel})` : "Tidak ada fallback (default)"}
                </option>
                {availableModels
                  .filter((m) => m.active)
                  .map((m) => (
                    <option key={m.id || `${m.provider}:${m.model}`} value={m.model}>
                      {m.model} ({m.provider})
                    </option>
                  ))}
                {config.fallbackModel &&
                  !availableModels.some((m) => m.active && m.model === config.fallbackModel) && (
                    <option value={config.fallbackModel}>
                      {config.fallbackModel} (tersimpan)
                    </option>
                  )}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {CATEGORY_LABELS.map((item) => (
              <label
                key={item.key}
                className="flex items-start justify-between gap-3 rounded-md border border-border bg-background px-3 py-2.5 text-xs"
              >
                <div className="flex flex-col gap-0.5">
                  <span className="font-medium text-foreground">{item.title}</span>
                  <span className="text-[11px] text-muted-foreground">{item.desc}</span>
                </div>
                <input
                  type="checkbox"
                  checked={config.categories[item.key]}
                  disabled={!canUpdate}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      categories: {
                        ...config.categories,
                        [item.key]: e.target.checked,
                      },
                    })
                  }
                  className="mt-0.5 h-4 w-4 shrink-0 accent-foreground"
                />
              </label>
            ))}
          </div>

          {config.updatedAt && (
            <p className="text-[11px] text-muted-foreground tabular-nums">
              Terakhir diperbarui: {formatDateTimeDisplay(config.updatedAt, { showTzLabel: true })} oleh {config.updatedBy || "system"}
            </p>
          )}
        </div>
      ) : null}
    </section>
  );
}
