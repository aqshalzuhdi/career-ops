"use client";

import { useEffect, useState } from "react";
import { Loader2, Plus, RefreshCw, Save, ShieldAlert, Trash2, FlaskConical } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type LogSanitizerRule = {
  id: string;
  label: string;
  pattern: string;
  flags: string;
  replacement: string;
  isRegex: boolean;
  enabled: boolean;
};

type LogSanitizerConfig = {
  enabled: boolean;
  rules: LogSanitizerRule[];
  updatedAt: string | null;
  updatedBy: string | null;
};

export function LogSanitizerPanel({
  canRead,
  canUpdate,
}: {
  canRead: boolean;
  canUpdate: boolean;
}) {
  const [config, setConfig] = useState<LogSanitizerConfig | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ text: string; tone: "ok" | "error" } | null>(null);
  const [sample, setSample] = useState('Authorization: Bearer sk-test1234567890abcdef token=abc123');
  const [previewResult, setPreviewResult] = useState<{ sanitized: string; matchedRules: string[] } | null>(null);
  const [testing, setTesting] = useState(false);

  async function loadConfig() {
    if (!canRead) return;
    setLoading(true);
    setMsg(null);
    try {
      const r = await fetch("/api/admin/log-sanitizer", { cache: "no-store" });
      if (!r.ok) {
        setMsg({ text: "Gagal memuat konfigurasi Sanitasi & Filter Log.", tone: "error" });
        return;
      }
      const d = (await r.json()) as { config: LogSanitizerConfig };
      setConfig(d.config);
    } catch {
      setMsg({ text: "Koneksi gagal saat memuat konfigurasi Sanitasi & Filter Log.", tone: "error" });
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
      const r = await fetch("/api/admin/log-sanitizer", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(config),
      });
      const d = (await r.json().catch(() => ({}))) as { config?: LogSanitizerConfig; error?: string };
      if (!r.ok || !d.config) {
        setMsg({ text: d.error || "Gagal menyimpan aturan sanitasi log.", tone: "error" });
        return;
      }
      setConfig(d.config);
      setMsg({ text: "Aturan sanitasi log berhasil disimpan dan aktif di logger global.", tone: "ok" });
    } catch {
      setMsg({ text: "Gagal menghubungi server saat menyimpan aturan sanitasi.", tone: "error" });
    } finally {
      setSaving(false);
    }
  }

  async function handlePreview() {
    if (!config) return;
    setTesting(true);
    try {
      const r = await fetch("/api/admin/log-sanitizer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sample, config }),
      });
      if (r.ok) {
        const d = (await r.json()) as { sanitized: string; matchedRules: string[] };
        setPreviewResult(d);
      }
    } finally {
      setTesting(false);
    }
  }

  function addRule() {
    if (!config || !canUpdate) return;
    const nextIdx = config.rules.length + 1;
    setConfig({
      ...config,
      rules: [
        ...config.rules,
        {
          id: `custom-${Date.now()}`,
          label: `Rule Custom ${nextIdx}`,
          pattern: "",
          flags: "gi",
          replacement: "[REDACTED]",
          isRegex: true,
          enabled: true,
        },
      ],
    });
  }

  function updateRule(idx: number, patch: Partial<LogSanitizerRule>) {
    if (!config) return;
    const nextRules = config.rules.map((rule, i) => (i === idx ? { ...rule, ...patch } : rule));
    setConfig({ ...config, rules: nextRules });
  }

  function removeRule(idx: number) {
    if (!config) return;
    setConfig({ ...config, rules: config.rules.filter((_, i) => i !== idx) });
  }

  if (!canRead) return null;

  return (
    <section className="rounded-md border border-border bg-surface p-4 flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-muted-foreground" />
            <h3 className="text-sm font-semibold text-foreground">Sanitasi & Filter Log Secret</h3>
            <Badge variant="outline" className="text-[11px] font-mono">
              admin.errors_sanitize
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Aturan masking secret sebelum log ditulis ke MySQL maupun local fallback spool.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => void loadConfig()} disabled={loading}>
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Muat Ulang
          </Button>
          {canUpdate && (
            <>
              <Button type="button" variant="outline" size="sm" onClick={addRule} disabled={!config}>
                <Plus className="h-3.5 w-3.5" />
                Tambah Rule
              </Button>
              <Button type="button" size="sm" onClick={() => void handleSave()} disabled={saving || !config}>
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                Simpan
              </Button>
            </>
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
          Memuat aturan sanitasi...
        </div>
      ) : config ? (
        <div className="flex flex-col gap-3">
          <label className="flex items-center justify-between gap-2 rounded-md border border-border bg-background px-3 py-2 text-xs max-w-xs">
            <span className="font-medium text-foreground">Aktifkan Sanitasi Global</span>
            <input
              type="checkbox"
              checked={config.enabled}
              disabled={!canUpdate}
              onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
              className="h-4 w-4 accent-foreground"
            />
          </label>

          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-background text-[11px] text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Aktif</th>
                  <th className="px-3 py-2 font-medium">Label</th>
                  <th className="px-3 py-2 font-medium">Pattern</th>
                  <th className="px-3 py-2 font-medium">Tipe</th>
                  <th className="px-3 py-2 font-medium">Replacement</th>
                  {canUpdate && <th className="px-3 py-2 font-medium text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-surface">
                {config.rules.map((rule, idx) => (
                  <tr key={rule.id}>
                    <td className="px-3 py-2 align-middle">
                      <input
                        type="checkbox"
                        checked={rule.enabled}
                        disabled={!canUpdate}
                        onChange={(e) => updateRule(idx, { enabled: e.target.checked })}
                        className="h-4 w-4 accent-foreground"
                      />
                    </td>
                    <td className="px-3 py-2 min-w-[160px]">
                      <Input
                        value={rule.label}
                        disabled={!canUpdate}
                        onChange={(e) => updateRule(idx, { label: e.target.value })}
                        className="h-8 text-xs"
                      />
                    </td>
                    <td className="px-3 py-2 min-w-[260px]">
                      <Input
                        value={rule.pattern}
                        disabled={!canUpdate}
                        onChange={(e) => updateRule(idx, { pattern: e.target.value })}
                        className="h-8 font-mono text-[11px]"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <select
                        value={rule.isRegex ? "regex" : "literal"}
                        disabled={!canUpdate}
                        onChange={(e) => updateRule(idx, { isRegex: e.target.value === "regex" })}
                        className="h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground"
                      >
                        <option value="regex">Regex</option>
                        <option value="literal">Literal</option>
                      </select>
                    </td>
                    <td className="px-3 py-2 min-w-[140px]">
                      <Input
                        value={rule.replacement}
                        disabled={!canUpdate}
                        onChange={(e) => updateRule(idx, { replacement: e.target.value })}
                        className="h-8 font-mono text-[11px]"
                      />
                    </td>
                    {canUpdate && (
                      <td className="px-3 py-2 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => removeRule(idx)}
                          aria-label="Hapus rule"
                        >
                          <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="rounded-md border border-border bg-background p-3 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-foreground">Uji Preview Sanitasi</span>
              <Button type="button" variant="outline" size="sm" onClick={() => void handlePreview()} disabled={testing}>
                {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FlaskConical className="h-3.5 w-3.5" />}
                Uji Pola
              </Button>
            </div>
            <Input
              value={sample}
              onChange={(e) => setSample(e.target.value)}
              placeholder="Masukkan contoh teks log yang mengandung secret..."
              className="h-8 font-mono text-[11px]"
            />
            {previewResult && (
              <div className="rounded-md border border-border bg-surface p-2.5 flex flex-col gap-1">
                <div className="font-mono text-[11px] text-foreground break-all">
                  {previewResult.sanitized}
                </div>
                <div className="text-[10px] text-muted-foreground">
                  Rule cocok: {previewResult.matchedRules.length > 0 ? previewResult.matchedRules.join(", ") : "tidak ada"}
                </div>
              </div>
            )}
          </div>

          {config.updatedAt && (
            <p className="text-[11px] text-muted-foreground tabular-nums">
              Terakhir diperbarui: {new Date(config.updatedAt).toLocaleString()} oleh {config.updatedBy || "system"}
            </p>
          )}
        </div>
      ) : null}
    </section>
  );
}
