"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ALLOWED_LOG_KEYS, type LogKey } from "./server-control-types";

interface PublicAlertsConfig {
  enabled: boolean;
  telegramEnabled: boolean;
  hasTelegramBotToken: boolean;
  telegramChatId: string;
  discordEnabled: boolean;
  hasDiscordWebhookUrl: boolean;
  webhookEnabled: boolean;
  hasWebhookUrl: boolean;
  thresholds: {
    cpuPct: number;
    ramPct: number;
    diskPct: number;
    notifyNodeOffline: boolean;
    notifyDbOffline: boolean;
    notifyDeploy: boolean;
    notifyBackupFailed: boolean;
    cooldownSec: number;
  };
}

interface AlertHistoryItem {
  id: string;
  ts: string;
  severity: string;
  title: string;
  deliveredTo: string[];
  errors: string[];
}

interface BackupManifest {
  id: string;
  createdAt: string;
  createdBy: string;
  storage: string;
  fileName: string;
  sizeBytes: number;
  tableCount: number;
  totalRows: number;
}

interface EnvEntry {
  key: string;
  maskedValue: string;
  isSecret: boolean;
  length: number;
}

interface SimpleNode {
  id: string;
  name: string;
  ssh?: { host?: string; port?: number; user?: string; authType?: "key" | "password"; secret?: string; hasSecret?: boolean };
}

export function AlertsPanel({
  onNotify,
}: {
  onNotify: (kind: "ok" | "err", title: string, detail: string) => void;
}) {
  const [cfg, setCfg] = useState<PublicAlertsConfig | null>(null);
  const [history, setHistory] = useState<AlertHistoryItem[]>([]);
  const [tgToken, setTgToken] = useState("");
  const [discordUrl, setDiscordUrl] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/server-control/alerts", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    setCfg(data.config);
    setHistory(Array.isArray(data.history) ? data.history : []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!cfg) return null;

  async function save() {
    if (!cfg) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/server-control/alerts", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: cfg.enabled,
          telegramEnabled: cfg.telegramEnabled,
          telegramChatId: cfg.telegramChatId,
          ...(tgToken.trim() ? { telegramBotToken: tgToken.trim() } : {}),
          discordEnabled: cfg.discordEnabled,
          ...(discordUrl.trim() ? { discordWebhookUrl: discordUrl.trim() } : {}),
          webhookEnabled: cfg.webhookEnabled,
          ...(webhookUrl.trim() ? { webhookUrl: webhookUrl.trim() } : {}),
          thresholds: cfg.thresholds,
        }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setCfg(data.config);
        setTgToken("");
        setDiscordUrl("");
        setWebhookUrl("");
        onNotify("ok", "Alerts Saved", "Konfigurasi notifikasi tersimpan terenkripsi.");
      } else {
        onNotify("err", "Save Failed", data.error || "Gagal menyimpan alerts.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/server-control/alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test" }),
      });
      const data = await res.json();
      if (data.ok) {
        onNotify("ok", "Test Alert Sent", `Terkirim ke: ${data.entry.deliveredTo.join(", ")}`);
      } else {
        onNotify("err", "Test Alert Failed", data.entry?.errors?.join("; ") || data.error || "Tidak ada channel aktif.");
      }
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-lg border border-border bg-card p-5 transition-colors duration-150">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-medium text-foreground">Proactive Alerting (Telegram / Discord / Webhook)</h2>
          <p className="text-[11px] text-faint">Notifikasi terenkripsi dengan cooldown anti-spam saat threshold atau insiden terpicu.</p>
        </div>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-foreground">
            <input
              type="checkbox"
              checked={cfg.enabled}
              onChange={(e) => setCfg({ ...cfg, enabled: e.target.checked })}
            />
            Enabled
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={() => void sendTest()}
            className="rounded-md border border-border px-2.5 py-1 text-xs hover:bg-surface-hover disabled:opacity-50"
          >
            Test Alert
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void save()}
            className="rounded-md bg-brand px-2.5 py-1 text-xs font-medium text-brand-foreground hover:bg-brand-200 disabled:opacity-50"
          >
            Save Alerts
          </button>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <div className="rounded-md border border-border bg-background p-3">
          <label className="mb-2 flex items-center gap-1.5 text-xs font-medium text-foreground">
            <input type="checkbox" checked={cfg.telegramEnabled} onChange={(e) => setCfg({ ...cfg, telegramEnabled: e.target.checked })} />
            Telegram Bot
          </label>
          <label className="mb-2 flex flex-col gap-1 text-[10px] text-faint">
            Telegram Bot Token
            <input
              type="password"
              value={tgToken}
              onChange={(e) => setTgToken(e.target.value)}
              placeholder={cfg.hasTelegramBotToken ? "Bot Token saved (kosongkan jika tetap)" : "123456:ABC..."}
              className="w-full rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-foreground"
            />
          </label>
          <label className="flex flex-col gap-1 text-[10px] text-faint">
            Telegram Chat ID
            <input
              type="text"
              value={cfg.telegramChatId}
              onChange={(e) => setCfg({ ...cfg, telegramChatId: e.target.value })}
              placeholder="Chat ID (mis. -100123456)"
              className="w-full rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-foreground"
            />
          </label>
        </div>

        <div className="rounded-md border border-border bg-background p-3">
          <label className="mb-2 flex items-center gap-1.5 text-xs font-medium text-foreground">
            <input type="checkbox" checked={cfg.discordEnabled} onChange={(e) => setCfg({ ...cfg, discordEnabled: e.target.checked })} />
            Discord Webhook
          </label>
          <label className="flex flex-col gap-1 text-[10px] text-faint">
            Discord Webhook URL
            <input
              type="password"
              value={discordUrl}
              onChange={(e) => setDiscordUrl(e.target.value)}
              placeholder={cfg.hasDiscordWebhookUrl ? "Webhook saved (kosongkan jika tetap)" : "https://discord.com/api/webhooks/..."}
              className="w-full rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-foreground"
            />
          </label>
        </div>

        <div className="rounded-md border border-border bg-background p-3">
          <label className="mb-2 flex items-center gap-1.5 text-xs font-medium text-foreground">
            <input type="checkbox" checked={cfg.webhookEnabled} onChange={(e) => setCfg({ ...cfg, webhookEnabled: e.target.checked })} />
            Generic Webhook
          </label>
          <label className="flex flex-col gap-1 text-[10px] text-faint">
            Generic Webhook URL
            <input
              type="password"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder={cfg.hasWebhookUrl ? "Webhook saved (kosongkan jika tetap)" : "https://hooks.example.com/..."}
              className="w-full rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-foreground"
            />
          </label>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-faint">
        <label className="flex items-center gap-1">CPU ≥ <input type="number" min={30} max={99} value={cfg.thresholds.cpuPct} onChange={(e) => setCfg({ ...cfg, thresholds: { ...cfg.thresholds, cpuPct: Number(e.target.value) || 85 } })} className="w-14 rounded border border-border bg-background px-1.5 py-0.5 text-foreground" />%</label>
        <label className="flex items-center gap-1">RAM ≥ <input type="number" min={30} max={99} value={cfg.thresholds.ramPct} onChange={(e) => setCfg({ ...cfg, thresholds: { ...cfg.thresholds, ramPct: Number(e.target.value) || 85 } })} className="w-14 rounded border border-border bg-background px-1.5 py-0.5 text-foreground" />%</label>
        <label className="flex items-center gap-1">Disk ≥ <input type="number" min={40} max={99} value={cfg.thresholds.diskPct} onChange={(e) => setCfg({ ...cfg, thresholds: { ...cfg.thresholds, diskPct: Number(e.target.value) || 90 } })} className="w-14 rounded border border-border bg-background px-1.5 py-0.5 text-foreground" />%</label>
        <label className="flex items-center gap-1">Cooldown <input type="number" min={30} max={86400} value={cfg.thresholds.cooldownSec} onChange={(e) => setCfg({ ...cfg, thresholds: { ...cfg.thresholds, cooldownSec: Number(e.target.value) || 300 } })} className="w-16 rounded border border-border bg-background px-1.5 py-0.5 text-foreground" />s</label>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] text-faint">
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={cfg.thresholds.notifyNodeOffline} onChange={(e) => setCfg({ ...cfg, thresholds: { ...cfg.thresholds, notifyNodeOffline: e.target.checked } })} /> Node Offline</label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={cfg.thresholds.notifyDbOffline} onChange={(e) => setCfg({ ...cfg, thresholds: { ...cfg.thresholds, notifyDbOffline: e.target.checked } })} /> DB Offline</label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={cfg.thresholds.notifyDeploy} onChange={(e) => setCfg({ ...cfg, thresholds: { ...cfg.thresholds, notifyDeploy: e.target.checked } })} /> Deploy / Rollback</label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={cfg.thresholds.notifyBackupFailed} onChange={(e) => setCfg({ ...cfg, thresholds: { ...cfg.thresholds, notifyBackupFailed: e.target.checked } })} /> Backup Failed</label>
      </div>

      {history.length > 0 ? (
        <div className="mt-3 max-h-28 overflow-auto rounded-md border border-border bg-background p-2 font-mono text-[10px] text-faint">
          {history.slice(0, 6).map((h) => (
            <div key={h.id} className="truncate py-0.5">
              [{h.ts.slice(0, 19)}] {h.severity.toUpperCase()} {h.title} → {h.deliveredTo.join(",") || "none"} {h.errors.length ? `(${h.errors.join("; ")})` : ""}
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

export function BackupsAndEnvPanel({
  nodes = [],
  onNotify,
}: {
  nodes?: SimpleNode[];
  onNotify: (kind: "ok" | "err", title: string, detail: string) => void;
}) {
  const [backups, setBackups] = useState<BackupManifest[]>([]);
  const [syncNodeId, setSyncNodeId] = useState(nodes[0]?.id || "");
  const [busy, setBusy] = useState(false);

  const [envFile, setEnvFile] = useState(".env.local");
  const [envFiles, setEnvFiles] = useState<string[]>([".env.local", ".env.mysql", ".env.agent", ".env.u3", ".env.cf-failover"]);
  const [envEntries, setEnvEntries] = useState<EnvEntry[]>([]);
  const [envBackups, setEnvBackups] = useState<string[]>([]);
  const [newKey, setNewKey] = useState("");
  const [newVal, setNewVal] = useState("");
  const [envModalOpen, setEnvModalOpen] = useState(false);
  const [envSearch, setEnvSearch] = useState("");
  const [envPage, setEnvPage] = useState(1);
  const [backupSearch, setBackupSearch] = useState("");
  const [backupPage, setBackupPage] = useState(1);
  const [detailModal, setDetailModal] = useState<{ title: string; body: string } | null>(null);

  const loadBackups = useCallback(async () => {
    const res = await fetch("/api/admin/server-control/backups", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    setBackups(Array.isArray(data.backups) ? data.backups : []);
  }, []);

  const loadEnv = useCallback(async (file: string) => {
    const res = await fetch(`/api/admin/server-control/env?file=${encodeURIComponent(file)}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    if (Array.isArray(data.files)) setEnvFiles(data.files);
    setEnvEntries(Array.isArray(data.entries) ? data.entries : []);
    setEnvBackups(Array.isArray(data.backups) ? data.backups : []);
  }, []);

  useEffect(() => {
    void loadBackups();
  }, [loadBackups]);

  useEffect(() => {
    void loadEnv(envFile);
  }, [envFile, loadEnv]);

  async function createBackup() {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/server-control/backups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create" }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setBackups(data.backups || []);
        onNotify("ok", "Backup Created", `${data.manifest.tableCount} tabel, ${data.manifest.totalRows} baris (${Math.round(data.manifest.sizeBytes / 1024)} KB)`);
      } else {
        onNotify("err", "Backup Failed", data.error || "Gagal membuat snapshot backup.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function restoreBackup(id: string, dryRun: boolean) {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/server-control/backups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restore", backupId: id, dryRun }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        const count = (data.result?.tables || []).reduce((acc: number, t: { plannedRows: number; insertedRows: number }) => acc + (dryRun ? t.plannedRows : t.insertedRows), 0);
        onNotify("ok", dryRun ? "Dry-Run OK" : "Restore Complete", `Checksum valid. ${dryRun ? "Rencana" : "Berhasil insert"}: ${count} baris (non-destruktif).`);
      } else {
        onNotify("err", "Restore Failed", data.error || "Gagal restore backup.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function saveEnvKey() {
    if (!newKey.trim()) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/server-control/env", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file: envFile, updates: { [newKey.trim()]: newVal } }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setEnvEntries(data.entries || []);
        setEnvBackups(data.backups || []);
        setNewKey("");
        setNewVal("");
        onNotify("ok", "Env Saved", `${envFile} diperbarui (backup: ${data.backupName || "none"}).`);
      } else {
        onNotify("err", "Env Save Failed", data.error || "Gagal menyimpan env.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function restoreEnv(backupName: string) {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/server-control/env", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restore", file: envFile, backupName }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setEnvEntries(data.entries || []);
        setEnvBackups(data.backups || []);
        onNotify("ok", "Env Restored", `Dipulihkan dari ${backupName}.`);
      } else {
        onNotify("err", "Env Restore Failed", data.error || "Gagal memulihkan env.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-lg border border-border bg-card p-5 transition-colors duration-150">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-medium text-foreground">MySQL Snapshots &amp; Safe Restore (U3 / Local)</h2>
            <p className="text-[11px] text-faint">Export gzipped JSON dengan checksum SHA-256, dry-run verifikasi, dan restore non-destruktif (`INSERT IGNORE`).</p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void createBackup()}
            className="rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-brand-foreground hover:bg-brand-200 disabled:opacity-50"
          >
            {busy ? "Working..." : "Create Snapshot"}
          </button>
        </div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <label className="flex items-center gap-2 text-xs text-faint">
            <span>Search Backup</span>
            <input value={backupSearch} onChange={(e) => { setBackupSearch(e.target.value); setBackupPage(1); }} placeholder="Cari tanggal/storage..." className="w-48 rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground" />
          </label>
          <div className="flex items-center gap-1.5 text-[11px] text-faint">
            <button type="button" disabled={backupPage <= 1} onClick={() => setBackupPage((p) => Math.max(1, p - 1))} className="rounded border border-border px-2 py-0.5 disabled:opacity-40">Prev</button>
            <span>Page {backupPage}</span>
            <button type="button" disabled={backupPage * 8 >= backups.filter((b) => !backupSearch.trim() || `${b.createdAt} ${b.storage} ${b.fileName}`.toLowerCase().includes(backupSearch.trim().toLowerCase())).length} onClick={() => setBackupPage((p) => p + 1)} className="rounded border border-border px-2 py-0.5 disabled:opacity-40">Next</button>
          </div>
        </div>
        {backups.length === 0 ? (
          <p className="text-xs text-faint">Belum ada snapshot backup tersimpan.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border text-[11px] text-faint">
                <tr>
                  <th className="py-1.5 pr-3">Created</th>
                  <th className="py-1.5 pr-3">Tables / Rows</th>
                  <th className="py-1.5 pr-3">Size</th>
                  <th className="py-1.5">Actions</th>
                </tr>
              </thead>
              <tbody>
                {backups.filter((b) => !backupSearch.trim() || `${b.createdAt} ${b.storage} ${b.fileName}`.toLowerCase().includes(backupSearch.trim().toLowerCase())).slice((backupPage - 1) * 8, backupPage * 8).map((b) => (
                  <tr key={b.id} className="border-b border-border/50">
                    <td className="py-1.5 pr-3 font-mono text-[11px]">{b.createdAt.slice(0, 19).replace("T", " ")}</td>
                    <td className="py-1.5 pr-3">{b.tableCount} tbl / {b.totalRows} rows</td>
                    <td className="py-1.5 pr-3">{Math.max(1, Math.round(b.sizeBytes / 1024))} KB</td>
                    <td className="flex flex-wrap gap-1.5 py-1.5">
                      <span className="rounded border border-border px-1.5 py-0.5 text-[10px] uppercase text-faint">{b.storage}</span>
                      <button type="button" onClick={() => setDetailModal({ title: `Backup Detail`, body: `File: ${b.fileName} | Storage: ${b.storage} | Tables: ${b.tableCount} | Rows: ${b.totalRows} | Size: ${Math.max(1, Math.round(b.sizeBytes / 1024))} KB | Created By: ${b.createdBy} | At: ${b.createdAt}` })} className="rounded border border-border px-2 py-0.5 text-[11px] hover:bg-surface-hover">Detail</button>
                      <a href={`/api/admin/server-control/backups?download=${encodeURIComponent(b.id)}`} className="rounded border border-border px-2 py-0.5 text-[11px] hover:bg-surface-hover">Download</a>
                      <button type="button" disabled={busy} onClick={() => void restoreBackup(b.id, true)} className="rounded border border-border px-2 py-0.5 text-[11px] hover:bg-surface-hover">Dry-Run</button>
                      <button type="button" disabled={busy} onClick={() => void restoreBackup(b.id, false)} className="rounded border border-border px-2 py-0.5 text-[11px] hover:bg-surface-hover">Restore</button>
                      <button type="button" disabled={busy} onClick={async () => { setBusy(true); try { const res = await fetch("/api/admin/server-control/backups", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "delete", backupId: b.id }) }); const data = await res.json(); if (res.ok && data.ok) { setBackups(data.backups || []); onNotify("ok", "Deleted", `Backup ${b.fileName} dihapus.`); } else { onNotify("err", "Delete Failed", data.error || "Gagal hapus."); } } finally { setBusy(false); } }} className="rounded border border-red-500/40 px-2 py-0.5 text-[11px] text-red-400 hover:bg-red-500/10">Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-lg border border-border bg-card p-5 transition-colors duration-150">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-medium text-foreground">.env Vault Manager (Masked &amp; Auto-Backup)</h2>
            <p className="text-[11px] text-faint">Edit key secara atomik dengan backup timestamp otomatis sebelum setiap perubahan.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-[11px] text-faint"><span>Env File</span><select value={envFile} onChange={(e) => setEnvFile(e.target.value)} className="rounded-md border border-border bg-background px-2.5 py-1 text-xs text-foreground">
              {envFiles.map((f) => (
                <option key={f} value={f}>{f}</option>
              ))}
            </select></label>
            {nodes.length > 0 ? (
              <>
                <label className="flex items-center gap-1.5 text-[11px] text-faint"><span>Target Node</span><select value={syncNodeId || nodes[0]?.id || ""} onChange={(e) => setSyncNodeId(e.target.value)} className="rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground">
                  {nodes.map((n) => (
                    <option key={n.id} value={n.id}>{n.name || n.id}</option>
                  ))}
                </select></label>
                <button type="button" disabled={busy} onClick={async () => { const targetId = syncNodeId || nodes[0]?.id; if (!targetId) return; setBusy(true); try { const res = await fetch("/api/admin/server-control/nodes/provision", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "sync_env", nodeId: targetId, envFile }) }); const data = await res.json(); if (res.ok && data.ok) onNotify("ok", "Env Synced", `${envFile} tersinkron ke ${targetId}.`); else onNotify("err", "Sync Failed", data.detail || data.error || "Gagal sync env."); } finally { setBusy(false); } }} className="rounded-md border border-border px-2.5 py-1 text-xs hover:bg-surface-hover disabled:opacity-50">
                  Sync to Node (SSH)
                </button>
              </>
            ) : null}
          </div>
        </div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-2 text-xs text-faint">
            <span>Search Key</span>
            <input value={envSearch} onChange={(e) => { setEnvSearch(e.target.value); setEnvPage(1); }} placeholder="Cari key..." className="w-44 rounded-md border border-border bg-background px-2.5 py-1 text-xs text-foreground" />
          </label>
          <button type="button" onClick={() => { setNewKey(""); setNewVal(""); setEnvModalOpen(true); }} className="rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-brand-foreground hover:bg-brand-200">
            + Add Env Key
          </button>
        </div>
        <div className="max-h-40 overflow-auto rounded-md border border-border bg-background p-2 font-mono text-[11px]">
          {envEntries.length === 0 ? (
            <div className="text-faint">File belum ada atau kosong.</div>
          ) : (
            envEntries.filter((r) => !envSearch.trim() || r.key.toLowerCase().includes(envSearch.trim().toLowerCase())).slice((envPage - 1) * 10, envPage * 10).map((row) => (
              <div key={row.key} className="flex items-center justify-between gap-2 border-b border-border/40 py-1 last:border-b-0">
                <span className="text-foreground">{row.key}</span>
                <div className="flex items-center gap-2">
                  <span className="text-faint">{row.maskedValue} ({row.length})</span>
                  <button type="button" onClick={() => { setNewKey(row.key); setNewVal(""); setEnvModalOpen(true); }} className="rounded border border-border px-1.5 py-0.5 text-[10px] hover:bg-surface-hover">Edit</button>
                  <button type="button" disabled={busy} onClick={async () => { setBusy(true); try { const res = await fetch("/api/admin/server-control/env", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ file: envFile, updates: { [row.key]: null } }) }); const data = await res.json(); if (res.ok && data.ok) { setEnvEntries(data.entries || []); setEnvBackups(data.backups || []); onNotify("ok", "Key Deleted", `${row.key} dihapus dari ${envFile}.`); } else { onNotify("err", "Delete Failed", data.error || "Gagal hapus key."); } } finally { setBusy(false); } }} className="rounded border border-red-500/40 px-1.5 py-0.5 text-[10px] text-red-400 hover:bg-red-500/10">Delete</button>
                </div>
              </div>
            ))
          )}
        </div>
        <div className="mt-2 flex items-center justify-between text-[11px] text-faint">
          <span>Page {envPage}</span>
          <div className="flex gap-1.5">
            <button type="button" disabled={envPage <= 1} onClick={() => setEnvPage((p) => Math.max(1, p - 1))} className="rounded border border-border px-2 py-0.5 disabled:opacity-40">Prev</button>
            <button type="button" disabled={envPage * 10 >= envEntries.filter((r) => !envSearch.trim() || r.key.toLowerCase().includes(envSearch.trim().toLowerCase())).length} onClick={() => setEnvPage((p) => p + 1)} className="rounded border border-border px-2 py-0.5 disabled:opacity-40">Next</button>
          </div>
        </div>
        {envBackups.length > 0 ? (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] text-faint">
            <span>Restore:</span>
            {envBackups.slice(0, 3).map((bn) => (
              <button key={bn} type="button" disabled={busy} onClick={() => void restoreEnv(bn)} className="rounded border border-border px-1.5 py-0.5 font-mono hover:bg-surface-hover">
                {bn.replace(`${envFile}.bak.`, "").slice(0, 19)}
              </button>
            ))}
          </div>
        ) : null}
      </section>
      {envModalOpen ? (
        <div className="fixed inset-0 z-[10060] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-lg border border-border bg-card p-5 shadow-xl">
            <h4 className="text-sm font-semibold text-foreground">Add / Edit Env Key ({envFile})</h4>
            <div className="mt-3 flex flex-col gap-3">
              <label className="flex flex-col gap-1 text-xs text-faint">
                <span>Key Name</span>
                <input value={newKey} onChange={(e) => setNewKey(e.target.value)} placeholder="EXAMPLE_KEY" className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground" />
              </label>
              <label className="flex flex-col gap-1 text-xs text-faint">
                <span>Value (masked on save)</span>
                <input value={newVal} onChange={(e) => setNewVal(e.target.value)} placeholder="Enter value..." type="password" className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground" />
              </label>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setEnvModalOpen(false)} className="rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-hover">Cancel</button>
              <button type="button" disabled={busy || !newKey.trim()} onClick={async () => { await saveEnvKey(); setEnvModalOpen(false); }} className="rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-brand-foreground hover:bg-brand-200 disabled:opacity-50">Save Key</button>
            </div>
          </div>
        </div>
      ) : null}
      {detailModal ? (
        <div className="fixed inset-0 z-[10060] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-lg border border-border bg-card p-5 shadow-xl">
            <h4 className="text-sm font-semibold text-foreground">{detailModal.title}</h4>
            <p className="mt-2 break-words font-mono text-[11px] leading-relaxed text-faint">{detailModal.body}</p>
            <div className="mt-4 flex justify-end">
              <button type="button" onClick={() => setDetailModal(null)} className="rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-brand-foreground hover:bg-brand-200">Close</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function DeployAndRemoteLogsPanel({
  nodes,
  onNotify,
}: {
  nodes: SimpleNode[];
  onNotify: (kind: "ok" | "err", title: string, detail: string) => void;
}) {
  const [nodeId, setNodeId] = useState(nodes[0]?.id || "");
  const [branch, setBranch] = useState("main");
  const [runNpmCi, setRunNpmCi] = useState(false);
  const [rollbackSha, setRollbackSha] = useState("");
  const [remoteLogKey, setRemoteLogKey] = useState<LogKey>("co");
  const [filterText, setFilterText] = useState("");
  const [remoteOutput, setRemoteOutput] = useState("");
  const [deployOutput, setDeployOutput] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!nodeId && nodes[0]?.id) setNodeId(nodes[0].id);
  }, [nodeId, nodes]);

  const filteredLines = useMemo(() => {
    const raw = remoteOutput ? remoteOutput.split(/\r?\n/) : [];
    const q = filterText.trim().toLowerCase();
    return q ? raw.filter((l) => l.toLowerCase().includes(q)) : raw;
  }, [remoteOutput, filterText]);

  async function fetchRemoteLog() {
    if (!nodeId) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/server-control/nodes/provision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "tail_remote_log", nodeId, logKey: remoteLogKey, lines: 160 }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setRemoteOutput(String(data.output || ""));
      } else {
        onNotify("err", "Remote Log Failed", data.detail || data.error || "Gagal membaca log node remote.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function runDeploy() {
    if (!nodeId) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/server-control/nodes/provision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "deploy_zero_downtime", nodeId, branch, runNpmCi }),
      });
      const data = await res.json();
      setDeployOutput(String(data.output || data.detail || data.error || ""));
      if (res.ok && data.ok) onNotify("ok", "Deploy Complete", `${nodeId} (${branch}) berhasil di-deploy.`);
      else onNotify("err", "Deploy Failed", data.detail || data.error || "Deploy gagal.");
    } finally {
      setBusy(false);
    }
  }

  async function runRollback() {
    if (!nodeId || !rollbackSha.trim()) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/server-control/nodes/provision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "rollback_deploy", nodeId, commitSha: rollbackSha.trim() }),
      });
      const data = await res.json();
      setDeployOutput(String(data.output || data.detail || data.error || ""));
      if (res.ok && data.ok) onNotify("ok", "Rollback Complete", `${nodeId} kembali ke ${rollbackSha.trim()}.`);
      else onNotify("err", "Rollback Failed", data.detail || data.error || "Rollback gagal.");
    } finally {
      setBusy(false);
    }
  }

  function downloadLog() {
    const blob = new Blob([filteredLines.join("\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${nodeId || "node"}-${remoteLogKey}.log`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (nodes.length === 0) return null;

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-lg border border-border bg-card p-5 transition-colors duration-150">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-medium text-foreground">1-Click Zero-Downtime Deploy &amp; Rollback (SSH)</h2>
            <p className="text-[11px] text-faint">Memakai build lock `/tmp/co-sync.building`, build webpack hemat RAM, restart `co-run.sh`, dan healthcheck otomatis.</p>
          </div>
          <label className="flex items-center gap-1.5 text-[11px] text-faint"><span>Node</span><select value={nodeId} onChange={(e) => setNodeId(e.target.value)} className="rounded-md border border-border bg-background px-2.5 py-1 text-xs text-foreground">
            {nodes.map((n) => (
              <option key={n.id} value={n.id}>{n.name} ({n.id})</option>
            ))}
          </select></label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-[11px] text-faint"><span>Branch</span><input value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="main" className="w-32 rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground" /></label>
          <label className="flex items-center gap-1.5 text-xs text-faint">
            <input type="checkbox" checked={runNpmCi} onChange={(e) => setRunNpmCi(e.target.checked)} />
            Run npm ci
          </label>
          <button type="button" disabled={busy} onClick={() => void runDeploy()} className="rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-brand-foreground hover:bg-brand-200 disabled:opacity-50">
            {busy ? "Deploying..." : "Deploy Zero-Downtime"}
          </button>
          <label className="flex items-center gap-1.5 text-[11px] text-faint"><span>Rollback SHA</span><input value={rollbackSha} onChange={(e) => setRollbackSha(e.target.value)} placeholder="Commit SHA (rollback)" className="w-44 rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground" /></label>
          <button type="button" disabled={busy || !rollbackSha.trim()} onClick={() => void runRollback()} className="rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-hover disabled:opacity-50">
            Rollback
          </button>
        </div>
        {deployOutput ? (
          <pre className="mt-3 max-h-40 overflow-auto rounded-md border border-border bg-background p-2 font-mono text-[10px] text-foreground">{deployOutput}</pre>
        ) : null}
      </section>

      <section className="rounded-lg border border-border bg-card p-5 transition-colors duration-150">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <h2 className="mr-2 text-sm font-medium text-foreground">Remote Node Log Viewer</h2>
            {ALLOWED_LOG_KEYS.map((k) => (
              <button key={k} type="button" onClick={() => setRemoteLogKey(k)} className={`rounded px-2 py-0.5 text-[11px] font-medium ${remoteLogKey === k ? "border border-brand-border bg-brand-soft text-brand-text" : "border border-border hover:bg-surface-hover"}`}>
                {k}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 text-[11px] text-faint"><span>Filter</span><input value={filterText} onChange={(e) => setFilterText(e.target.value)} placeholder="Filter / search..." className="w-36 rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground" /></label>
            <button type="button" disabled={busy} onClick={() => void fetchRemoteLog()} className="rounded-md border border-border px-2.5 py-1 text-xs hover:bg-surface-hover disabled:opacity-50">Fetch Remote</button>
            <button type="button" disabled={filteredLines.length === 0} onClick={downloadLog} className="rounded-md border border-border px-2.5 py-1 text-xs hover:bg-surface-hover disabled:opacity-50">Download .log</button>
          </div>
        </div>
        <pre className="max-h-72 overflow-auto rounded-md border border-border bg-background p-3 font-mono text-[11px] leading-relaxed">
          {filteredLines.length === 0 ? (
            <span className="text-faint">Pilih node dan klik Fetch Remote untuk membaca log dari VPS target.</span>
          ) : (
            filteredLines.map((line, i) => {
              const isErr = /error|fatal|exception|failed/i.test(line);
              const isWarn = !isErr && /warn|retry|timeout/i.test(line);
              return (
                <div key={`${i}-${line.slice(0, 12)}`} className={isErr ? "text-red-400" : isWarn ? "text-amber-400" : "text-foreground"}>
                  {line}
                </div>
              );
            })
          )}
        </pre>
      </section>
    </div>
  );
}

export function SecurityHygienePanel() {
  const [data, setData] = useState<{
    checkedAt: string;
    certs: Array<{ label: string; source: string; subject: string; validTo: string | null; daysLeft: number | null; status: string; authorized?: boolean; authError?: string; detail?: string }>;
    listeningPorts: Array<{ proto: string; localAddr: string }>;
  } | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/server-control/security", { cache: "no-store" });
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="rounded-lg border border-border bg-card p-5 transition-colors duration-150">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-medium text-foreground">SSL/TLS Expiry &amp; Listening Ports</h2>
          <p className="text-[11px] text-faint">Pantau sisa masa berlaku sertifikat HTTPS node &amp; CA MySQL serta port TCP aktif (read-only).</p>
        </div>
        <button type="button" disabled={loading} onClick={() => void load()} className="rounded-md border border-border px-2.5 py-1 text-xs hover:bg-surface-hover disabled:opacity-50">
          {loading ? "Checking..." : "Refresh Audit"}
        </button>
      </div>
      {data ? (
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-md border border-border bg-background p-3">
            <div className="mb-2 text-[11px] font-medium text-faint">Certificates ({data.certs.length})</div>
            {data.certs.length === 0 ? (
              <div className="text-xs text-faint">Belum ada endpoint HTTPS atau CA PEM terdaftar.</div>
            ) : (
              <div className="flex flex-col gap-1.5 text-xs">
                {data.certs.map((c, i) => (
                  <div key={`${c.label}-${i}`} className="flex items-center justify-between gap-2 border-b border-border/40 pb-1 last:border-b-0">
                    <div className="min-w-0">
                      <div className="truncate font-medium text-foreground">{c.label}</div>
                      <div className="truncate font-mono text-[10px] text-faint">{c.subject}</div>
                    </div>
                    <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${c.status === "ok" ? "bg-emerald-500/10 text-emerald-400" : c.status === "warn" ? "bg-amber-500/10 text-amber-400" : "bg-red-500/10 text-red-400"}`}>
                      {c.daysLeft !== null ? `${c.daysLeft}d left${c.authorized === false ? " (untrusted)" : ""}` : c.detail || "error"}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="rounded-md border border-border bg-background p-3">
            <div className="mb-2 text-[11px] font-medium text-faint">Listening TCP Ports ({data.listeningPorts.length})</div>
            {data.listeningPorts.length === 0 ? (
              <div className="text-xs text-faint">Output `ss` tidak tersedia di container ini.</div>
            ) : (
              <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                {data.listeningPorts.map((p, i) => (
                  <span key={`${p.localAddr}-${i}`} className="rounded border border-border px-1.5 py-0.5 text-foreground">
                    {p.localAddr}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <p className="text-xs text-faint">Memuat audit SSL &amp; port...</p>
      )}
    </section>
  );
}
