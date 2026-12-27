"use client";

import { formatDateTimeDisplay } from "@/lib/datetime-format";
import { useEffect, useState } from "react";
import { Loader2, Plus, RefreshCw, Save, ShieldAlert, Trash2, FlaskConical } from "@/components/icons";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
  const [autoInput, setAutoInput] = useState("");
  const [autoMode, setAutoMode] = useState<"regex" | "literal">("regex");
  const [autoLabel, setAutoLabel] = useState("");

  function buildAutoRegex(raw: string): { pattern: string; replacement: string; label: string } {
    const text = raw.trim();
    const escapedPrefix = (p: string) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (/^sk-[A-Za-z0-9_-]+$/.test(text)) {
      return { pattern: "(sk-[A-Za-z0-9_-]{8,})", replacement: "[REDACTED_KEY]", label: "OpenAI/API Key (sk-)" };
    }
    if (/^AIza[A-Za-z0-9_-]+$/.test(text)) {
      return { pattern: "(AIza[A-Za-z0-9_-]{8,})", replacement: "[REDACTED_KEY]", label: "Google API Key (AIza)" };
    }
    if (/^cfut_[A-Za-z0-9_-]+$/.test(text)) {
      return { pattern: "(cfut_[A-Za-z0-9_-]{8,})", replacement: "[REDACTED_TOKEN]", label: "Cloudflare Token (cfut_)" };
    }
    if (/^Bearer\s+\S+/i.test(text)) {
      return { pattern: "(Bearer\\s+)[A-Za-z0-9._-]+", replacement: "$1[REDACTED]", label: "Bearer Header" };
    }
    if (/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(text)) {
      return { pattern: "[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}", replacement: "[REDACTED_EMAIL]", label: "Alamat Email" };
    }
    if (/^[A-Za-z0-9_.-]+\s*=\s*\S+$/.test(text)) {
      const key = text.split("=")[0].trim();
      return { pattern: `(${escapedPrefix(key)}\\s*=\\s*)[^&\\s]+`, replacement: "$1[REDACTED]", label: `Key ${key}` };
    }
    if (/^[A-Za-z0-9_.-]+\s*:\s*\S+$/.test(text)) {
      const key = text.split(":")[0].trim();
      return { pattern: `(${escapedPrefix(key)}\\s*:\\s*)[^\\r\\n,;]+`, replacement: "$1[REDACTED]", label: `Header ${key}` };
    }
    const prefixMatch = text.match(/^([A-Za-z]{2,12}[-_])/);
    if (prefixMatch && text.length >= 10) {
      return { pattern: `(${escapedPrefix(prefixMatch[1])}[A-Za-z0-9._-]{6,})`, replacement: "[REDACTED]", label: `Prefix ${prefixMatch[1]}` };
    }
    return { pattern: escapedPrefix(text), replacement: "[REDACTED]", label: `Pattern ${text.slice(0, 20)}` };
  }

  function addAutoRule() {
    if (!config || !canUpdate || !autoInput.trim()) return;
    const raw = autoInput.trim();
    if (autoMode === "literal") {
      setConfig({
        ...config,
        rules: [
          ...config.rules,
          {
            id: `literal-${Date.now()}`,
            label: autoLabel.trim() || `Literal ${raw.slice(0, 20)}`,
            pattern: raw,
            flags: "gi",
            replacement: "[REDACTED]",
            isRegex: false,
            enabled: true,
          },
        ],
      });
    } else {
      const generated = buildAutoRegex(raw);
      setConfig({
        ...config,
        rules: [
          ...config.rules,
          {
            id: `auto-${Date.now()}`,
            label: autoLabel.trim() || generated.label,
            pattern: generated.pattern,
            flags: "gi",
            replacement: generated.replacement,
            isRegex: true,
            enabled: true,
          },
        ],
      });
    }
    setAutoInput("");
    setAutoLabel("");
  }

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
            <h3 className="text-sm font-semibold text-foreground">Filter Sensor Data Sensitif</h3>
          </div>
          <p className="text-xs text-muted-foreground">
            Menyembunyikan token, API key, dan kredensial secara otomatis sebelum log disimpan.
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

          {canUpdate && (
            <div className="rounded-md border border-border bg-background p-3 flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-foreground">Buat Pattern Otomatis (Regex / Literal)</span>
                <select
                  value={autoMode}
                  onChange={(e) => setAutoMode(e.target.value === "literal" ? "literal" : "regex")}
                  className="h-7 rounded-md border border-border bg-surface px-2 text-xs text-foreground"
                >
                  <option value="regex">Otomatis Regex (deteksi pola)</option>
                  <option value="literal">Otomatis Literal (teks persis)</option>
                </select>
              </div>
              <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                <Input
                  value={autoLabel}
                  onChange={(e) => setAutoLabel(e.target.value)}
                  placeholder="Label opsional (mis. Secret DB)"
                  className="h-8 text-xs"
                />
                <Input
                  value={autoInput}
                  onChange={(e) => setAutoInput(e.target.value)}
                  placeholder={autoMode === "literal" ? "Contoh: rahasia-internal-2026" : "Contoh: sk-abc12345 atau email@domain.com"}
                  className="h-8 font-mono text-[11px]"
                />
                <Button type="button" variant="outline" size="sm" onClick={addAutoRule} disabled={!autoInput.trim()}>
                  <Plus className="h-3.5 w-3.5" />
                  Buat & Tambah Rule
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Contoh tipe <span className="font-mono text-foreground">Literal</span>: masukkan <span className="font-mono text-foreground">rahasia-internal-2026</span> atau <span className="font-mono text-foreground">password123</span> untuk disensor persis apa adanya tanpa rumus regex. Untuk tipe <span className="font-mono text-foreground">Regex</span>, sistem otomatis membuat polanya dari contoh yang kamu masukkan (tetap bisa diedit manual di tabel).
              </p>
            </div>
          )}

          <div className="rounded-md border border-border bg-background p-3 flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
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
              Terakhir diperbarui: {formatDateTimeDisplay(config.updatedAt, { showTzLabel: true })} oleh {config.updatedBy || "system"}
            </p>
          )}
        </div>
      ) : null}
    </section>
  );
}
