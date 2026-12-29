"use client";

import { useCallback, useEffect, useState } from "react";

type TabKey = "overview" | "master" | "tunnel" | "sot" | "logs";

interface NodeProfile {
  id: string;
  name: string;
  role: "primary" | "failover" | "lb_member";
  host: string;
  egressIp: string;
  region: string;
  healthUrl: string;
  tunnelEnabled: boolean;
  enabled: boolean;
  notes: string;
}

interface DatabaseProfile {
  id: string;
  name: string;
  engine: "mysql" | "postgresql";
  host: string;
  port: number;
  database: string;
  username: string;
  secret?: string;
  hasSecret?: boolean;
  sslMode: "disabled" | "required" | "verify_ca";
  poolSize: number;
  role: "primary" | "replica" | "standby";
  replicationMode: "off" | "backup_only" | "async_replica";
  enabled: boolean;
}

interface ObjectStorageProfile {
  id: string;
  name: string;
  provider: "u3" | "s3" | "r2" | "minio";
  endpoint: string;
  region: string;
  bucket: string;
  prefix: string;
  accessKey?: string;
  secretKey?: string;
  hasAccessKey?: boolean;
  hasSecretKey?: boolean;
  role: "primary" | "backup";
  enabled: boolean;
}

interface RedisConfig {
  enabled: boolean;
  host: string;
  port: number;
  username: string;
  secret?: string;
  hasSecret?: boolean;
  tls: boolean;
  keyPrefix: string;
  defaultTtlSeconds: number;
  failOpen: boolean;
}

interface TunnelConfig {
  enabled: boolean;
  activeNodeId: string;
  failoverMode: "active_passive" | "load_balancer";
  healthCheckIntervalSec: number;
  autoFailover: boolean;
  cfZoneId: string;
  cfRecordName: string;
  cfApiToken?: string;
  cfTunnelToken?: string;
  hasCfApiToken?: boolean;
  hasCfTunnelToken?: boolean;
}

interface SotEntry {
  tier: "mysql" | "postgresql" | "u3" | "local";
  profileId?: string;
  enabled: boolean;
}

interface SchedulerPolicy {
  globalPaused: boolean;
  disabledJobIds: string[];
  backupIntervalMinutes: number;
  replicationIntervalSec: number;
}

interface ServerConfig {
  updatedAt: string;
  updatedBy: string;
  nodes: NodeProfile[];
  databases: DatabaseProfile[];
  objectStorages: ObjectStorageProfile[];
  redis: RedisConfig;
  tunnel: TunnelConfig;
  sotPriority: SotEntry[];
  schedulerPolicy: SchedulerPolicy;
}

interface Telemetry {
  hostname: string;
  platform: string;
  uptimeSec: number;
  totalMemBytes: number;
  freeMemBytes: number;
  usedMemPct: number;
  loadAvg1m: number;
  nodeVersion: string;
  pid: number;
  rssBytes: number;
  heapUsedBytes: number;
  appVersion: string;
  buildLockPresent: boolean;
  mysqlEnabled: boolean;
  u3Enabled: boolean;
  mysqlReachable: boolean;
  mysqlLatencyMs: number | null;
  mysqlTableCount: number | null;
  checkedAt: string;
}

interface CommandItem {
  id: string;
  action: string;
  targetNodeId: string;
  status: string;
  requestedBy: string;
  requestedAt: string;
  result?: string;
}

interface ReplicationSummary {
  total: number;
  pending: number;
  applied: number;
  failed: number;
  oldestPendingAgeSec: number | null;
}

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: "overview", label: "Overview" },
  { key: "master", label: "Master Data" },
  { key: "tunnel", label: "Tunnel & Scheduler" },
  { key: "sot", label: "SOT & Sync" },
  { key: "logs", label: "Logs & Commands" },
];

function fmtBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

function fmtUptime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return `${h}h ${m}m`;
}

export function ServerControlPanel() {
  const [tab, setTab] = useState<TabKey>("overview");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [telemetry, setTelemetry] = useState<Telemetry | null>(null);
  const [config, setConfig] = useState<ServerConfig | null>(null);
  const [commands, setCommands] = useState<CommandItem[]>([]);
  const [replication, setReplication] = useState<ReplicationSummary | null>(null);
  const [logKey, setLogKey] = useState<"co" | "cloudflared" | "co_sync">("co");
  const [logLines, setLogLines] = useState<string[]>([]);
  const [syncResult, setSyncResult] = useState<string>("");

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/server-control/overview", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load overview");
      setTelemetry(data.telemetry);
      setConfig(data.config);
      setCommands(Array.isArray(data.recentCommands) ? data.recentCommands : []);
      setReplication(data.replication || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadLogs = useCallback(async (key: "co" | "cloudflared" | "co_sync") => {
    try {
      const res = await fetch(`/api/admin/server-control/logs?log=${key}&lines=120`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load logs");
      setLogLines(Array.isArray(data.lines) ? data.lines : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (tab === "logs") {
      void loadLogs(logKey);
    }
  }, [tab, logKey, loadLogs]);

  async function saveConfig() {
    if (!config) return;
    setSaving(true);
    setNotice("");
    setError("");
    try {
      const res = await fetch("/api/admin/server-control/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(config),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save configuration");
      setConfig(data);
      setNotice("Configuration saved to encrypted bootstrap store.");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function runCommand(action: string, targetNodeId = "vps-1", params?: Record<string, unknown>) {
    setNotice("");
    setError("");
    try {
      const res = await fetch("/api/admin/server-control/commands", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, targetNodeId, params }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to enqueue command");
      setNotice(`Queued command: ${action} (${data.command?.id || "ok"})`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function testConnection(type: "database" | "object_storage" | "redis", id?: string) {
    setNotice("");
    setError("");
    try {
      const res = await fetch("/api/admin/server-control/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Connection test failed");
      const warn = Array.isArray(data.warnings) && data.warnings.length > 0 ? ` | Warning: ${data.warnings.join(" ")}` : "";
      if (data.ok) {
        setNotice(`${data.detail} (${data.latencyMs} ms)${warn}`);
      } else {
        setError(`${data.detail} (${data.latencyMs} ms)`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function triggerMysqlBackup(action: "backup" | "restore", dryRun: boolean) {
    setSyncResult("");
    setError("");
    try {
      const res = await fetch("/api/admin/mysql-backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          group: "all",
          source: "u3",
          onlyEmpty: action === "restore",
          dryRun,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Sync operation failed");
      setSyncResult(`${action.toUpperCase()} completed (${Array.isArray(data.items) ? data.items.length : 0} tables).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  function moveSot(index: number, delta: number) {
    if (!config) return;
    const next = [...config.sotPriority];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    const temp = next[index];
    next[index] = next[target];
    next[target] = temp;
    setConfig({ ...config, sotPriority: next });
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold text-foreground">Server Control Panel</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Monitoring node, master data MySQL/PostgreSQL/U3/Redis, Cloudflare Tunnel, scheduler, dan sinkronisasi SOT.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
          >
            Refresh
          </button>
          <button
            type="button"
            disabled={saving || !config}
            onClick={() => void saveConfig()}
            className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save Config"}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1 border-b border-border pb-2">
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === item.key
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {notice ? (
        <div className="rounded-md border border-border bg-muted/50 px-3 py-2 text-xs text-foreground">
          {notice}
        </div>
      ) : null}
      {error ? (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {error}
        </div>
      ) : null}

      {loading && !telemetry ? (
        <div className="rounded-md border border-border bg-card p-6 text-xs text-muted-foreground">
          Loading telemetry...
        </div>
      ) : null}

      {tab === "overview" && telemetry ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-md border border-border bg-card p-4">
            <div className="text-xs text-muted-foreground">Node Host</div>
            <div className="mt-1 truncate text-sm font-medium text-foreground">{telemetry.hostname}</div>
            <div className="mt-1 text-xs text-muted-foreground">v{telemetry.appVersion} | {telemetry.nodeVersion}</div>
          </div>
          <div className="rounded-md border border-border bg-card p-4">
            <div className="text-xs text-muted-foreground">Memory Usage</div>
            <div className="mt-1 text-sm font-medium text-foreground">{telemetry.usedMemPct}%</div>
            <div className="mt-1 text-xs text-muted-foreground">RSS {fmtBytes(telemetry.rssBytes)} | Heap {fmtBytes(telemetry.heapUsedBytes)}</div>
          </div>
          <div className="rounded-md border border-border bg-card p-4">
            <div className="text-xs text-muted-foreground">MySQL SOT</div>
            <div className="mt-1 text-sm font-medium text-foreground">
              {telemetry.mysqlReachable ? "Connected" : telemetry.mysqlEnabled ? "Unreachable" : "Disabled"}
            </div>
            <div className="mt-1 text-xs text-muted-foreground">
              RTT {telemetry.mysqlLatencyMs ?? "-"} ms | Tables {telemetry.mysqlTableCount ?? "-"}
            </div>
          </div>
          <div className="rounded-md border border-border bg-card p-4">
            <div className="text-xs text-muted-foreground">Uptime & Outbox</div>
            <div className="mt-1 text-sm font-medium text-foreground">{fmtUptime(telemetry.uptimeSec)}</div>
            <div className="mt-1 text-xs text-muted-foreground">
              Pending rep {replication?.pending ?? 0} | Lock {telemetry.buildLockPresent ? "ON" : "OFF"}
            </div>
          </div>
        </div>
      ) : null}

      {tab === "master" && config ? (
        <div className="flex flex-col gap-5">
          <section className="rounded-md border border-border bg-card p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-sm font-medium text-foreground">Server Nodes (VPS)</h2>
              <button
                type="button"
                onClick={() =>
                  setConfig({
                    ...config,
                    nodes: [
                      ...config.nodes,
                      {
                        id: `node-${Date.now().toString(36)}`,
                        name: "New VPS Node",
                        role: "failover",
                        host: "",
                        egressIp: "",
                        region: "",
                        healthUrl: "",
                        tunnelEnabled: true,
                        enabled: true,
                        notes: "",
                      },
                    ],
                  })
                }
                className="rounded-md border border-border px-2.5 py-1 text-xs font-medium hover:bg-muted"
              >
                Add Node
              </button>
            </div>
            <div className="flex flex-col gap-3">
              {config.nodes.map((node, idx) => (
                <div key={node.id} className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-6">
                  <input
                    value={node.name}
                    placeholder="Node name"
                    onChange={(e) => {
                      const next = [...config.nodes];
                      next[idx] = { ...node, name: e.target.value };
                      setConfig({ ...config, nodes: next });
                    }}
                    className="rounded-md border border-border bg-background px-2 py-1 text-xs"
                  />
                  <select
                    value={node.role}
                    onChange={(e) => {
                      const next = [...config.nodes];
                      const role = e.target.value === "failover" || e.target.value === "lb_member" ? e.target.value : "primary";
                      next[idx] = { ...node, role };
                      setConfig({ ...config, nodes: next });
                    }}
                    className="rounded-md border border-border bg-background px-2 py-1 text-xs"
                  >
                    <option value="primary">Primary</option>
                    <option value="failover">Failover</option>
                    <option value="lb_member">LB Member</option>
                  </select>
                  <input
                    value={node.host}
                    placeholder="Host / domain"
                    onChange={(e) => {
                      const next = [...config.nodes];
                      next[idx] = { ...node, host: e.target.value };
                      setConfig({ ...config, nodes: next });
                    }}
                    className="rounded-md border border-border bg-background px-2 py-1 text-xs"
                  />
                  <input
                    value={node.egressIp}
                    placeholder="Egress IP"
                    onChange={(e) => {
                      const next = [...config.nodes];
                      next[idx] = { ...node, egressIp: e.target.value };
                      setConfig({ ...config, nodes: next });
                    }}
                    className="rounded-md border border-border bg-background px-2 py-1 text-xs"
                  />
                  <input
                    value={node.region}
                    placeholder="Region"
                    onChange={(e) => {
                      const next = [...config.nodes];
                      next[idx] = { ...node, region: e.target.value };
                      setConfig({ ...config, nodes: next });
                    }}
                    className="rounded-md border border-border bg-background px-2 py-1 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setConfig({
                        ...config,
                        nodes: config.nodes.filter((item) => item.id !== node.id),
                      })
                    }
                    className="rounded-md border border-border px-2 py-1 text-xs text-destructive hover:bg-destructive/10"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-md border border-border bg-card p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-sm font-medium text-foreground">Object Storages (U3 / S3 / R2 / MinIO)</h2>
              <button
                type="button"
                onClick={() =>
                  setConfig({
                    ...config,
                    objectStorages: [
                      ...config.objectStorages,
                      {
                        id: `obj-${Date.now().toString(36)}`,
                        name: "New Object Storage",
                        provider: "u3",
                        endpoint: "https://u3.altare.global",
                        region: "auto",
                        bucket: "",
                        prefix: "",
                        role: "backup",
                        enabled: true,
                      },
                    ],
                  })
                }
                className="rounded-md border border-border px-2.5 py-1 text-xs font-medium hover:bg-muted"
              >
                Add Storage
              </button>
            </div>
            <div className="flex flex-col gap-3">
              {config.objectStorages.length === 0 ? (
                <div className="text-xs text-muted-foreground">No object storage profiles configured yet.</div>
              ) : null}
              {config.objectStorages.map((st, idx) => (
                <div key={st.id} className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-6">
                  <input
                    value={st.name}
                    placeholder="Label"
                    onChange={(e) => {
                      const next = [...config.objectStorages];
                      next[idx] = { ...st, name: e.target.value };
                      setConfig({ ...config, objectStorages: next });
                    }}
                    className="rounded-md border border-border bg-background px-2 py-1 text-xs"
                  />
                  <select
                    value={st.provider}
                    onChange={(e) => {
                      const next = [...config.objectStorages];
                      const provider = e.target.value === "s3" || e.target.value === "r2" || e.target.value === "minio" ? e.target.value : "u3";
                      next[idx] = { ...st, provider };
                      setConfig({ ...config, objectStorages: next });
                    }}
                    className="rounded-md border border-border bg-background px-2 py-1 text-xs"
                  >
                    <option value="u3">U3</option>
                    <option value="s3">S3</option>
                    <option value="r2">R2</option>
                    <option value="minio">MinIO</option>
                  </select>
                  <input
                    value={st.endpoint}
                    placeholder="Endpoint URL"
                    onChange={(e) => {
                      const next = [...config.objectStorages];
                      next[idx] = { ...st, endpoint: e.target.value };
                      setConfig({ ...config, objectStorages: next });
                    }}
                    className="rounded-md border border-border bg-background px-2 py-1 text-xs sm:col-span-2"
                  />
                  <input
                    value={st.bucket}
                    placeholder="Bucket"
                    onChange={(e) => {
                      const next = [...config.objectStorages];
                      next[idx] = { ...st, bucket: e.target.value };
                      setConfig({ ...config, objectStorages: next });
                    }}
                    className="rounded-md border border-border bg-background px-2 py-1 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => void testConnection("object_storage", st.id)}
                    className="rounded-md border border-border px-2 py-1 text-xs font-medium hover:bg-muted"
                  >
                    Test
                  </button>
                  <input
                    type="password"
                    value={st.accessKey || ""}
                    placeholder={st.hasAccessKey ? "Access Key saved" : "Access Key"}
                    onChange={(e) => {
                      const next = [...config.objectStorages];
                      next[idx] = { ...st, accessKey: e.target.value };
                      setConfig({ ...config, objectStorages: next });
                    }}
                    className="rounded-md border border-border bg-background px-2 py-1 text-xs sm:col-span-2"
                  />
                  <input
                    type="password"
                    value={st.secretKey || ""}
                    placeholder={st.hasSecretKey ? "Secret Key saved" : "Secret Key"}
                    onChange={(e) => {
                      const next = [...config.objectStorages];
                      next[idx] = { ...st, secretKey: e.target.value };
                      setConfig({ ...config, objectStorages: next });
                    }}
                    className="rounded-md border border-border bg-background px-2 py-1 text-xs sm:col-span-3"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setConfig({
                        ...config,
                        objectStorages: config.objectStorages.filter((item) => item.id !== st.id),
                      })
                    }
                    className="rounded-md border border-border px-2 py-1 text-xs text-destructive hover:bg-destructive/10"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-md border border-border bg-card p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-sm font-medium text-foreground">Databases (MySQL / PostgreSQL)</h2>
              <button
                type="button"
                onClick={() =>
                  setConfig({
                    ...config,
                    databases: [
                      ...config.databases,
                      {
                        id: `db-${Date.now().toString(36)}`,
                        name: "New Database",
                        engine: "mysql",
                        host: "",
                        port: 3306,
                        database: "",
                        username: "",
                        sslMode: "required",
                        poolSize: 5,
                        role: "standby",
                        replicationMode: "off",
                        enabled: true,
                      },
                    ],
                  })
                }
                className="rounded-md border border-border px-2.5 py-1 text-xs font-medium hover:bg-muted"
              >
                Add Database
              </button>
            </div>
            <div className="flex flex-col gap-3">
              {config.databases.length === 0 ? (
                <div className="text-xs text-muted-foreground">No database profiles configured yet.</div>
              ) : null}
              {config.databases.map((db, idx) => (
                <div key={db.id} className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-6">
                  <input
                    value={db.name}
                    placeholder="Label"
                    onChange={(e) => {
                      const next = [...config.databases];
                      next[idx] = { ...db, name: e.target.value };
                      setConfig({ ...config, databases: next });
                    }}
                    className="rounded-md border border-border bg-background px-2 py-1 text-xs"
                  />
                  <select
                    value={db.engine}
                    onChange={(e) => {
                      const next = [...config.databases];
                      const engine = e.target.value === "postgresql" ? "postgresql" : "mysql";
                      next[idx] = { ...db, engine };
                      setConfig({ ...config, databases: next });
                    }}
                    className="rounded-md border border-border bg-background px-2 py-1 text-xs"
                  >
                    <option value="mysql">MySQL</option>
                    <option value="postgresql">PostgreSQL</option>
                  </select>
                  <input
                    value={db.host}
                    placeholder="Host"
                    onChange={(e) => {
                      const next = [...config.databases];
                      next[idx] = { ...db, host: e.target.value };
                      setConfig({ ...config, databases: next });
                    }}
                    className="rounded-md border border-border bg-background px-2 py-1 text-xs sm:col-span-2"
                  />
                  <input
                    type="number"
                    value={db.port}
                    placeholder="Port"
                    onChange={(e) => {
                      const next = [...config.databases];
                      next[idx] = { ...db, port: Number(e.target.value || 3306) };
                      setConfig({ ...config, databases: next });
                    }}
                    className="rounded-md border border-border bg-background px-2 py-1 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => void testConnection("database", db.id)}
                    className="rounded-md border border-border px-2 py-1 text-xs font-medium hover:bg-muted"
                  >
                    Test
                  </button>
                  <input
                    value={db.database}
                    placeholder="Database"
                    onChange={(e) => {
                      const next = [...config.databases];
                      next[idx] = { ...db, database: e.target.value };
                      setConfig({ ...config, databases: next });
                    }}
                    className="rounded-md border border-border bg-background px-2 py-1 text-xs"
                  />
                  <input
                    value={db.username}
                    placeholder="Username"
                    onChange={(e) => {
                      const next = [...config.databases];
                      next[idx] = { ...db, username: e.target.value };
                      setConfig({ ...config, databases: next });
                    }}
                    className="rounded-md border border-border bg-background px-2 py-1 text-xs"
                  />
                  <input
                    type="password"
                    value={db.secret || ""}
                    placeholder={db.hasSecret ? "Password saved (leave blank to keep)" : "Password"}
                    onChange={(e) => {
                      const next = [...config.databases];
                      next[idx] = { ...db, secret: e.target.value };
                      setConfig({ ...config, databases: next });
                    }}
                    className="rounded-md border border-border bg-background px-2 py-1 text-xs sm:col-span-2"
                  />
                  <select
                    value={db.replicationMode}
                    onChange={(e) => {
                      const next = [...config.databases];
                      const replicationMode = e.target.value === "async_replica" || e.target.value === "backup_only" ? e.target.value : "off";
                      next[idx] = { ...db, replicationMode };
                      setConfig({ ...config, databases: next });
                    }}
                    className="rounded-md border border-border bg-background px-2 py-1 text-xs"
                  >
                    <option value="off">Rep: Off</option>
                    <option value="backup_only">Backup Only</option>
                    <option value="async_replica">Async Replica</option>
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      setConfig({
                        ...config,
                        databases: config.databases.filter((item) => item.id !== db.id),
                      })
                    }
                    className="rounded-md border border-border px-2 py-1 text-xs text-destructive hover:bg-destructive/10"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-md border border-border bg-card p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-sm font-medium text-foreground">Redis Cache (Fail-Open)</h2>
              <button
                type="button"
                onClick={() => void testConnection("redis")}
                className="rounded-md border border-border px-2.5 py-1 text-xs font-medium hover:bg-muted"
              >
                Test Redis
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-4">
              <label className="flex items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={config.redis.enabled}
                  onChange={(e) => setConfig({ ...config, redis: { ...config.redis, enabled: e.target.checked } })}
                />
                Enable Redis Cache
              </label>
              <input
                value={config.redis.host}
                placeholder="Host"
                onChange={(e) => setConfig({ ...config, redis: { ...config.redis, host: e.target.value } })}
                className="rounded-md border border-border bg-background px-2 py-1 text-xs"
              />
              <input
                type="number"
                value={config.redis.port}
                placeholder="Port"
                onChange={(e) => setConfig({ ...config, redis: { ...config.redis, port: Number(e.target.value || 6379) } })}
                className="rounded-md border border-border bg-background px-2 py-1 text-xs"
              />
              <input
                type="password"
                value={config.redis.secret || ""}
                placeholder={config.redis.hasSecret ? "Password saved" : "Password"}
                onChange={(e) => setConfig({ ...config, redis: { ...config.redis, secret: e.target.value } })}
                className="rounded-md border border-border bg-background px-2 py-1 text-xs"
              />
            </div>
          </section>
        </div>
      ) : null}

      {tab === "tunnel" && config ? (
        <div className="grid gap-4 md:grid-cols-2">
          <section className="rounded-md border border-border bg-card p-4">
            <h2 className="mb-3 text-sm font-medium text-foreground">Cloudflare Tunnel & Failover</h2>
            <div className="mb-3 grid gap-2 sm:grid-cols-2">
              <input
                value={config.tunnel.cfZoneId}
                placeholder="Cloudflare Zone ID"
                onChange={(e) => setConfig({ ...config, tunnel: { ...config.tunnel, cfZoneId: e.target.value } })}
                className="rounded-md border border-border bg-background px-2 py-1 text-xs"
              />
              <input
                value={config.tunnel.cfRecordName}
                placeholder="DNS Record (e.g. career.asal.my.id)"
                onChange={(e) => setConfig({ ...config, tunnel: { ...config.tunnel, cfRecordName: e.target.value } })}
                className="rounded-md border border-border bg-background px-2 py-1 text-xs"
              />
              <input
                type="password"
                value={config.tunnel.cfApiToken || ""}
                placeholder={config.tunnel.hasCfApiToken ? "CF API Token saved" : "Cloudflare API Token"}
                onChange={(e) => setConfig({ ...config, tunnel: { ...config.tunnel, cfApiToken: e.target.value } })}
                className="rounded-md border border-border bg-background px-2 py-1 text-xs"
              />
              <input
                type="password"
                value={config.tunnel.cfTunnelToken || ""}
                placeholder={config.tunnel.hasCfTunnelToken ? "Tunnel Token saved" : "Cloudflare Tunnel Token"}
                onChange={(e) => setConfig({ ...config, tunnel: { ...config.tunnel, cfTunnelToken: e.target.value } })}
                className="rounded-md border border-border bg-background px-2 py-1 text-xs"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => void runCommand("tunnel.start", config.tunnel.activeNodeId || "vps-1")} className="rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted">Start Tunnel</button>
              <button type="button" onClick={() => void runCommand("tunnel.restart", config.tunnel.activeNodeId || "vps-1")} className="rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted">Restart Tunnel</button>
              <button type="button" onClick={() => void runCommand("tunnel.stop", config.tunnel.activeNodeId || "vps-1")} className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/10">Stop Tunnel</button>
              <button type="button" onClick={() => void runCommand("dns.failover_vps1", "vps-1")} className="rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted">Switch DNS to VPS 1</button>
              <button type="button" onClick={() => void runCommand("dns.failover_vps2", "vps-2")} className="rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted">Switch DNS to VPS 2</button>
            </div>
          </section>

          <section className="rounded-md border border-border bg-card p-4">
            <h2 className="mb-3 text-sm font-medium text-foreground">Scheduler Control</h2>
            <div className="mb-3 text-xs text-muted-foreground">
              Status: {config.schedulerPolicy.globalPaused ? "PAUSED" : "ACTIVE"}
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => void runCommand("scheduler.resume_all", "all")} className="rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted">Start / Resume All</button>
              <button type="button" onClick={() => void runCommand("scheduler.pause_all", "all")} className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/10">Pause / Stop All</button>
              <button type="button" onClick={() => void runCommand("service.restart_web", "vps-1")} className="rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted">Restart Web (VPS 1)</button>
            </div>
          </section>
        </div>
      ) : null}

      {tab === "sot" && config ? (
        <div className="flex flex-col gap-4">
          <section className="rounded-md border border-border bg-card p-4">
            <h2 className="mb-3 text-sm font-medium text-foreground">Failover SOT Priority Order</h2>
            <div className="flex flex-col gap-2">
              {config.sotPriority.map((entry, idx) => (
                <div key={`${entry.tier}-${idx}`} className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-xs">
                  <div className="flex items-center gap-3">
                    <span className="font-medium text-muted-foreground">#{idx + 1}</span>
                    <input
                      type="checkbox"
                      checked={entry.enabled}
                      onChange={(e) => {
                        const next = [...config.sotPriority];
                        next[idx] = { ...entry, enabled: e.target.checked };
                        setConfig({ ...config, sotPriority: next });
                      }}
                    />
                    <span className="font-medium uppercase text-foreground">{entry.tier}</span>
                  </div>
                  <div className="flex gap-1">
                    <button type="button" onClick={() => moveSot(idx, -1)} className="rounded border border-border px-2 py-0.5 hover:bg-muted">Up</button>
                    <button type="button" onClick={() => moveSot(idx, 1)} className="rounded border border-border px-2 py-0.5 hover:bg-muted">Down</button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-md border border-border bg-card p-4">
            <h2 className="mb-3 text-sm font-medium text-foreground">MySQL / Local / U3 Sync & Outbox Replication</h2>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => void triggerMysqlBackup("backup", false)} className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90">Backup Group A+B Now</button>
              <button type="button" onClick={() => void triggerMysqlBackup("restore", true)} className="rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted">Restore Dry-Run</button>
              <button type="button" onClick={() => void triggerMysqlBackup("restore", false)} className="rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted">Restore Only-Empty</button>
              <button type="button" onClick={() => void runCommand("replication.catch_up", "all")} className="rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted">Catch-Up Outbox ({replication?.pending ?? 0} pending)</button>
            </div>
            {syncResult ? <div className="mt-3 text-xs text-foreground">{syncResult}</div> : null}
          </section>
        </div>
      ) : null}

      {tab === "logs" ? (
        <div className="flex flex-col gap-4">
          <section className="rounded-md border border-border bg-card p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-1">
                {(["co", "cloudflared", "co_sync"] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setLogKey(k)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium ${logKey === k ? "bg-primary text-primary-foreground" : "border border-border hover:bg-muted"}`}
                  >
                    {k}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => void loadLogs(logKey)} className="rounded-md border border-border px-2.5 py-1 text-xs hover:bg-muted">Reload Log</button>
            </div>
            <pre className="max-h-72 overflow-auto rounded-md border border-border bg-background p-3 font-mono text-[11px] leading-relaxed text-foreground">
              {logLines.length > 0 ? logLines.join("\n") : "No log output available."}
            </pre>
          </section>

          <section className="rounded-md border border-border bg-card p-4">
            <h2 className="mb-3 text-sm font-medium text-foreground">Command Queue History</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-1.5 pr-3 font-medium">Action</th>
                    <th className="py-1.5 pr-3 font-medium">Node</th>
                    <th className="py-1.5 pr-3 font-medium">Status</th>
                    <th className="py-1.5 font-medium">Requested By</th>
                  </tr>
                </thead>
                <tbody>
                  {commands.length === 0 ? (
                    <tr><td colSpan={4} className="py-2 text-muted-foreground">No commands queued yet.</td></tr>
                  ) : (
                    commands.map((cmd) => (
                      <tr key={cmd.id} className="border-b border-border/60">
                        <td className="py-1.5 pr-3 font-mono">{cmd.action}</td>
                        <td className="py-1.5 pr-3">{cmd.targetNodeId}</td>
                        <td className="py-1.5 pr-3">{cmd.status}</td>
                        <td className="py-1.5">{cmd.requestedBy}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
