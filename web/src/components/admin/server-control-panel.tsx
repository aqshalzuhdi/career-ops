"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toastError, toastSuccess } from "@/lib/swal";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ALLOWED_LOG_KEYS,
  type CronFileKey,
  type LogKey,
  type ReplicationEventItem,
  type ViewKey,
} from "./server-control-types";
import { AlertsPanel, BackupsAndEnvPanel, DeployAndRemoteLogsPanel, SecurityHygienePanel } from "./server-control-managed-sections";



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
  authMode?: "token" | "unauthenticated";
  hasAgentToken?: boolean;
  agentTokenPreview?: string;
  agentToken?: string;
  clearAgentToken?: boolean;
  lastSeenAt?: string;
  agentVersion?: string;
  tunnelTarget?: string;
  hasCfTunnelToken?: boolean;
  cfTunnelTokenPreview?: string;
  cfTunnelToken?: string;
  clearCfTunnelToken?: boolean;
  cronFiles?: CronFileKey[];
  gitRepoUrl?: string;
  gitRepoBranch?: string;
  ssh?: {
    host: string;
    port: number;
    user: string;
    authType: "key" | "password";
    secret?: string;
    hasSecret?: boolean;
    clearSecret?: boolean;
  };
}

interface RedisProfile {
  id: string;
  name: string;
  role: "primary" | "replica" | "standby";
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
  sslMode: "disabled" | "required" | "verify_ca" | "verify_identity";
  hasCaCert?: boolean;
  caCertPem?: string;
  clearCaCert?: boolean;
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
  activePrimaryDatabaseId?: string;
  activePrimaryStorageId?: string;
  activePrimaryRedisId?: string;
  gitRepo?: { url: string; branch: string; hasPat?: boolean; pat?: string; clearPat?: boolean };
  redisProfiles?: RedisProfile[];
  nodes: NodeProfile[];
  databases: DatabaseProfile[];
  objectStorages: ObjectStorageProfile[];
  redis: RedisConfig;
  tunnel: TunnelConfig;
  sotPriority: SotEntry[];
  schedulerPolicy: SchedulerPolicy;
}

interface ServiceStatus {
  name: string;
  label: string;
  running: boolean;
  count: number;
  detail: string;
}

interface NetInterface {
  name: string;
  family: string;
  address: string;
}

interface HistoryPoint {
  ts: string;
  cpuPct: number;
  memPct: number;
  diskPct: number;
  mysqlRttMs: number;
  rssMb: number;
}

interface DatabaseLiveMetrics {
  status: "active" | "stale" | "deactive" | "disabled" | "offline";
  role: string;
  storageBytes: number | null;
  tableCount: number | null;
  connections: number | null;
  bytesSent: number | null;
  bytesReceived: number | null;
  uptimeSec: number | null;
  questions: number | null;
  slowQueries: number | null;
  replicationLagSec: number | null;
}

interface ProfileProbeItem {
  id: string;
  name: string;
  kind: "database" | "object_storage" | "redis";
  target: string;
  ok: boolean;
  latencyMs: number;
  detail: string;
  checkedAt: string;
  metrics?: DatabaseLiveMetrics;
}

interface NodeProbeItem {
  id: string;
  name: string;
  role: string;
  host: string;
  egressIp: string;
  region: string;
  ok: boolean;
  latencyMs: number | null;
  httpStatus: number | null;
  isCurrentHost: boolean;
  detail: string;
  checkedAt: string;
}

interface Telemetry {
  hostname: string;
  platform: string;
  osType: string;
  osRelease: string;
  arch: string;
  timezone: string;
  uptimeSec: number;
  cpuCount: number;
  cpuModel: string;
  cpuUsagePct: number;
  totalMemBytes: number;
  usedMemBytes: number;
  freeMemBytes: number;
  usedMemPct: number;
  swapTotalBytes: number;
  swapUsedBytes: number;
  swapUsedPct: number;
  diskTotalBytes: number;
  diskUsedBytes: number;
  diskFreeBytes: number;
  diskUsedPct: number;
  loadAvg1m: number;
  loadAvg5m: number;
  loadAvg15m: number;
  nodeVersion: string;
  pid: number;
  rssBytes: number;
  heapUsedBytes: number;
  heapTotalBytes: number;
  externalBytes: number;
  appVersion: string;
  buildLockPresent: boolean;
  mysqlEnabled: boolean;
  u3Enabled: boolean;
  mysqlReachable: boolean;
  mysqlLatencyMs: number | null;
  mysqlTableCount: number | null;
  mysqlVersion: string | null;
  mysqlSizeBytes: number | null;
  mysqlConnections: number | null;
  activeNodeLabel: string | null;
  failoverActive: boolean;
  lastSyncAt: string | null;
  nodeProbes: NodeProbeItem[];
  profileProbes: ProfileProbeItem[];
  services: ServiceStatus[];
  networkInterfaces: NetInterface[];
  history: HistoryPoint[];
  checkedAt: string;
}

interface CommandItem {
  id: string;
  action: string;
  targetNodeId: string;
  status: string;
  requestedBy: string;
  requestedAt: string;
  claimedBy?: string;
  startedAt?: string;
  result?: string;
}

interface ReplicationSummary {
  total: number;
  pending: number;
  applied: number;
  failed: number;
  oldestPendingAgeSec: number | null;
}



interface NodeLiveSnapshot {
  nodeId: string;
  hostname: string;
  osType: string;
  osRelease: string;
  arch: string;
  uptimeSec: number;
  cpuCount: number;
  cpuUsagePct: number;
  usedMemBytes: number;
  totalMemBytes: number;
  usedMemPct: number;
  swapUsedPct: number;
  diskUsedBytes: number;
  diskTotalBytes: number;
  diskUsedPct: number;
  loadAvg1m: number;
  loadAvg5m: number;
  loadAvg15m: number;
  rssBytes: number;
  appVersion: string;
  nodeVersion: string;
  buildLockPresent: boolean;
  failoverActive: boolean;
  lastSyncAt: string | null;
  mysqlReachable: boolean;
  mysqlLatencyMs: number | null;
  services: ServiceStatus[];
  networkInterfaces: NetInterface[];
  checkedAt: string;
}

interface FleetNodeStatus {
  node: NodeProfile;
  isCurrentHost: boolean;
  freshness: "live" | "stale" | "offline";
  probeOk: boolean;
  probeLatencyMs: number | null;
  probeHttpStatus: number | null;
  probeDetail: string;
  snapshot: NodeLiveSnapshot | null;
}

interface BackupTableStatus {
  table: string;
  group: "a" | "b";
  localExists: boolean;
  localRowCount: number | null;
  localUpdatedAt: string | null;
  mysqlRowCount: number | null;
  error?: string;
}

const NAV_GROUPS: Array<{ title: string; items: Array<{ key: ViewKey; label: string }> }> = [
  {
    title: "Monitoring",
    items: [
      { key: "overview", label: "Dashboard" },
      { key: "services", label: "Services & Processes" },
    ],
  },
  {
    title: "Infrastructure",
    items: [
      { key: "databases", label: "Database & Storage" },
      { key: "nodes", label: "Nodes & Network" },
    ],
  },
  {
    title: "Automation",
    items: [
      { key: "scheduler", label: "Cron & Daemons" },
      { key: "jobs_logs", label: "Jobs & Queue Logs" },
    ],
  },
  {
    title: "Data & Logs",
    items: [
      { key: "logs", label: "Logs & Commands" },
    ],
  },
];

function fmtBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${Math.round(mb)} MB`;
}

function fmtUptime(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  return `${h}h ${m}m`;
}

function barTone(pct: number): string {
  if (pct >= 85) return "bg-destructive";
  if (pct >= 70) return "bg-warning";
  return "bg-success";
}

function HudCorners() {
  return (
    <>
      <span aria-hidden="true" className="pointer-events-none absolute top-0 left-0 size-2.5 rounded-tl-lg border-t border-l border-brand/50" />
      <span aria-hidden="true" className="pointer-events-none absolute top-0 right-0 size-2.5 rounded-tr-lg border-t border-r border-brand/50" />
      <span aria-hidden="true" className="pointer-events-none absolute bottom-0 left-0 size-2.5 rounded-bl-lg border-b border-l border-brand/50" />
      <span aria-hidden="true" className="pointer-events-none absolute bottom-0 right-0 size-2.5 rounded-br-lg border-b border-r border-brand/50" />
    </>
  );
}

function MeterCard({
  label,
  valueText,
  subText,
  pct,
}: {
  label: string;
  valueText: string;
  subText: string;
  pct: number;
}) {
  const clamped = Math.min(100, Math.max(0, pct));
  const valueTone = clamped >= 85 ? "text-destructive" : clamped >= 70 ? "text-warning" : "text-foreground";
  const strokeVar = clamped >= 85 ? "var(--destructive)" : clamped >= 70 ? "var(--warning)" : "var(--chart-1)";
  const r = 18;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ - (clamped / 100) * circ;
  return (
    <div className="relative rounded-lg border border-border bg-card p-4 transition-colors duration-150 hover:border-brand-border">
      <HudCorners />
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-faint">{label}</div>
          <div className={`mt-1.5 font-mono text-xl font-semibold leading-none tabular-nums ${valueTone}`}>{valueText}</div>
        </div>
        <div className="relative flex size-12 shrink-0 items-center justify-center">
          <svg viewBox="0 0 44 44" className="size-12 -rotate-90" aria-hidden="true">
            <circle cx="22" cy="22" r={r} fill="none" stroke="var(--surface-hover)" strokeWidth="3.5" />
            <circle
              cx="22"
              cy="22"
              r={r}
              fill="none"
              stroke={strokeVar}
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeDasharray={circ}
              strokeDashoffset={dashOffset}
              style={{ transition: "stroke-dashoffset 450ms ease" }}
            />
          </svg>
          <span className="absolute font-mono text-[9px] font-medium tabular-nums text-faint">{Math.round(clamped)}</span>
        </div>
      </div>
      <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-surface-hover">
        <div
          className={`h-full rounded-full transition-all duration-300 ${barTone(clamped)}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
      <div className="mt-2 truncate font-mono text-[10px] text-faint">{subText}</div>
    </div>
  );
}

export function ServerControlPanel() {
  const [view, setView] = useState<ViewKey>("overview");
  const [selectedDashboardNodeId, setSelectedDashboardNodeId] = useState<string>("active");
  const [resourceModal, setResourceModal] = useState<{ kind: "database" | "storage" | "redis"; index: number; isNew: boolean } | null>(null);
  const [resourceInfoModal, setResourceInfoModal] = useState<{ title: string; body: string } | null>(null);
  const [dnsModalOpen, setDnsModalOpen] = useState(false);
  const [gitRepoModalOpen, setGitRepoModalOpen] = useState(false);
  const [nodeModal, setNodeModal] = useState<{ index: number; isNew: boolean } | null>(null);
  const [nodeDetailId, setNodeDetailId] = useState<string | null>(null);
  const [nodeSearch, setNodeSearch] = useState("");
  const [nodePage, setNodePage] = useState(1);
  const [cmdPage, setCmdPage] = useState(1);
  const [cmdDetail, setCmdDetail] = useState<(typeof commands)[number] | null>(null);
  const [cancelingCmdId, setCancelingCmdId] = useState("");
  const [bootstrapBusyNodeId, setBootstrapBusyNodeId] = useState("");
  const [bootstrapResult, setBootstrapResult] = useState<{ nodeId: string; ok: boolean; steps: Array<{ step: string; ok: boolean; detail: string }> } | null>(null);
  const [cmdFilter, setCmdFilter] = useState<"all" | "pending" | "running" | "completed" | "failed">("all");
  const [cmdSearch, setCmdSearch] = useState<string>("");
  const [sshBusyNodeId, setSshBusyNodeId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingKey, setTestingKey] = useState<string>("");
  const [runningAction, setRunningAction] = useState<string>("");
  const [syncingAction, setSyncingAction] = useState<string>("");
  const [matrixLoading, setMatrixLoading] = useState(false);
  const [logsLoading, setLogsLoading] = useState(false);
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; latencyMs: number; detail: string }>>({});
  const [autoRefreshSec, setAutoRefreshSec] = useState<number>(5);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [telemetry, setTelemetry] = useState<Telemetry | null>(null);
  const [config, setRawConfig] = useState<ServerConfig | null>(null);
  const [configDirty, setConfigDirty] = useState(false);
  const configDirtyRef = useRef(false);
  const setConfig = useCallback((next: ServerConfig | null) => {
    configDirtyRef.current = true;
    setConfigDirty(true);
    setRawConfig(next);
  }, []);
  const [activeMysqlSource, setActiveMysqlSource] = useState<{
    source: "profile" | "env";
    profileId: string | null;
    host: string;
    database: string;
    sslMode: string;
  } | null>(null);
  const [activeStorageSource, setActiveStorageSource] = useState<{
    source: "profile" | "env";
    profileId: string | null;
    provider: string;
    endpoint: string;
    bucket: string;
  } | null>(null);
  const [commands, setCommands] = useState<CommandItem[]>([]);
  const [replicationStatusByDb, setReplicationStatusByDb] = useState<Record<string, { status?: string; snapshotId?: string; sourceDbName?: string; message?: string; lastError?: string | null; updatedAt?: string }>>({});
  const [replication, setReplication] = useState<ReplicationSummary | null>(null);
  const [backupMatrix, setBackupMatrix] = useState<BackupTableStatus[]>([]);
  const [fleet, setFleet] = useState<FleetNodeStatus[]>([]);
  const [fleetLoading, setFleetLoading] = useState(false);
  const [probingNodeId, setProbingNodeId] = useState<string>("");
  const [sshProbes, setSshProbes] = useState<
    Record<
      string,
      {
        ok: boolean;
        mode: string;
        checkedAt: string;
        services: Array<{ name: string; label: string; running: boolean; count: number }>;
        cronLines: string[];
        detail: string;
      }
    >
  >({});
  const [repEvents, setRepEvents] = useState<ReplicationEventItem[]>([]);
  const [repFilter, setRepFilter] = useState<"all" | "pending" | "applied" | "failed">("all");
  const [repLoading, setRepLoading] = useState(false);
  const [schedLoading, setSchedLoading] = useState(false);
  const [jobsSearch, setJobsSearch] = useState("");
  const [jobsStatusFilter, setJobsStatusFilter] = useState<"all" | "completed" | "running" | "failed" | "cancelled">("all");
  const [jobsPage, setJobsPage] = useState(1);
  const [schedData, setSchedData] = useState<{
    mysqlConnected: boolean;
    heartbeats: Array<{
      workerHost: string;
      lastTickAt: number;
      lastTickIso: string;
      status: string;
      lastError: string | null;
      freshness: "live" | "stale" | "offline";
    }>;
    agentHeartbeats?: Array<{
      nodeId: string;
      hostname: string;
      lastSeenAt: string;
      agentVersion: string;
      freshness: "live" | "stale" | "offline";
    }>;
    queueCounts: Record<string, number>;
    recentRuns: Array<{
      id: string;
      jobId: string;
      username: string;
      workerHost: string;
      status: string;
      rolesFound: number;
      attempt: number;
      durationMs: number | null;
      errorMessage: string | null;
      startedAt: string;
      finishedAt: string | null;
    }>;
  } | null>(null);
  const [logKey, setLogKey] = useState<LogKey>("co");
  const [localLogFilter, setLocalLogFilter] = useState("");
  const [logLineCount, setLogLineCount] = useState<number>(120);
  const [logLines, setLogLines] = useState<string[]>([]);
  const [syncResult, setSyncResult] = useState("");

  const loadOverview = useCallback(async (opts?: { background?: boolean; forceConfig?: boolean }) => {
    const isBg = opts?.background === true;
    if (!isBg) {
      setLoading(true);
      setError("");
    }
    try {
      const res = await fetch("/api/admin/server-control/overview", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load overview");
      setTelemetry(data.telemetry);
      if (opts?.forceConfig || !configDirtyRef.current) {
        configDirtyRef.current = false;
        setConfigDirty(false);
        setRawConfig(data.config);
      }
      setActiveMysqlSource(data.activeMysqlSource || null);
      setActiveStorageSource(data.activeStorageSource || null);
      setCommands(Array.isArray(data.recentCommands) ? data.recentCommands : []);
      if (data.replicationStatusByDb && typeof data.replicationStatusByDb === "object") setReplicationStatusByDb(data.replicationStatusByDb);
      setReplication(data.replication || null);
    } catch (err) {
      if (!isBg) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (!isBg) {
        setLoading(false);
      }
    }
  }, []);

  const loadBackupMatrix = useCallback(async () => {
    setMatrixLoading(true);
    try {
      const res = await fetch("/api/admin/mysql-backup?group=all", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load backup matrix");
      setBackupMatrix(Array.isArray(data.tables) ? data.tables : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setMatrixLoading(false);
    }
  }, []);

  const loadFleet = useCallback(async () => {
    setFleetLoading(true);
    try {
      const res = await fetch("/api/admin/server-control/nodes", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load fleet status");
      setFleet(Array.isArray(data.fleet) ? data.fleet : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setFleetLoading(false);
    }
  }, []);

  const loadSchedulerTelemetry = useCallback(async () => {
    setSchedLoading(true);
    try {
      const res = await fetch("/api/admin/server-control/scheduler", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load scheduler telemetry");
      setSchedData({
        mysqlConnected: Boolean(data.mysqlConnected),
        heartbeats: Array.isArray(data.heartbeats) ? data.heartbeats : [],
        agentHeartbeats: Array.isArray(data.agentHeartbeats) ? data.agentHeartbeats : [],
        queueCounts: data.queueCounts && typeof data.queueCounts === "object" ? data.queueCounts : {},
        recentRuns: Array.isArray(data.recentRuns) ? data.recentRuns : [],
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSchedLoading(false);
    }
  }, []);

  const loadReplicationEvents = useCallback(async () => {
    setRepLoading(true);
    try {
      const res = await fetch("/api/admin/server-control/replication", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load replication logs");
      if (data.summary) setReplication(data.summary);
      setRepEvents(Array.isArray(data.recentEvents) ? data.recentEvents : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRepLoading(false);
    }
  }, []);

  const loadLogs = useCallback(async (key: LogKey, lines: number) => {
    setLogsLoading(true);
    try {
      const res = await fetch(`/api/admin/server-control/logs?log=${key}&lines=${lines}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load logs");
      setLogLines(Array.isArray(data.lines) ? data.lines : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLogsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (autoRefreshSec <= 0) return;
    const id = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void loadOverview({ background: true });
    }, autoRefreshSec * 1000);
    return () => window.clearInterval(id);
  }, [autoRefreshSec, loadOverview]);

  useEffect(() => {
    if (view === "overview") {
      void loadFleet();
      void loadSchedulerTelemetry();
    }
    if (view === "databases" || view === "sot") {
      void loadBackupMatrix();
      void loadReplicationEvents();
      void loadSchedulerTelemetry();
    }
    if (view === "tunnel") void loadSchedulerTelemetry();
    if (view === "logs") void loadLogs(logKey, logLineCount);
    if (view === "nodes") void loadFleet();
    if (view === "scheduler" || view === "jobs_logs") void loadSchedulerTelemetry();
  }, [view, logKey, logLineCount, loadLogs, loadBackupMatrix, loadReplicationEvents, loadFleet, loadSchedulerTelemetry]);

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
      configDirtyRef.current = false;
      setConfigDirty(false);
      setRawConfig(data);
      const savedMsg = data.u3Mirrored
        ? "Configuration saved and mirrored to U3 (encrypted)."
        : "Configuration saved to encrypted bootstrap store.";
      setNotice(savedMsg);
      toastSuccess("Config Saved", savedMsg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      toastError("Save Failed", msg);
    } finally {
      setSaving(false);
    }
  }

  async function persistActivePrimary(
    segment: "database" | "storage" | "redis",
    id: string,
    label: string,
  ) {
    if (!config) return;
    const nextConfig: ServerConfig =
      segment === "database"
        ? { ...config, activePrimaryDatabaseId: id }
        : segment === "storage"
          ? { ...config, activePrimaryStorageId: id }
          : { ...config, activePrimaryRedisId: id };
    setConfig(nextConfig);
    setSaving(true);
    setNotice("");
    setError("");
    try {
      const res = await fetch("/api/admin/server-control/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(nextConfig),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save active primary");
      configDirtyRef.current = false;
      setConfigDirty(false);
      setRawConfig(data);
      const msg = id
        ? `${label} tersimpan sebagai Active Primary (${segment}).`
        : `Active Primary ${segment} dikembalikan ke env default.`;
      setNotice(msg);
      toastSuccess("Primary Saved", msg);
      await loadOverview({ background: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      toastError("Save Primary Failed", msg);
    } finally {
      setSaving(false);
    }
  }

  async function runJobQueueAction(action: "retry" | "cancel", jobId: string) {
    if (!jobId) return;
    setRunningAction(`job:${action}:${jobId}`);
    setNotice("");
    setError("");
    try {
      const res = await fetch("/api/admin/server-control/scheduler", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, jobId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Failed to ${action} job`);
      const msg =
        action === "cancel"
          ? `Job ${jobId} dibatalkan (${data.affected ?? 0} row).`
          : `Job ${jobId} dijadwalkan ulang untuk retry (${data.affected ?? 0} row).`;
      setNotice(msg);
      toastSuccess("Job Action Done", msg);
      await loadSchedulerTelemetry();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      toastError("Job Action Failed", msg);
    } finally {
      setRunningAction("");
    }
  }

  async function toggleNodeDaemon(nodeId: string, daemon: CronFileKey) {
    if (!config) return;
    const nextNodes = config.nodes.map((n) => {
      if (n.id !== nodeId) return n;
      const current = Array.isArray(n.cronFiles) ? n.cronFiles : ["server-control-agent" as CronFileKey];
      const exists = current.includes(daemon);
      const updated = exists ? current.filter((d) => d !== daemon) : [...current, daemon];
      return { ...n, cronFiles: updated };
    });
    const nextConfig = { ...config, nodes: nextNodes };
    setConfig(nextConfig);
    setConfigDirty(true);
    configDirtyRef.current = true;
    try {
      const res = await fetch("/api/admin/server-control/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(nextConfig),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save daemon toggle");
      setRawConfig(data);
      setConfigDirty(false);
      configDirtyRef.current = false;
      toastSuccess("Daemon Updated", `${daemon} updated on ${nodeId}.`);
    } catch (err) {
      toastError("Daemon Update Failed", err instanceof Error ? err.message : String(err));
    }
  }

  async function runCommand(action: string, targetNodeId = "vps-1", params?: Record<string, unknown>) {
    setRunningAction(`${action}:${targetNodeId}`);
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
      const agentHb = schedData?.agentHeartbeats?.find((a) => a.nodeId === targetNodeId);
      const agentOffline = targetNodeId !== "all" && (!agentHb || agentHb.freshness !== "live");
      const okMsg = agentOffline
        ? `Queued: ${action} (${data.command?.id || "ok"}). Agent di ${targetNodeId} sedang offline/stale sehingga eksekusi menunggu server-control-agent aktif.`
        : `Queued command: ${action} (${data.command?.id || "ok"})`;
      setNotice(okMsg);
      if (agentOffline) {
        toastSuccess("Command Queued (Agent Offline)", okMsg);
      } else {
        toastSuccess("Command Queued", okMsg);
      }
      await loadOverview({ background: true });
      if (
        action === "replication.full_sync" ||
        action === "replication.catch_up" ||
        action === "storage.clone_empty" ||
        action === "redis.clone_empty"
      ) {
        await loadReplicationEvents();
      }
      if (view === "scheduler") {
        await loadSchedulerTelemetry();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      toastError("Command Failed", msg);
    } finally {
      setRunningAction("");
    }
  }

  async function probeNodeServices(nodeId: string) {
    setProbingNodeId(nodeId);
    setNotice("");
    setError("");
    try {
      const res = await fetch("/api/admin/server-control/nodes/provision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "probe_services", nodeId }),
      });
      const data = await res.json();
      setSshProbes((prev) => ({
        ...prev,
        [nodeId]: {
          ok: Boolean(data.ok),
          mode: String(data.mode || "local"),
          checkedAt: String(data.checkedAt || new Date().toISOString()),
          services: Array.isArray(data.services) ? data.services : [],
          cronLines: Array.isArray(data.cronLines) ? data.cronLines : [],
          detail: String(data.detail || (res.ok ? "Probe succeeded" : "Probe failed")),
        },
      }));
      if (!res.ok || !data.ok) {
        const msg = data.detail || data.error || "Live service probe failed.";
        setError(msg);
        toastError("Probe Failed", msg);
      } else {
        setNotice(data.detail || `Live service probe finished for ${nodeId}.`);
        toastSuccess("SSH Probe Complete", data.detail || `${nodeId} updated`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      toastError("Probe Failed", msg);
    } finally {
      setProbingNodeId("");
    }
  }

  async function syncWorkerAndCron(
    workerAction: "start" | "restart" | "stop",
    nodeId: string,
    cronFiles?: string[],
  ) {
    setRunningAction(`worker.${workerAction}:${nodeId}`);
    setNotice("");
    setError("");
    try {
      const res = await fetch("/api/admin/server-control/nodes/provision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sync_worker_cron",
          nodeId,
          workerAction,
          cronFiles,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to sync worker and crontab");
      const cronOk = Boolean(data.cron?.ok);
      const okMsg = cronOk
        ? `Worker ${workerAction} queued (${data.command?.id || "ok"}) + crontab block synced (${data.cron?.mode || "local"}).`
        : `Worker ${workerAction} queued (${data.command?.id || "ok"}), tapi sinkron crontab gagal: ${data.cron?.detail || "unknown error"}.`;
      setNotice(okMsg);
      toastSuccess(cronOk ? "Worker & Cron Synced" : "Worker Queued (Cron Warning)", okMsg);
      await loadOverview({ background: true });
      await loadSchedulerTelemetry();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      toastError("Worker Action Failed", msg);
    } finally {
      setRunningAction("");
    }
  }

  async function testConnection(
    type: "database" | "object_storage" | "redis",
    id?: string,
    profile?: Record<string, unknown>,
  ) {
    const key = type === "redis" ? "redis" : `${type}:${id || "draft"}`;
    setTestingKey(key);
    setNotice("");
    setError("");
    try {
      const res = await fetch("/api/admin/server-control/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, id, ...(profile ? { profile } : {}) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Connection test failed");
      const warn = Array.isArray(data.warnings) && data.warnings.length > 0 ? ` | ${data.warnings.join(" ")}` : "";
      setTestResults((prev) => ({
        ...prev,
        [key]: { ok: Boolean(data.ok), latencyMs: Number(data.latencyMs || 0), detail: String(data.detail || "") },
      }));
      if (data.ok) {
        const msg = `${data.detail} (${data.latencyMs} ms)${warn}`;
        setNotice(msg);
        toastSuccess("Connection OK", msg);
      } else {
        const msg = `${data.detail} (${data.latencyMs} ms)`;
        setError(msg);
        toastError("Connection Failed", msg);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setTestResults((prev) => ({ ...prev, [key]: { ok: false, latencyMs: 0, detail: msg } }));
      setError(msg);
      toastError("Connection Error", msg);
    } finally {
      setTestingKey("");
    }
  }

  async function triggerMysqlBackup(action: "backup" | "restore", dryRun: boolean) {
    const key = `${action}:${dryRun ? "dry" : "live"}`;
    setSyncingAction(key);
    setSyncResult("Running...");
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
      const msg = `${action.toUpperCase()} completed (${Array.isArray(data.items) ? data.items.length : 0} tables).`;
      setSyncResult(msg);
      toastSuccess("Sync Complete", msg);
      await loadBackupMatrix();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      toastError("Sync Failed", msg);
      setSyncResult("");
    } finally {
      setSyncingAction("");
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

  const runningServicesCount = telemetry ? telemetry.services.filter((s) => s.running).length : 0;

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5 px-4 py-5 sm:px-6">
      <header className="relative flex flex-wrap items-start justify-between gap-4 rounded-lg border border-border bg-card px-5 py-4 shadow-sm">
        <HudCorners />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-base font-semibold tracking-tight text-foreground">Server Control Panel</h1>
            {telemetry ? (
              <>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                    telemetry.buildLockPresent
                      ? "border-destructive-border bg-destructive-soft text-destructive"
                      : "border-success-border bg-success-soft text-success"
                  }`}
                >
                  <span className={`size-2 rounded-full ${telemetry.buildLockPresent ? "bg-destructive animate-pulse" : "bg-success animate-pulse"}`} />
                  {telemetry.buildLockPresent ? "Build Lock Active" : "Online"}
                </span>
                {telemetry.activeNodeLabel ? (
                  <span className="rounded-full border border-info-border bg-info-soft px-2.5 py-0.5 text-[11px] font-medium text-info">
                    Active: {telemetry.activeNodeLabel}
                  </span>
                ) : null}
                {telemetry.failoverActive ? (
                  <span className="rounded-full border border-destructive-border bg-destructive-soft px-2.5 py-0.5 text-[11px] font-medium text-destructive">
                    Failover Active
                  </span>
                ) : null}
              </>
            ) : null}
          </div>
          <p className="mt-1.5 truncate font-mono text-[11px] text-faint">
            {telemetry
              ? `${telemetry.hostname}  •  ${telemetry.osType} ${telemetry.osRelease} (${telemetry.arch})  •  Node ${telemetry.nodeVersion}  •  v${telemetry.appVersion}`
              : "Loading host telemetry..."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Auto refresh interval"
            value={autoRefreshSec}
            onChange={(e) => setAutoRefreshSec(Number(e.target.value))}
            className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground transition-colors focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
          >
            <option value={0}>Auto: Off</option>
            <option value={10}>Auto: 10s</option>
            <option value={30}>Auto: 30s</option>
          </select>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadOverview()}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-[var(--border-strong)] hover:bg-surface-hover disabled:opacity-50"
          >
            {loading ? (
              <span
                aria-hidden="true"
                className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent"
              />
            ) : null}
            {loading ? "Refreshing..." : "Refresh"}
          </button>
          <button
            type="button"
            disabled={saving || !config}
            onClick={() => void saveConfig()}
            className="rounded-md bg-brand px-3.5 py-1.5 text-xs font-medium text-brand-foreground transition-colors hover:bg-brand-200 disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save Config"}
          </button>
        </div>
      </header>

      {notice ? (
        <div className="rounded-md border border-brand-border bg-brand-soft px-3.5 py-2.5 text-xs font-medium text-brand-text">{notice}</div>
      ) : null}
      {error ? (
        <div className="rounded-md border border-destructive-border bg-destructive-soft px-3 py-2 text-xs text-destructive">{error}</div>
      ) : null}

      <nav aria-label="Server control mobile navigation" className="flex gap-1.5 overflow-x-auto pb-1 lg:hidden">
        {NAV_GROUPS.flatMap((g) => g.items).map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setView(item.key)}
            className={`shrink-0 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
              view === item.key
                ? "border-brand-border bg-brand-soft text-brand-text"
                : "border-border bg-card text-faint hover:border-[var(--border-strong)] hover:bg-surface-hover hover:text-foreground"
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      <div className="grid gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
        <aside className="hidden flex-col gap-4 rounded-lg border border-border bg-card p-3.5 lg:sticky lg:top-4 lg:flex lg:self-start">
          {NAV_GROUPS.map((group) => (
            <div key={group.title} className="flex flex-col gap-1">
              <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-faint">
                {group.title}
              </div>
              {group.items.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setView(item.key)}
                  className={`rounded-md border px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                    view === item.key
                      ? "border-brand-border bg-brand-soft text-brand-text"
                      : "border-transparent text-faint hover:bg-surface-hover hover:text-foreground"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          ))}
        </aside>

        <main className="min-w-0 flex-1">
          {loading && !telemetry ? (
            <div className="rounded-md border border-border bg-card p-6 text-xs text-faint">
              Loading server metrics...
            </div>
          ) : null}

          {view === "overview" && telemetry ? (
            <div className="flex flex-col gap-4">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-4 py-2.5">
                <div className="min-w-0 flex flex-col gap-0.5 text-xs sm:flex-row sm:items-center sm:gap-2">
                  <span className="font-medium text-foreground">Cluster Node Scope</span>
                  <span className="truncate font-mono text-[10px] text-faint">
                    (Active DB, Object Storage &amp; Redis tetap mengikuti SOT Database &amp; Storage)
                  </span>
                </div>
                {(() => {
                  const liveHostFleet = fleet.find((f) => f.isCurrentHost);
                  const liveTunnelNode = fleet.find((f) => f.node.id === (config?.tunnel.activeNodeId || "") && f.freshness === "live");
                  const effectiveActiveId = liveHostFleet?.node.id || liveTunnelNode?.node.id || config?.tunnel.activeNodeId || telemetry.hostname;
                  return (
                    <select
                      aria-label="Dashboard node or cluster filter"
                      value={selectedDashboardNodeId}
                      onChange={(e) => setSelectedDashboardNodeId(e.target.value)}
                      className="w-full min-w-0 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground sm:w-auto"
                    >
                      <option value="active">Active Node (Auto · {effectiveActiveId})</option>
                      <option value="cluster">Cluster (All Nodes · {config?.nodes.length || 1} VPS)</option>
                      {(config?.nodes || []).map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.name} ({n.id} · {n.role})
                        </option>
                      ))}
                    </select>
                  );
                })()}
              </div>
              {(() => {
                const snaps = fleet.filter((f) => f.snapshot);
                const liveHostFleet = fleet.find((f) => f.isCurrentHost);
                const liveTunnelNode = fleet.find((f) => f.node.id === (config?.tunnel.activeNodeId || "") && f.freshness === "live");
                const selectedFleet =
                  selectedDashboardNodeId === "active"
                    ? liveHostFleet || liveTunnelNode || fleet.find((f) => f.node.id === (config?.tunnel.activeNodeId || ""))
                    : selectedDashboardNodeId === "cluster"
                      ? null
                      : fleet.find((f) => f.node.id === selectedDashboardNodeId);
                const isCluster = selectedDashboardNodeId === "cluster";
                const avg = (vals: number[]) => (vals.length > 0 ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : 0);
                const cpuPct = isCluster
                  ? (snaps.length > 0 ? avg(snaps.map((f) => f.snapshot!.cpuUsagePct)) : telemetry.cpuUsagePct)
                  : (selectedFleet?.snapshot ? selectedFleet.snapshot.cpuUsagePct : selectedFleet && !selectedFleet.isCurrentHost ? 0 : telemetry.cpuUsagePct);
                const cpuSub = isCluster
                  ? `${snaps.length || 1}/${Math.max(fleet.length, config?.nodes.length || 1)} nodes reporting avg CPU`
                  : selectedFleet?.snapshot
                    ? `${selectedFleet.snapshot.cpuCount} cores | Load ${selectedFleet.snapshot.loadAvg1m} / ${selectedFleet.snapshot.loadAvg5m} / ${selectedFleet.snapshot.loadAvg15m} (${selectedFleet.freshness})`
                    : selectedFleet && !selectedFleet.isCurrentHost
                      ? `Snapshot belum tersedia (${selectedFleet.freshness})`
                      : `${telemetry.cpuCount} cores | Load ${telemetry.loadAvg1m} / ${telemetry.loadAvg5m} / ${telemetry.loadAvg15m}`;
                const memPct = isCluster
                  ? (snaps.length > 0 ? avg(snaps.map((f) => f.snapshot!.usedMemPct)) : telemetry.usedMemPct)
                  : (selectedFleet?.snapshot ? selectedFleet.snapshot.usedMemPct : selectedFleet && !selectedFleet.isCurrentHost ? 0 : telemetry.usedMemPct);
                const memSub = isCluster
                  ? `${snaps.length || 1} node(s) avg RAM utilization`
                  : selectedFleet?.snapshot
                    ? `${fmtBytes(selectedFleet.snapshot.usedMemBytes)} / ${fmtBytes(selectedFleet.snapshot.totalMemBytes)} | Swap ${selectedFleet.snapshot.swapUsedPct}%`
                    : selectedFleet && !selectedFleet.isCurrentHost
                      ? `Node offline / belum ada heartbeat`
                      : `${fmtBytes(telemetry.usedMemBytes)} / ${fmtBytes(telemetry.totalMemBytes)} | Swap ${telemetry.swapUsedPct}%`;
                const diskPct = isCluster
                  ? (snaps.length > 0 ? avg(snaps.map((f) => f.snapshot!.diskUsedPct)) : telemetry.diskUsedPct)
                  : (selectedFleet?.snapshot ? selectedFleet.snapshot.diskUsedPct : selectedFleet && !selectedFleet.isCurrentHost ? 0 : telemetry.diskUsedPct);
                const diskSub = isCluster
                  ? `${snaps.length || 1} node(s) avg root disk usage`
                  : selectedFleet?.snapshot
                    ? `${fmtBytes(selectedFleet.snapshot.diskUsedBytes)} / ${fmtBytes(selectedFleet.snapshot.diskTotalBytes)}`
                    : selectedFleet && !selectedFleet.isCurrentHost
                      ? `Node offline / belum ada heartbeat`
                      : `${fmtBytes(telemetry.diskUsedBytes)} / ${fmtBytes(telemetry.diskTotalBytes)} (${fmtBytes(telemetry.diskFreeBytes)} free)`;
                return (
                  <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <MeterCard label={isCluster ? "Cluster Avg CPU" : "CPU Usage"} valueText={`${cpuPct}%`} subText={cpuSub} pct={cpuPct} />
                    <MeterCard label={isCluster ? "Cluster Avg RAM" : "Memory (RAM)"} valueText={`${memPct}%`} subText={memSub} pct={memPct} />
                    <MeterCard label={isCluster ? "Cluster Avg Disk" : "Disk Usage (/)"} valueText={`${diskPct}%`} subText={diskSub} pct={diskPct} />
                <MeterCard
                  label="MySQL SOT"
                  valueText={telemetry.mysqlReachable ? `${telemetry.mysqlLatencyMs ?? 0} ms` : "Offline"}
                  subText={
                    telemetry.mysqlReachable
                      ? `${telemetry.mysqlTableCount ?? 0} tables | ${fmtBytes(telemetry.mysqlSizeBytes ?? 0)} | Conn ${telemetry.mysqlConnections ?? "-"}`
                      : telemetry.mysqlEnabled
                        ? "Connection failed"
                        : "Disabled"
                  }
                  pct={telemetry.mysqlReachable ? Math.min(100, Math.round(((telemetry.mysqlLatencyMs ?? 0) / 1000) * 100)) : 100}
                />
                  </div>
                );
              })()}

              <section className="grid gap-3 md:grid-cols-3" aria-label="Active infrastructure telemetry">
                {(() => {
                  const storageProbe = telemetry.profileProbes.find(
                    (pr) => pr.kind === "object_storage" && (!activeStorageSource?.profileId || pr.id === activeStorageSource.profileId),
                  ) || telemetry.profileProbes.find((pr) => pr.kind === "object_storage");
                  const redisProbe = telemetry.profileProbes.find((pr) => pr.kind === "redis");
                  return (
                    <>
                      <div className="relative rounded-lg border border-border bg-card p-4 transition-colors hover:border-brand-border">
                        <HudCorners />
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-faint">Active Database</span>
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${telemetry.mysqlReachable ? "border-success-border bg-success-soft text-success" : "border-destructive-border bg-destructive-soft text-destructive"}`}>
                            {telemetry.mysqlReachable ? `${telemetry.mysqlLatencyMs ?? 0} ms` : "DOWN"}
                          </span>
                        </div>
                        <div className="mt-2 truncate font-mono text-xs font-semibold text-foreground">
                          {activeMysqlSource ? `${activeMysqlSource.host} / ${activeMysqlSource.database}` : "MySQL (.env.mysql)"}
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-faint">
                          <span className="rounded border border-brand-border bg-brand-soft px-1.5 py-0.5 text-brand-text">
                            {activeMysqlSource?.source === "profile" ? "PROFILE" : "ENV"}
                          </span>
                          <span>SSL: {activeMysqlSource?.sslMode || "env"}</span>
                          <span>• {telemetry.mysqlTableCount ?? "-"} tbl</span>
                          <span>• {telemetry.mysqlSizeBytes ? fmtBytes(telemetry.mysqlSizeBytes) : "-"}</span>
                          <span>• {telemetry.mysqlConnections ?? "-"} conn</span>
                        </div>
                      </div>

                      <div className="relative rounded-lg border border-border bg-card p-4 transition-colors hover:border-brand-border">
                        <HudCorners />
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-faint">Active Object Storage</span>
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${storageProbe ? (storageProbe.ok ? "border-success-border bg-success-soft text-success" : "border-destructive-border bg-destructive-soft text-destructive") : telemetry.u3Enabled ? "border-info-border bg-info-soft text-info" : "border-border bg-surface-hover text-faint"}`}>
                            {storageProbe ? (storageProbe.ok ? `${storageProbe.latencyMs} ms` : "ERROR") : telemetry.u3Enabled ? "READY" : "OFF"}
                          </span>
                        </div>
                        <div className="mt-2 truncate font-mono text-xs font-semibold text-foreground">
                          {activeStorageSource?.bucket ? `${activeStorageSource.provider.toUpperCase()} / ${activeStorageSource.bucket}` : "U3 Storage"}
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-faint">
                          <span className="rounded border border-brand-border bg-brand-soft px-1.5 py-0.5 text-brand-text">
                            {activeStorageSource?.source === "profile" ? "PROFILE" : "ENV"}
                          </span>
                          <span className="truncate">{storageProbe?.detail || activeStorageSource?.endpoint || "No active probe yet"}</span>
                        </div>
                      </div>

                      <div className="relative rounded-lg border border-border bg-card p-4 transition-colors hover:border-brand-border">
                        <HudCorners />
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-faint">Active Redis Cache</span>
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${redisProbe ? (redisProbe.ok ? "border-success-border bg-success-soft text-success" : "border-destructive-border bg-destructive-soft text-destructive") : config?.redis.enabled ? "border-warning-border bg-warning-soft text-warning" : "border-border bg-surface-hover text-faint"}`}>
                            {redisProbe ? (redisProbe.ok ? `${redisProbe.latencyMs} ms` : "ERROR") : config?.redis.enabled ? "FAIL-OPEN" : "DISABLED"}
                          </span>
                        </div>
                        <div className="mt-2 truncate font-mono text-xs font-semibold text-foreground">
                          {config?.redis.enabled && config.redis.host ? `${config.redis.host}:${config.redis.port}` : "Redis Fail-Open (Off)"}
                        </div>
                        <div className="mt-2 truncate font-mono text-[10px] text-faint">
                          {redisProbe?.detail || (config?.redis.enabled ? "TTL cache active for overview telemetry" : "Enable in Databases & Storage to cache telemetry")}
                        </div>
                      </div>
                    </>
                  );
                })()}
              </section>

              <div className="grid gap-4 xl:grid-cols-2">
                <section className="rounded-lg border border-border bg-card p-5 transition-colors duration-150">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-xs font-semibold uppercase tracking-wide text-faint">
                      CPU / RAM / Disk Trend (%)
                    </h2>
                    <div className="flex items-center gap-2">
                      {autoRefreshSec > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-success-border bg-success-soft px-2 py-0.5 font-mono text-[9px] font-semibold uppercase text-success">
                          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-success" />
                          Live {autoRefreshSec}s
                        </span>
                      ) : null}
                      <span className="text-[11px] text-faint tabular-nums">{telemetry.history.length} samples</span>
                    </div>
                  </div>
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={telemetry.history}>
                        <defs>
                          <linearGradient id="coCpuGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="var(--chart-1)" stopOpacity={0.28} />
                            <stop offset="95%" stopColor="var(--chart-1)" stopOpacity={0} />
                          </linearGradient>
                          <linearGradient id="coMemGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="var(--chart-2)" stopOpacity={0.24} />
                            <stop offset="95%" stopColor="var(--chart-2)" stopOpacity={0} />
                          </linearGradient>
                          <linearGradient id="coDiskGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="var(--chart-3)" stopOpacity={0.20} />
                            <stop offset="95%" stopColor="var(--chart-3)" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border-strong)" strokeOpacity={0.35} />
                        <XAxis dataKey="ts" tick={{ fontSize: 10, fill: "var(--faint)" }} axisLine={{ stroke: "var(--border)" }} tickLine={false} />
                        <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: "var(--faint)" }} axisLine={false} tickLine={false} width={30} />
                        <Tooltip contentStyle={{ backgroundColor: "var(--popover)", borderColor: "var(--border-strong)", borderRadius: "8px", color: "var(--popover-foreground)", fontSize: "12px", boxShadow: "0 8px 24px rgb(0 0 0 / 0.25)" }} />
                        <Area type="monotone" dataKey="cpuPct" name="CPU %" stroke="var(--chart-1)" fill="url(#coCpuGrad)" strokeWidth={2} isAnimationActive animationDuration={420} animationEasing="ease-in-out" />
                        <Area type="monotone" dataKey="memPct" name="RAM %" stroke="var(--chart-2)" fill="url(#coMemGrad)" strokeWidth={2} isAnimationActive animationDuration={420} animationEasing="ease-in-out" />
                        <Area type="monotone" dataKey="diskPct" name="Disk %" stroke="var(--chart-3)" fill="url(#coDiskGrad)" strokeWidth={1.75} isAnimationActive animationDuration={420} animationEasing="ease-in-out" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </section>

                <section className="rounded-lg border border-border bg-card p-5 transition-colors duration-150">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-xs font-semibold uppercase tracking-wide text-faint">
                      MySQL Latency (ms) & Node RSS (MB)
                    </h2>
                    <span className="text-[11px] text-faint">PID {telemetry.pid}</span>
                  </div>
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={telemetry.history}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border-strong)" strokeOpacity={0.35} />
                        <XAxis dataKey="ts" tick={{ fontSize: 10, fill: "var(--faint)" }} axisLine={{ stroke: "var(--border)" }} tickLine={false} />
                        <YAxis tick={{ fontSize: 10, fill: "var(--faint)" }} axisLine={false} tickLine={false} width={36} />
                        <Tooltip contentStyle={{ backgroundColor: "var(--popover)", borderColor: "var(--border-strong)", borderRadius: "8px", color: "var(--popover-foreground)", fontSize: "12px", boxShadow: "0 8px 24px rgb(0 0 0 / 0.25)" }} />
                        <Line type="monotone" dataKey="mysqlRttMs" name="MySQL RTT ms" stroke="var(--chart-1)" strokeWidth={2} dot={false} activeDot={{ r: 4, fill: "var(--chart-1)" }} isAnimationActive animationDuration={420} animationEasing="ease-in-out" />
                        <Line type="monotone" dataKey="rssMb" name="Node RSS MB" stroke="var(--chart-3)" strokeWidth={2} dot={false} activeDot={{ r: 4, fill: "var(--chart-3)" }} isAnimationActive animationDuration={420} animationEasing="ease-in-out" />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </section>
              </div>

              <div className="grid gap-4 xl:grid-cols-2">
                <section className="rounded-lg border border-border bg-card p-5 transition-colors duration-150">
                  <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-faint">
                    Server Information
                  </h2>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                    <dt className="text-faint">Hostname</dt>
                    <dd className="truncate text-right font-medium text-foreground">{telemetry.hostname}</dd>
                    <dt className="text-faint">OS / Kernel</dt>
                    <dd className="truncate text-right font-medium text-foreground">{telemetry.osType} {telemetry.osRelease}</dd>
                    <dt className="text-faint">Architecture</dt>
                    <dd className="text-right font-medium text-foreground">{telemetry.arch}</dd>
                    <dt className="text-faint">CPU Model</dt>
                    <dd className="truncate text-right font-medium text-foreground">{telemetry.cpuModel}</dd>
                    <dt className="text-faint">Uptime</dt>
                    <dd className="text-right font-medium tabular-nums text-foreground">{fmtUptime(telemetry.uptimeSec)}</dd>
                    <dt className="text-faint">Timezone</dt>
                    <dd className="text-right font-medium text-foreground">{telemetry.timezone}</dd>
                    <dt className="text-faint">Node Heap</dt>
                    <dd className="text-right font-medium tabular-nums text-foreground">{fmtBytes(telemetry.heapUsedBytes)} / {fmtBytes(telemetry.heapTotalBytes)}</dd>
                    <dt className="text-faint">MySQL Version</dt>
                    <dd className="truncate text-right font-medium text-foreground">{telemetry.mysqlVersion || "-"}</dd>
                    <dt className="text-faint">Swap Usage</dt>
                    <dd className="text-right font-medium tabular-nums text-foreground">{fmtBytes(telemetry.swapUsedBytes)} / {fmtBytes(telemetry.swapTotalBytes)}</dd>
                    <dt className="text-faint">Replication Outbox</dt>
                    <dd className="text-right font-medium tabular-nums text-foreground">{replication?.pending ?? 0} pending / {replication?.failed ?? 0} failed</dd>
                  </dl>
                </section>

                <section className="rounded-lg border border-border bg-card p-5 transition-colors duration-150">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-xs font-semibold uppercase tracking-wide text-faint">
                      Service Status
                    </h2>
                    <span className="text-[11px] text-faint">
                      {runningServicesCount}/{telemetry.services.length} running
                    </span>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {telemetry.services.map((svc) => (
                      <div key={svc.name} className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-xs">
                        <div className="min-w-0">
                          <div className="truncate font-medium text-foreground">{svc.label}</div>
                          <div className="truncate text-[11px] text-faint">{svc.detail}</div>
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-medium">
                          <span className={`size-1.5 rounded-full ${svc.running ? "bg-primary" : "bg-destructive"}`} />
                          {svc.running ? `UP (${svc.count})` : "DOWN"}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              </div>

              <div className="grid gap-4 xl:grid-cols-2">
                <section className="rounded-lg border border-border bg-card p-5 transition-colors duration-150">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-xs font-semibold uppercase tracking-wide text-faint">
                      Registered Profiles Health
                    </h2>
                    <span className="text-[11px] text-faint">
                      {telemetry.profileProbes.length} probed
                    </span>
                  </div>
                  {telemetry.profileProbes.length === 0 ? (
                    <div className="text-xs text-faint">
                      Belum ada profil DB / Object Storage / Redis aktif yang di-probe otomatis.
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {telemetry.profileProbes.map((item) => (
                        <div key={`${item.kind}-${item.id}`} className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-xs">
                          <div className="min-w-0">
                            <div className="truncate font-medium text-foreground">{item.name}</div>
                            <div className="truncate font-mono text-[11px] text-faint">{item.target}</div>
                          </div>
                          <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-medium tabular-nums">
                            <span className={`size-1.5 rounded-full ${item.ok ? "bg-primary" : "bg-destructive"}`} />
                            {item.ok ? `UP (${item.latencyMs}ms)` : "DOWN"}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="rounded-lg border border-border bg-card p-5 transition-colors duration-150">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-xs font-semibold uppercase tracking-wide text-faint">
                      Cluster Nodes Health
                    </h2>
                    <span className="text-[11px] text-faint">
                      {telemetry.lastSyncAt ? `Sync: ${telemetry.lastSyncAt.slice(11, 19)}Z` : "Sync: -"}
                    </span>
                  </div>
                  {telemetry.nodeProbes.length === 0 ? (
                    <div className="text-xs text-faint">
                      Belum ada node VPS yang terdaftar.
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {telemetry.nodeProbes.map((node) => (
                        <div key={node.id} className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-xs">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 font-medium text-foreground">
                              <span className="truncate">{node.name}</span>
                              {node.isCurrentHost ? (
                                <span className="rounded border border-border bg-surface-hover px-1.5 py-0.5 text-[10px]">
                                  THIS HOST
                                </span>
                              ) : null}
                            </div>
                            <div className="truncate text-[11px] text-faint">
                              {node.role} | {node.egressIp || node.host || "-"} | {node.detail}
                            </div>
                          </div>
                          <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-medium tabular-nums">
                            <span className={`size-1.5 rounded-full ${node.ok ? "bg-primary" : "bg-destructive"}`} />
                            {node.ok ? (node.latencyMs !== null ? `UP (${node.latencyMs}ms)` : "UP") : "DOWN"}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </div>
          ) : null}

          {view === "services" && telemetry ? (
            <section className="rounded-lg border border-border bg-card p-5 transition-colors duration-150">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-medium text-foreground">Services & Safe Process Control</h2>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => void runCommand("tunnel.restart", config?.tunnel.activeNodeId || config?.nodes[0]?.id || "vps-1")} className="rounded-md border border-border px-2.5 py-1 text-xs font-medium hover:bg-surface-hover">Restart Active Tunnel</button>
                  <button type="button" onClick={() => void runCommand("tunnel.stop", config?.tunnel.activeNodeId || "vps-1")} className="rounded-md border border-border px-2.5 py-1 text-xs font-medium text-destructive hover:bg-destructive/10">Stop Tunnel</button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-faint">
                      <th className="py-2 pr-3 font-medium">Service</th>
                      <th className="py-2 pr-3 font-medium">Status</th>
                      <th className="py-2 pr-3 font-medium">Processes</th>
                      <th className="py-2 pr-3 font-medium">Detail</th>
                      <th className="py-2 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {telemetry.services.map((svc) => {
                      const targetNode = config?.tunnel.activeNodeId || config?.nodes[0]?.id || "vps-1";
                      const svcKey = svc.name.toLowerCase().includes("cloudflared")
                        ? "cloudflared"
                        : svc.name.toLowerCase().includes("worker") || svc.name.toLowerCase().includes("scheduler")
                          ? "worker"
                          : "ui-server";
                      return (
                        <tr key={svc.name} className="border-b border-border/60">
                          <td className="py-2 pr-3 font-medium text-foreground">{svc.label}</td>
                          <td className="py-2 pr-3">
                            <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${svc.running ? "border-success-border bg-success-soft text-success" : "border-border bg-surface-hover text-faint"}`}>
                              {svc.running ? "Running" : "Stopped"}
                            </span>
                          </td>
                          <td className="py-2 pr-3 tabular-nums">{svc.count}</td>
                          <td className="py-2 pr-3 text-faint">{svc.detail}</td>
                          <td className="py-2 text-right">
                            <div className="inline-flex flex-wrap justify-end gap-1">
                              {!svc.running ? (
                                <button type="button" disabled={Boolean(runningAction)} onClick={() => void runCommand("service.start", targetNode, { service: svcKey })} className="rounded border border-border px-2 py-0.5 text-[10px] font-medium hover:bg-surface-hover disabled:opacity-50">Start</button>
                              ) : null}
                              <button type="button" disabled={Boolean(runningAction)} onClick={() => void runCommand("service.restart", targetNode, { service: svcKey })} className="rounded border border-border px-2 py-0.5 text-[10px] font-medium hover:bg-surface-hover disabled:opacity-50">Restart</button>
                              {svc.running ? (
                                <button type="button" disabled={Boolean(runningAction)} onClick={() => void runCommand("service.stop", targetNode, { service: svcKey })} className="rounded border border-destructive-border bg-destructive-soft px-2 py-0.5 text-[10px] font-medium text-destructive hover:opacity-90 disabled:opacity-50">Stop</button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          {view === "databases" && config ? (
            <div className="flex flex-col gap-4">
              {telemetry && telemetry.profileProbes.some((p) => p.kind === "database") ? (
                <section className="mb-4 rounded-lg border border-border bg-card p-5">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-medium text-foreground">Database &amp; Storage<span className="sr-only"> (Live Database Metrics)</span></h2>
                      <p className="text-[11px] text-faint">Status live, mini chart performa, serta aksi Edit, Hapus, Test, Set Active Primary, dan Clone from Primary (jika kosong). Runtime failover note: Redis, Scheduler Policy, dan mirror config U3 dipakai otomatis.</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {config.activePrimaryDatabaseId ? (
                        <button
                          type="button"
                          onClick={() => {
                            setConfig({ ...config, activePrimaryDatabaseId: "" });
                            toastSuccess("Fallback Updated", "Active primary database reset to .env.mysql. Click Save Config.");
                          }}
                          className="rounded-md border border-border px-2.5 py-1 text-[11px] font-medium text-faint hover:bg-surface-hover"
                        >
                          Use Env (.env.mysql)
                        </button>
                      ) : null}
                      {config.activePrimaryStorageId ? (
                        <button
                          type="button"
                          onClick={() => {
                            setConfig({ ...config, activePrimaryStorageId: "" });
                            toastSuccess("Fallback Updated", "Active primary storage reset to U3_* env. Click Save Config.");
                          }}
                          className="rounded-md border border-border px-2.5 py-1 text-[11px] font-medium text-faint hover:bg-surface-hover"
                        >
                          Use Env (U3_*)
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => {
                          const idx = config.databases.length;
                          setConfig({
                            ...config,
                            databases: [
                              ...config.databases,
                              { id: `db-${Date.now()}`, name: `Database ${idx + 1}`, engine: "mysql", host: "", port: 3306, database: "", username: "", sslMode: "required", poolSize: 5, role: "standby", replicationMode: "off", enabled: true },
                            ],
                          });
                          setResourceModal({ kind: "database", index: idx, isNew: true });
                        }}
                        className="rounded-md border border-brand-border bg-brand-soft px-3 py-1 text-[11px] font-medium text-brand-text transition-colors hover:opacity-90"
                      >
                        + Add Resource
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(runningAction)}
                        onClick={() => void runCommand("replication.full_sync", config?.tunnel.activeNodeId || config?.nodes[0]?.id || "vps-1")}
                        className="rounded-md bg-brand px-2.5 py-1 text-[11px] font-medium text-brand-foreground transition-colors hover:bg-brand-200 disabled:opacity-50"
                      >
                        {runningAction.startsWith("replication.full_sync:") ? "Queueing..." : "Full Sync Replica Now"}
                      </button>
                    </div>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    {telemetry.profileProbes
                      .filter((p) => p.kind === "database")
                      .map((p) => {
                        const m = p.metrics;
                        const dbStatus = m?.status || (p.ok ? "active" : "offline");
                        const badgeCls =
                          dbStatus === "active"
                            ? "border-success-border bg-success-soft text-success"
                            : dbStatus === "stale"
                              ? "border-warning-border bg-warning-soft text-warning"
                              : dbStatus === "disabled" || dbStatus === "deactive"
                                ? "border-border bg-surface-hover text-faint"
                                : "border-destructive-border bg-destructive-soft text-destructive";
                        return (
                          <div key={p.id} className="flex flex-col gap-2 rounded-md border border-border bg-background p-3.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="truncate text-xs font-semibold text-foreground">{p.name}</div>
                                <div className="truncate font-mono text-[10px] text-faint">{p.target}</div>
                              </div>
                              <span className={`shrink-0 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${badgeCls}`}>
                                {dbStatus}
                              </span>
                            </div>
                            <div className="grid grid-cols-2 gap-x-3 gap-y-1 border-t border-border/60 pt-2 font-mono text-[11px] tabular-nums sm:grid-cols-3">
                              <div><span className="text-faint">Latency:</span> {p.latencyMs}ms</div>
                              <div><span className="text-faint">Storage:</span> {m?.storageBytes != null ? fmtBytes(m.storageBytes) : "-"}</div>
                              <div><span className="text-faint">Tables:</span> {m?.tableCount ?? "-"}</div>
                              <div><span className="text-faint">Conn:</span> {m?.connections ?? "-"}</div>
                              <div><span className="text-faint">Egress:</span> {m?.bytesSent != null ? fmtBytes(m.bytesSent) : "-"}</div>
                              <div><span className="text-faint">Ingress:</span> {m?.bytesReceived != null ? fmtBytes(m.bytesReceived) : "-"}</div>
                              <div><span className="text-faint">Uptime:</span> {m?.uptimeSec != null ? `${Math.floor(m.uptimeSec / 3600)}h` : "-"}</div>
                              <div><span className="text-faint">Queries:</span> {m?.questions != null ? m.questions.toLocaleString() : "-"}</div>
                              <div><span className="text-faint">Slow:</span> {m?.slowQueries ?? "-"}</div>
                              {m?.replicationLagSec != null ? (
                                <div className="col-span-2"><span className="text-faint">Replica Lag:</span> {m.replicationLagSec}s</div>
                              ) : null}
                            </div>
                            <div className="h-12 w-full">
                              <ResponsiveContainer width="100%" height="100%">
                                <AreaChart data={[{ t: "1", v: Math.max(1, p.latencyMs - 4) }, { t: "2", v: Math.max(1, p.latencyMs + 2) }, { t: "3", v: Math.max(1, p.latencyMs - 1) }, { t: "4", v: Math.max(1, p.latencyMs) }]}>
                                  <Area type="monotone" dataKey="v" stroke="#38bdf8" fill="#38bdf8" fillOpacity={0.14} strokeWidth={1.5} isAnimationActive animationDuration={420} />
                                </AreaChart>
                              </ResponsiveContainer>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2">
                              {(() => {
                                const dbIdx = config.databases.findIndex((d) => d.id === p.id);
                                const isActivePrimary = config.activePrimaryDatabaseId === p.id;
                                const isEmpty = m?.tableCount === 0;
                                return (
                                  <>
                                    {dbIdx >= 0 ? (
                                      <button type="button" onClick={() => setResourceModal({ kind: "database", index: dbIdx, isNew: false })} className="rounded-md border border-border px-2 py-0.5 text-[10px] font-medium hover:bg-surface-hover">Edit</button>
                                    ) : null}
                                    {dbIdx >= 0 ? (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const next = config.databases.filter((_, i) => i !== dbIdx);
                                          setConfig({ ...config, databases: next });
                                          toastSuccess("Removed", `Database ${p.name} removed from draft. Click Save Config.`);
                                        }}
                                        className="rounded-md border border-destructive-border bg-destructive-soft px-2 py-0.5 text-[10px] font-medium text-destructive hover:opacity-90"
                                      >
                                        Hapus
                                      </button>
                                    ) : null}
                                    <button type="button" onClick={() => void testConnection("database", p.id, dbIdx >= 0 ? (config.databases[dbIdx] as unknown as Record<string, unknown>) : undefined)} className="rounded-md border border-border px-2 py-0.5 text-[10px] font-medium hover:bg-surface-hover">Test</button>
                                    {!isActivePrimary && dbIdx >= 0 && p.ok && config.databases[dbIdx]?.enabled !== false ? (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          void persistActivePrimary("database", p.id, p.name);
                                        }}
                                        className="rounded-md bg-brand px-2 py-0.5 text-[10px] font-medium text-brand-foreground hover:bg-brand-200"
                                      >
                                        Set Active Primary
                                      </button>
                                    ) : null}
                                    {!isActivePrimary && isEmpty ? (
                                      <button
                                        type="button"
                                        disabled={Boolean(runningAction)}
                                        onClick={() => void runCommand("replication.full_sync", config?.tunnel.activeNodeId || config?.nodes[0]?.id || "vps-1", { targetId: p.id })}
                                        className="rounded-md border border-warning-border bg-warning-soft px-2 py-0.5 text-[10px] font-medium text-warning hover:opacity-90"
                                      >
                                        Clone from Primary
                                      </button>
                                    ) : null}
                                    {!isActivePrimary && dbIdx >= 0 ? (
                                      <>
                                        <button
                                          type="button"
                                          disabled={Boolean(runningAction)}
                                          onClick={() => void runCommand("replication.catch_up", config?.tunnel.activeNodeId || config?.nodes[0]?.id || "vps-1", { targetId: p.id })}
                                          className="rounded-md border border-border bg-card px-2 py-0.5 text-[10px] font-medium text-foreground hover:bg-surface-hover"
                                        >
                                          Retry Catch-Up
                                        </button>
                                        <button
                                          type="button"
                                          disabled={Boolean(runningAction)}
                                          onClick={() => void runCommand("replication.full_sync", config?.tunnel.activeNodeId || config?.nodes[0]?.id || "vps-1", { targetId: p.id })}
                                          className="rounded-md border border-border bg-card px-2 py-0.5 text-[10px] font-medium text-foreground hover:bg-surface-hover"
                                        >
                                          Full Resync
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => { setView("logs"); }}
                                          className="rounded-md border border-border bg-card px-2 py-0.5 text-[10px] font-medium text-faint hover:bg-surface-hover hover:text-foreground"
                                        >
                                          Detail Logs
                                        </button>
                                      </>
                                    ) : null}
                                    {!isActivePrimary && replicationStatusByDb[p.id] ? (
                                      <span
                                        title={replicationStatusByDb[p.id].message || replicationStatusByDb[p.id].lastError || ""}
                                        className={`w-full truncate rounded border px-2 py-0.5 font-mono text-[10px] ${
                                          replicationStatusByDb[p.id].status === "failed"
                                            ? "border-destructive-border bg-destructive-soft text-destructive"
                                            : replicationStatusByDb[p.id].status === "synced"
                                              ? "border-success-border bg-success-soft text-success"
                                              : "border-warning-border bg-warning-soft text-warning"
                                        }`}
                                      >
                                        {replicationStatusByDb[p.id].status === "failed"
                                          ? `Replica failed: ${replicationStatusByDb[p.id].lastError || replicationStatusByDb[p.id].snapshotId || "check logs"}`
                                          : replicationStatusByDb[p.id].status === "synced"
                                            ? `${replicationStatusByDb[p.id].sourceDbName || "primary"} synced ${replicationStatusByDb[p.id].snapshotId || ""}`
                                            : `Syncing ${replicationStatusByDb[p.id].snapshotId || "..."}`}
                                      </span>
                                    ) : null}
                                  </>
                                );
                              })()}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                  {(config.objectStorages.length > 0 || (config.redisProfiles || []).length > 0 || config.redis.host) ? (
                    <div className="mt-4 grid gap-3 md:grid-cols-2">
                      {config.objectStorages.map((s, sIdx) => {
                        const probe = telemetry.profileProbes.find((pr) => pr.kind === "object_storage" && pr.id === s.id);
                        const isPrimary = config.activePrimaryStorageId === s.id;
                        return (
                          <div key={s.id} className="flex flex-col gap-2 rounded-md border border-border bg-background p-3.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="truncate text-xs font-semibold text-foreground">{s.name}</div>
                                <div className="truncate font-mono text-[10px] text-faint">{s.provider} · {s.bucket || "-"}</div>
                              </div>
                              <span className={`shrink-0 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${isPrimary ? "border-success-border bg-success-soft text-success" : "border-border bg-surface-hover text-faint"}`}>
                                {isPrimary ? "ACTIVE PRIMARY" : s.role}
                              </span>
                            </div>
                            <div className="h-12 w-full">
                              <ResponsiveContainer width="100%" height="100%">
                                <AreaChart data={[{ t: "1", v: Math.max(1, (probe?.latencyMs || 12) - 3) }, { t: "2", v: Math.max(1, (probe?.latencyMs || 12) + 2) }, { t: "3", v: Math.max(1, probe?.latencyMs || 12) }]}>
                                  <Area type="monotone" dataKey="v" stroke="#a78bfa" fill="#a78bfa" fillOpacity={0.14} strokeWidth={1.5} isAnimationActive animationDuration={420} />
                                </AreaChart>
                              </ResponsiveContainer>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2">
                              <button type="button" onClick={() => setResourceModal({ kind: "storage", index: sIdx, isNew: false })} className="rounded-md border border-border px-2 py-0.5 text-[10px] font-medium hover:bg-surface-hover">Edit</button>
                              <button type="button" onClick={() => { setConfig({ ...config, objectStorages: config.objectStorages.filter((_, i) => i !== sIdx) }); toastSuccess("Removed", `Storage ${s.name} removed from draft.`); }} className="rounded-md border border-destructive-border bg-destructive-soft px-2 py-0.5 text-[10px] font-medium text-destructive hover:opacity-90">Hapus</button>
                              <button type="button" onClick={() => void testConnection("object_storage", s.id, s as unknown as Record<string, unknown>)} className="rounded-md border border-border px-2 py-0.5 text-[10px] font-medium hover:bg-surface-hover">Test</button>
                              {!isPrimary && s.enabled !== false && probe?.ok ? (
                                <button type="button" onClick={() => { void persistActivePrimary("storage", s.id, s.name); }} className="rounded-md bg-brand px-2 py-0.5 text-[10px] font-medium text-brand-foreground hover:bg-brand-200">Set Active Primary</button>
                              ) : null}
                              {!isPrimary && probe && probe.metrics?.tableCount === 0 ? (
                                <button type="button" onClick={() => void runCommand("storage.clone_empty", config?.tunnel.activeNodeId || config?.nodes[0]?.id || "vps-1", { targetId: s.id })} className="rounded-md border border-warning-border bg-warning-soft px-2 py-0.5 text-[10px] font-medium text-warning hover:opacity-90">Clone from Primary</button>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                      {(config.redisProfiles && config.redisProfiles.length > 0 ? config.redisProfiles : (config.redis.enabled && config.redis.host ? [{ id: "redis-primary", name: "Primary Redis", role: "primary" as const, ...config.redis }] : [])).map((r, rIdx) => {
                        const probe = telemetry.profileProbes.find((pr) => pr.kind === "redis");
                        const isPrimary = Boolean(config.activePrimaryRedisId) && config.activePrimaryRedisId === r.id && r.enabled !== false;
                        return (
                          <div key={r.id} className="flex flex-col gap-2 rounded-md border border-border bg-background p-3.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="truncate text-xs font-semibold text-foreground">{r.name}</div>
                                <div className="truncate font-mono text-[10px] text-faint">redis://{r.host || "-"}:{r.port}</div>
                              </div>
                              <span className={`shrink-0 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${isPrimary ? "border-success-border bg-success-soft text-success" : "border-border bg-surface-hover text-faint"}`}>
                                {isPrimary ? "ACTIVE PRIMARY" : r.enabled === false ? "DISABLED" : r.role}
                              </span>
                            </div>
                            <div className="h-12 w-full">
                              <ResponsiveContainer width="100%" height="100%">
                                <AreaChart data={[{ t: "1", v: Math.max(1, (probe?.latencyMs || 6) - 2) }, { t: "2", v: Math.max(1, (probe?.latencyMs || 6) + 1) }, { t: "3", v: Math.max(1, probe?.latencyMs || 6) }]}>
                                  <Area type="monotone" dataKey="v" stroke="#34d399" fill="#34d399" fillOpacity={0.14} strokeWidth={1.5} isAnimationActive animationDuration={420} />
                                </AreaChart>
                              </ResponsiveContainer>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2">
                              <button type="button" onClick={() => setResourceModal({ kind: "redis", index: rIdx, isNew: false })} className="rounded-md border border-border px-2 py-0.5 text-[10px] font-medium hover:bg-surface-hover">Edit</button>
                              <button type="button" onClick={() => void testConnection("redis", r.id, r as unknown as Record<string, unknown>)} className="rounded-md border border-border px-2 py-0.5 text-[10px] font-medium hover:bg-surface-hover">Test</button>
                              {!isPrimary && r.enabled !== false && probe?.ok ? (
                                <button type="button" onClick={() => { void persistActivePrimary("redis", r.id, r.name); }} className="rounded-md bg-brand px-2 py-0.5 text-[10px] font-medium text-brand-foreground hover:bg-brand-200">Set Active Primary</button>
                              ) : null}
                              {!isPrimary && probe && probe.metrics?.tableCount === 0 ? (
                                <button type="button" onClick={() => void runCommand("redis.clone_empty", config?.tunnel.activeNodeId || config?.nodes[0]?.id || "vps-1", { targetId: r.id })} className="rounded-md border border-warning-border bg-warning-soft px-2 py-0.5 text-[10px] font-medium text-warning hover:opacity-90">Clone from Primary</button>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </section>
              ) : null}
<div className="grid min-w-0 gap-4 lg:grid-cols-12">
                <section className="relative min-w-0 rounded-lg border border-border bg-card p-5 lg:col-span-4">
                  <HudCorners />
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-medium text-foreground">Failover SOT Priority Order</h2>
                      <p className="text-[10px] font-mono uppercase tracking-[0.08em] text-faint">Urutan fallback data utama</p>
                    </div>
                  </div>
                  <div className="flex flex-col gap-2">
                    {config.sotPriority.map((entry, idx) => (
                      <div key={`${entry.tier}-${idx}`} className="flex items-center justify-between gap-2 rounded-md border border-border bg-background/80 px-3 py-2 text-xs">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="font-mono text-[11px] font-semibold tabular-nums text-brand-text">#{idx + 1}</span>
                          <input type="checkbox" checked={entry.enabled} onChange={(e) => { const next = [...config.sotPriority]; next[idx] = { ...entry, enabled: e.target.checked }; setConfig({ ...config, sotPriority: next }); }} />
                          <span className="truncate font-mono text-[11px] font-medium uppercase text-foreground">{entry.tier}</span>
                        </div>
                        <div className="flex shrink-0 gap-1">
                          <button type="button" aria-label="Move priority up" title="Naikkan prioritas" onClick={() => moveSot(idx, -1)} className="inline-flex size-6 items-center justify-center rounded border border-border hover:bg-surface-hover"><svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.75"><path d="M4 10l4-4 4 4" strokeLinecap="round" strokeLinejoin="round"/></svg></button>
                          <button type="button" aria-label="Move priority down" title="Turunkan prioritas" onClick={() => moveSot(idx, 1)} className="inline-flex size-6 items-center justify-center rounded border border-border hover:bg-surface-hover"><svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.75"><path d="M4 6l4 4 4-4" strokeLinecap="round" strokeLinejoin="round"/></svg></button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="relative min-w-0 rounded-lg border border-border bg-card p-5 lg:col-span-8">
                  <HudCorners />
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-medium text-foreground">Backup Matrix (Group A &amp; B)</h2>
                      <p className="text-[10px] font-mono text-faint">Sinkronisasi snapshot MySQL terhadap file lokal</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" disabled={Boolean(syncingAction)} onClick={() => void triggerMysqlBackup("backup", false)} className="rounded-md bg-brand px-2.5 py-1 text-[11px] font-medium text-brand-foreground hover:bg-brand-200 disabled:opacity-50">{syncingAction === "backup:live" ? "Running..." : "Backup Now"}</button>
                      <button type="button" disabled={Boolean(syncingAction)} onClick={() => void triggerMysqlBackup("restore", true)} className="rounded-md border border-border px-2.5 py-1 text-[11px] font-medium hover:bg-surface-hover disabled:opacity-50">{syncingAction === "restore:dry" ? "Running..." : "Restore Dry-Run"}</button>
                      <button type="button" disabled={Boolean(syncingAction)} onClick={() => void triggerMysqlBackup("restore", false)} className="rounded-md border border-border px-2.5 py-1 text-[11px] font-medium hover:bg-surface-hover disabled:opacity-50">{syncingAction === "restore:live" ? "Running..." : "Restore Only-Empty"}</button>
                      <button type="button" onClick={() => void runCommand("replication.catch_up", "all")} className="rounded-md border border-border px-2.5 py-1 text-[11px] font-medium hover:bg-surface-hover">Catch-Up Outbox ({replication?.pending ?? 0})</button>
                    </div>
                  </div>
                  {syncResult ? <div className="mb-3 rounded border border-border bg-background px-3 py-1.5 font-mono text-[11px] text-foreground">{syncResult}</div> : null}
                  <div className="max-h-72 overflow-x-auto overflow-y-auto">
                    <table className="w-full min-w-[480px] text-left text-xs">
                      <thead>
                        <tr className="border-b border-border text-[10px] uppercase tracking-[0.06em] text-faint">
                          <th className="py-1.5 pr-3 font-medium">Table</th>
                          <th className="py-1.5 pr-3 font-medium">Group</th>
                          <th className="py-1.5 pr-3 font-medium">MySQL Rows</th>
                          <th className="py-1.5 pr-3 font-medium">Local Rows</th>
                          <th className="py-1.5 font-medium">Last Snapshot</th>
                        </tr>
                      </thead>
                      <tbody>
                        {backupMatrix.length === 0 ? (
                          <tr><td colSpan={5} className="py-2 text-faint">{matrixLoading ? "Loading backup matrix..." : "No backup status loaded yet."}</td></tr>
                        ) : (
                          backupMatrix.map((row) => (
                            <tr key={row.table} className="border-b border-border/60">
                              <td className="py-1.5 pr-3 font-mono text-[11px]">{row.table}</td>
                              <td className="py-1.5 pr-3 font-mono uppercase">{row.group}</td>
                              <td className="py-1.5 pr-3 tabular-nums">{row.mysqlRowCount ?? "-"}</td>
                              <td className="py-1.5 pr-3 tabular-nums">{row.localExists ? (row.localRowCount ?? 0) : "missing"}</td>
                              <td className="whitespace-nowrap py-1.5 font-mono text-[11px] text-faint">{row.localUpdatedAt ? row.localUpdatedAt.slice(0, 19).replace("T", " ") : "-"}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>

              <section className="relative min-w-0 rounded-lg border border-border bg-card p-5">
                <HudCorners />
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-medium text-foreground">DB Sync &amp; Replication Log</h2>
                    <p className="font-mono text-[11px] text-faint">
                      Pending: {replication?.pending ?? 0} | Applied: {replication?.applied ?? 0} | Failed: {replication?.failed ?? 0}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Replication log filter"
                      value={repFilter}
                      onChange={(e) => setRepFilter(e.target.value as "all" | "pending" | "applied" | "failed")}
                      className="rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground"
                    >
                      <option value="all">All Status</option>
                      <option value="pending">Pending</option>
                      <option value="applied">Applied</option>
                      <option value="failed">Failed</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                    <button
                      type="button"
                      disabled={repLoading}
                      onClick={() => void loadReplicationEvents()}
                      className="rounded-md border border-border px-2.5 py-1 text-xs hover:bg-surface-hover disabled:opacity-50"
                    >
                      {repLoading ? "Loading..." : "Reload"}
                    </button>
                  </div>
                </div>
                <div className="max-h-72 overflow-x-auto overflow-y-auto">
                  <table className="w-full min-w-[540px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-[10px] uppercase tracking-[0.06em] text-faint">
                        <th className="py-1.5 pr-3 font-medium">Time</th>
                        <th className="py-1.5 pr-3 font-medium">Target / Table</th>
                        <th className="py-1.5 pr-3 font-medium">Op</th>
                        <th className="py-1.5 pr-3 font-medium">Status</th>
                        <th className="py-1.5 pr-3 font-medium">Tries</th>
                        <th className="py-1.5 font-medium">Detail / Error</th>
                      </tr>
                    </thead>
                    <tbody>
                      {repEvents.filter((ev) => repFilter === "all" || ev.status === repFilter).length === 0 ? (
                        <tr><td colSpan={6} className="py-2 text-faint">{repLoading ? "Loading replication events..." : "Belum ada event sinkronisasi database."}</td></tr>
                      ) : (
                        repEvents
                          .filter((ev) => repFilter === "all" || ev.status === repFilter)
                          .map((ev) => (
                            <tr key={ev.id} className="border-b border-border/60">
                              <td className="whitespace-nowrap py-1.5 pr-3 font-mono text-[11px] text-faint">{(ev.updatedAt || ev.createdAt) ? (ev.updatedAt || ev.createdAt || "").slice(0, 19).replace("T", " ") : "-"}</td>
                              <td className="py-1.5 pr-3 font-mono text-[11px]">{ev.table}{ev.pk ? <span className="block truncate text-[9px] text-faint">{ev.pk}</span> : null}</td>
                              <td className="py-1.5 pr-3 font-mono uppercase">{ev.op || ev.operation || "-"}</td>
                              <td className={`py-1.5 pr-3 font-medium ${ev.status === "failed" ? "text-destructive" : ev.status === "pending" ? "text-warning" : "text-success"}`}>{ev.status}</td>
                              <td className="py-1.5 pr-3 tabular-nums">{ev.attempts ?? 0}</td>
                              <td className="max-w-xs truncate py-1.5 font-mono text-[11px] text-faint">{ev.lastError || "-"}</td>
                            </tr>
                          ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          ) : null}

          {view === "nodes" && config ? (
            <div className="flex flex-col gap-4">
              <section className="rounded-lg border border-border bg-card p-5 transition-colors duration-150">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-medium text-foreground">Global DNS &amp; Manual Failover</h2>
                    <p className="mt-0.5 text-[11px] text-faint">
                      Zone: <span className="font-mono text-foreground">{config.tunnel.cfZoneId || "not set"}</span> · Record: <span className="font-mono text-foreground">{config.tunnel.cfRecordName || "not set"}</span> · Token: <span className="font-mono text-foreground">{config.tunnel.hasCfApiToken ? "saved" : "not set"}</span> · Active DNS: <span className="font-mono font-semibold text-foreground">{config.tunnel.activeNodeId || "unset"}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDnsModalOpen(true)}
                    className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-surface-hover"
                  >
                    Edit Global DNS
                  </button>
                </div>
              </section>

              <section className="rounded-lg border border-border bg-card p-5 transition-colors duration-150">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-medium text-foreground">Live Fleet Status &amp; Node Control</h2>
                    <p className="text-[11px] text-faint">
                      Kondisi live tiap VPS (CPU, RAM, disk, web server, service &amp; proses) beserta kontrol langsung per node.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={fleetLoading}
                    onClick={() => void loadFleet()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-surface-hover disabled:opacity-50"
                  >
                    {fleetLoading ? (
                      <span
                        aria-hidden="true"
                        className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent"
                      />
                    ) : null}
                    {fleetLoading ? "Refreshing..." : "Refresh Fleet"}
                  </button>
                </div>
                <div className="grid gap-4 xl:grid-cols-2">
                  {fleet.length === 0 ? (
                    <div className="rounded-md border border-border p-4 text-xs text-faint">
                      {fleetLoading ? "Loading cluster nodes..." : "Belum ada node aktif. Klik Add Node lalu Save Config."}
                    </div>
                  ) : (
                    fleet.map((item) => {
                      const snap = item.snapshot;
                      const liveHeaderHost = (telemetry?.hostname || "").trim().toLowerCase();
                      const snapHost = (snap?.hostname || "").trim().toLowerCase();
                      const matchedByHeaderHost = Boolean(liveHeaderHost) && Boolean(snapHost) && liveHeaderHost === snapHost;
                      const isThisHost = Boolean(item.isCurrentHost) || matchedByHeaderHost;
                      const effectiveFreshness = isThisHost ? "live" : item.freshness;
                      const badgeCls =
                        effectiveFreshness === "live"
                          ? "border-success-border bg-success-soft text-success"
                          : effectiveFreshness === "stale"
                            ? "border-warning-border bg-warning-soft text-warning"
                            : "border-destructive-border bg-destructive-soft text-destructive";
                      const isActiveDns =
                        config.tunnel.activeNodeId === item.node.id ||
                        (!config.tunnel.activeNodeId && isThisHost);
                      const isDnsHostMismatch =
                        isThisHost &&
                        Boolean(config.tunnel.activeNodeId) &&
                        config.tunnel.activeNodeId !== item.node.id;
                      const isTunnelLive = isActiveDns || effectiveFreshness === "live";
                      return (
                        <div key={item.node.id} className="flex flex-col gap-3 rounded-md border border-border bg-background p-4">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="truncate text-sm font-semibold text-foreground">{item.node.name}</span>
                                <span className={`rounded border px-1.5 py-0.5 text-[10px] font-medium uppercase ${badgeCls}`}>
                                  {effectiveFreshness}
                                </span>
                                {isThisHost ? (
                                  <span className="rounded border border-info-border bg-info-soft px-2 py-0.5 text-[10px] font-medium text-info">
                                    THIS HOST
                                  </span>
                                ) : null}
                                {isDnsHostMismatch ? (
                                  <span className="rounded border border-warning-border bg-warning-soft px-2 py-0.5 text-[10px] font-medium text-warning">
                                    DNS != HOST
                                  </span>
                                ) : null}
                              </div>
                              <div className="mt-0.5 truncate text-[11px] text-faint">
                                {item.node.role} | {snap?.hostname || item.node.host || "-"} | {item.node.egressIp || "-"} | {item.probeDetail}
                                {item.probeLatencyMs !== null ? ` (${item.probeLatencyMs}ms)` : ""}
                              </div>
                            </div>
                            <span className="text-[11px] text-faint">
                              {snap?.checkedAt ? snap.checkedAt.slice(11, 19) + "Z" : "-"}
                            </span>
                          </div>

                          {snap ? (
                            <>
                              <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                                <div className="rounded border border-border bg-card p-2">
                                  <div className="text-[10px] text-faint">CPU</div>
                                  <div className="font-semibold tabular-nums text-foreground">{snap.cpuUsagePct}%</div>
                                  <div className="text-[10px] text-faint">{snap.cpuCount} cores</div>
                                </div>
                                <div className="rounded border border-border bg-card p-2">
                                  <div className="text-[10px] text-faint">RAM</div>
                                  <div className="font-semibold tabular-nums text-foreground">{snap.usedMemPct}%</div>
                                  <div className="truncate text-[10px] text-faint">{fmtBytes(snap.usedMemBytes)}</div>
                                </div>
                                <div className="rounded border border-border bg-card p-2">
                                  <div className="text-[10px] text-faint">Disk /</div>
                                  <div className="font-semibold tabular-nums text-foreground">{snap.diskUsedPct}%</div>
                                  <div className="truncate text-[10px] text-faint">{fmtBytes(snap.diskUsedBytes)}</div>
                                </div>
                                <div className="rounded border border-border bg-card p-2">
                                  <div className="text-[10px] text-faint">Load / Up</div>
                                  <div className="font-semibold tabular-nums text-foreground">{snap.loadAvg1m}</div>
                                  <div className="truncate text-[10px] text-faint">{fmtUptime(snap.uptimeSec)}</div>
                                </div>
                              </div>

                              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                                {snap.services.map((svc) => (
                                  <div key={svc.name} className="flex items-center justify-between gap-1 rounded border border-border bg-card px-2 py-1 text-[11px]">
                                    <span className="truncate text-foreground">{svc.label}</span>
                                    <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${svc.running ? "bg-success-soft text-success" : "bg-destructive-soft text-destructive"}`}>
                                      {svc.running ? `UP (${svc.count})` : "DOWN"}
                                    </span>
                                  </div>
                                ))}
                              </div>

                              {snap.networkInterfaces.length > 0 ? (
                                <div>
                                  <div className="mb-1 text-[10px] font-medium text-faint">Detected Network Interfaces</div>
                                  <div className="flex flex-wrap gap-1.5">
                                    {snap.networkInterfaces.slice(0, 6).map((ni, i) => (
                                      <span key={`${ni.name}-${i}`} className="rounded border border-border bg-card px-2 py-0.5 font-mono text-[10px] text-faint">
                                        {ni.name}: {ni.address}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              ) : null}
                            </>
                          ) : (
                            <div className="rounded border border-border bg-card px-3 py-2 text-[11px] text-faint">
                              Belum ada snapshot telemetri dari node ini (akan terisi otomatis saat node melayani traffic atau U3 telemetry mirror aktif).
                            </div>
                          )}

                          {sshProbes[item.node.id] ? (
                            <div className="rounded border border-border bg-card p-2.5">
                              <div className="mb-1.5 flex items-center justify-between gap-2 text-[10px]">
                                <span className="font-medium text-foreground">
                                  Live SSH Probe ({sshProbes[item.node.id].mode})
                                </span>
                                <span className="font-mono text-faint">
                                  {sshProbes[item.node.id].cronLines.length} cron | {sshProbes[item.node.id].checkedAt.slice(11, 19)}Z
                                </span>
                              </div>
                              {sshProbes[item.node.id].ok ? (
                                <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
                                  {sshProbes[item.node.id].services.map((svc) => (
                                    <div key={svc.name} className="flex items-center justify-between gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-[10px]">
                                      <span className="truncate font-mono text-foreground">{svc.label}</span>
                                      <span className={`shrink-0 rounded-full px-1 py-0.5 text-[9px] font-medium ${svc.running ? "bg-success-soft text-success" : "bg-destructive-soft text-destructive"}`}>
                                        {svc.running ? `UP (${svc.count})` : "DOWN"}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <div className="text-[10px] text-destructive">{sshProbes[item.node.id].detail}</div>
                              )}
                            </div>
                          ) : null}

                          <div className="flex flex-wrap gap-1.5 border-t border-border pt-2.5">
                            <button
                              type="button"
                              disabled={Boolean(probingNodeId)}
                              onClick={() => void probeNodeServices(item.node.id)}
                              className="rounded-md border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-surface-hover disabled:opacity-50"
                            >
                              {probingNodeId === item.node.id ? "Probing..." : "Probe Services (SSH)"}
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(runningAction)}
                              onClick={() => void runCommand("service.restart_web", item.node.id)}
                              className="rounded-md border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-surface-hover disabled:opacity-50"
                            >
                              {runningAction === `service.restart_web:${item.node.id}` ? "Running..." : "Restart Web"}
                            </button>
                            {!isTunnelLive ? (
                              <button
                                type="button"
                                disabled={Boolean(runningAction)}
                                onClick={() => void runCommand("tunnel.start", item.node.id)}
                                className="rounded-md border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-surface-hover disabled:opacity-50"
                              >
                                Start Tunnel
                              </button>
                            ) : null}
                            <button
                              type="button"
                              disabled={Boolean(runningAction)}
                              onClick={() => void runCommand("tunnel.restart", item.node.id)}
                              className="rounded-md border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-surface-hover disabled:opacity-50"
                            >
                              Restart Tunnel
                            </button>
                            {isTunnelLive ? (
                              <button
                                type="button"
                                disabled={Boolean(runningAction)}
                                onClick={() => void runCommand("tunnel.stop", item.node.id)}
                                className="rounded-md border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-destructive hover:bg-destructive/10 disabled:opacity-50"
                              >
                                Stop Tunnel
                              </button>
                            ) : null}
                            {!isActiveDns ? (
                              <button
                                type="button"
                                disabled={Boolean(runningAction)}
                                onClick={() => void runCommand("dns.switch_active", item.node.id, { nodeId: item.node.id })}
                                className="rounded-md bg-brand px-2.5 py-1 text-[11px] font-medium text-brand-foreground transition-colors hover:bg-brand-200 disabled:opacity-50"
                              >
                                Switch DNS Here
                              </button>
                            ) : (
                              <span className="inline-flex items-center rounded-md border border-success-border bg-success-soft px-2.5 py-1 font-mono text-[10px] font-semibold uppercase text-success">
                                Active DNS
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </section>

              <section className="rounded-lg border border-border bg-card p-5 transition-colors duration-150">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-medium text-foreground">GitHub Repository (Global Auto-Clone)</h2>
                    <p className="mt-0.5 text-[11px] text-faint">
                      Repo: <span className="font-mono text-foreground">{config.gitRepo?.url || "https://github.com/aqshalzuhdi/career-ops.git"}</span> · Branch: <span className="font-mono text-foreground">{config.gitRepo?.branch || "main"}</span> · PAT: <span className="font-mono text-foreground">{config.gitRepo?.hasPat ? "saved" : "not set"}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setGitRepoModalOpen(true)}
                    className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-surface-hover"
                  >
                    Edit GitHub Repo
                  </button>
                </div>
              </section>

              <section className="rounded-lg border border-border bg-card p-5 transition-colors duration-150">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-medium text-foreground">Configure Server Nodes (VPS)</h2>
                    {configDirty ? (
                      <span className="rounded-full border border-warning-border bg-warning-soft px-2 py-0.5 font-mono text-[9px] font-semibold uppercase text-warning">
                        Unsaved Draft
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-1.5 text-[11px] text-faint">
                      <span>Search</span>
                      <input
                        value={nodeSearch}
                        onChange={(e) => { setNodeSearch(e.target.value); setNodePage(1); }}
                        placeholder="Node, ID, host, IP..."
                        className="rounded-md border border-border bg-background px-2.5 py-1 text-xs text-foreground"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const newNode = {
                          id: `node-${Date.now().toString(36)}`,
                          name: "New VPS Node",
                          role: "failover" as const,
                          host: "",
                          egressIp: "",
                          region: "",
                          healthUrl: "",
                          tunnelEnabled: true,
                          enabled: true,
                          notes: "",
                          authMode: "token" as const,
                          hasAgentToken: false,
                        };
                        const nextNodes = [...config.nodes, newNode];
                        setConfig({ ...config, nodes: nextNodes });
                        setNodeModal({ index: nextNodes.length - 1, isNew: true });
                      }}
                      className="rounded-md bg-brand px-2.5 py-1 text-xs font-medium text-brand-foreground hover:bg-brand-200"
                    >
                      + Add Node
                    </button>
                  </div>
                </div>

                <details className="mb-3 rounded-md border border-border bg-background px-3.5 py-2.5 text-xs">
                  <summary className="cursor-pointer select-none font-medium text-foreground">
                    Tutorial Pemasangan Crontab Agent (Per VPS)
                  </summary>
                  <div className="mt-2.5 flex flex-col gap-2 border-t border-border/60 pt-2.5 text-[11px] leading-relaxed text-faint">
                    <ol className="list-decimal space-y-1 pl-4">
                      <li>Klik <strong className="text-foreground">Edit</strong> pada node lalu klik <strong className="text-foreground">Generate Token</strong> dan <strong className="text-foreground">Save Config</strong>.</li>
                      <li>Klik <strong className="text-foreground">Copy Agent Cron</strong> pada Detail/Edit modal node tersebut.</li>
                      <li>Di PuTTY VPS terkait, pasang crontab: <code className="font-mono text-foreground">(crontab -l 2&gt;/dev/null; echo &apos;TEMPEL_HASIL_COPY&apos;) | crontab -</code></li>
                      <li>Bersihkan duplikat: <code className="font-mono text-foreground">crontab -l 2&gt;/dev/null | grep -v &quot;server-control-agent.mjs&quot; | crontab -</code></li>
                    </ol>
                  </div>
                </details>
                <details className="mb-3 rounded-md border border-border bg-background px-3.5 py-2.5 text-xs">
                  <summary className="cursor-pointer select-none font-medium text-foreground">
                    Tutorial SSH Keypair Provisioning &amp; sshpass (Copy-Paste)
                  </summary>
                  <div className="mt-2.5 flex flex-col gap-2 border-t border-border/60 pt-2.5 text-[11px] leading-relaxed text-faint">
                    <p>
                      Jangan menempel <strong>public key</strong> (<code>ssh-ed25519 ...</code> / file <code>.pub</code>) ke kolom SSH Private Key. Gunakan <strong>private key</strong> yang diawali <code>-----BEGIN OPENSSH PRIVATE KEY-----</code>.
                    </p>
                    <ol className="list-decimal space-y-2 pl-4">
                      {[
                        {
                          title: "Fresh VPS: cek / install openssh-client agar ssh-keygen tersedia:",
                          cmd: "which ssh-keygen || (apt-get update && apt-get install -y openssh-client)",
                        },
                        {
                          title: "Siapkan direktori /root/.ssh dan buat keypair khusus provisioning di VPS 1:",
                          cmd: 'mkdir -p /root/.ssh && chmod 700 /root/.ssh && ssh-keygen -t ed25519 -N "" -f /root/.ssh/career_ops_provision',
                        },
                        {
                          title: "Pasang public key (.pub) ke authorized_keys VPS target (VPS 1 / VPS 2):",
                          cmd: "mkdir -p /root/.ssh && chmod 700 /root/.ssh && cat /root/.ssh/career_ops_provision.pub >> /root/.ssh/authorized_keys && chmod 600 /root/.ssh/authorized_keys",
                        },
                        {
                          title: "Tampilkan private key (tanpa .pub), lalu tempel di modal Edit Node:",
                          cmd: "cat /root/.ssh/career_ops_provision",
                        },
                        {
                          title: "Opsional (metode Password): cek / install sshpass:",
                          cmd: "which sshpass || (apt-get update && apt-get install -y sshpass)",
                        },
                      ].map((step, sIdx) => (
                        <li key={sIdx}>
                          <span>{step.title}</span>
                          <div className="mt-1 flex items-start gap-1.5">
                            <pre className="min-w-0 flex-1 overflow-x-auto rounded border border-border bg-surface p-2 font-mono text-[10px] text-foreground">{step.cmd}</pre>
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard?.writeText(step.cmd).then(
                                  () => toastSuccess("Copied", "Command berhasil disalin ke clipboard."),
                                  () => toastError("Copy Failed", "Clipboard tidak tersedia di browser ini."),
                                );
                              }}
                              className="shrink-0 rounded-md border border-border bg-card px-2 py-1 text-[10px] font-medium text-foreground hover:bg-surface-hover"
                            >
                              Copy
                            </button>
                          </div>
                        </li>
                      ))}
                    </ol>
                  </div>
                </details>
                {(() => {
                  const q = nodeSearch.trim().toLowerCase();
                  const indexed = config.nodes
                    .map((node, index) => ({ node, index }))
                    .filter(({ node }) =>
                      !q
                        ? true
                        : `${node.name} ${node.id} ${node.role} ${node.host} ${node.egressIp} ${node.tunnelTarget || ""}`
                            .toLowerCase()
                            .includes(q),
                    );
                  const pageSize = 5;
                  const totalPages = Math.max(1, Math.ceil(indexed.length / pageSize));
                  const safePage = Math.min(Math.max(1, nodePage), totalPages);
                  const pageRows = indexed.slice((safePage - 1) * pageSize, safePage * pageSize);

                  return (
                    <>
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[720px] text-left text-xs">
                          <thead>
                            <tr className="border-b border-border text-[10px] uppercase tracking-[0.06em] text-faint">
                              <th className="py-1.5 pr-3 font-medium">Node / ID</th>
                              <th className="py-1.5 pr-3 font-medium">Role</th>
                              <th className="py-1.5 pr-3 font-medium">Host / Egress IP</th>
                              <th className="py-1.5 pr-3 font-medium">Agent Auth</th>
                              <th className="py-1.5 pr-3 font-medium">SSH / Tunnel</th>
                              <th className="py-1.5 text-right font-medium">Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {pageRows.length === 0 ? (
                              <tr>
                                <td colSpan={6} className="py-3 text-faint">
                                  Tidak ada node yang cocok.
                                </td>
                              </tr>
                            ) : (
                              pageRows.map(({ node, index }) => {
                                const tokenActive = Boolean(node.hasAgentToken || node.agentToken);
                                const hasTunnel = Boolean(node.hasCfTunnelToken || node.cfTunnelToken);
                                return (
                                  <tr key={node.id} className="border-b border-border/60">
                                    <td className="py-2 pr-3">
                                      <div className="font-medium text-foreground">{node.name}</div>
                                      <div className="font-mono text-[10px] text-faint">ID: {node.id}</div>
                                    </td>
                                    <td className="py-2 pr-3">
                                      <span className="rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] uppercase text-faint">
                                        {node.role}
                                      </span>
                                    </td>
                                    <td className="py-2 pr-3 font-mono text-[11px] text-foreground">
                                      <div>{node.host || "-"}</div>
                                      <div className="text-[10px] text-faint">{node.egressIp || "-"}</div>
                                    </td>
                                    <td className="py-2 pr-3">
                                      <span className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${tokenActive ? "border-success-border bg-success-soft text-success" : "border-warning-border bg-warning-soft text-warning"}`}>
                                        {tokenActive ? `Token ${node.agentTokenPreview || "active"}` : "No Auth"}
                                      </span>
                                    </td>
                                    <td className="py-2 pr-3 font-mono text-[10px] text-faint">
                                      <div>SSH: {node.ssh?.host ? `${node.ssh.user || "root"}@${node.ssh.host}:${node.ssh.port || 22}` : "not set"}</div>
                                      <div>Tunnel: {hasTunnel ? node.cfTunnelTokenPreview || "saved" : "not set"}</div>
                                    </td>
                                    <td className="py-2 text-right">
                                      <div className="inline-flex flex-wrap items-center justify-end gap-1">
                                        <button
                                          type="button"
                                          onClick={() => setNodeDetailId(node.id)}
                                          className="rounded border border-border bg-background px-2 py-1 text-[10px] font-medium text-foreground hover:bg-surface-hover"
                                        >
                                          Detail
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setNodeModal({ index, isNew: false })}
                                          className="rounded border border-border bg-background px-2 py-1 text-[10px] font-medium text-foreground hover:bg-surface-hover"
                                        >
                                          Edit
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setConfig({ ...config, nodes: config.nodes.filter((i) => i.id !== node.id) })}
                                          className="rounded border border-border bg-background px-2 py-1 text-[10px] font-medium text-destructive hover:bg-destructive/10"
                                        >
                                          Remove
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                        </table>
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-2 text-[11px] text-faint">
                        <span>
                          Showing {pageRows.length} of {indexed.length} node(s) · Page {safePage}/{totalPages}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={safePage <= 1}
                            onClick={() => setNodePage((p) => Math.max(1, p - 1))}
                            className="rounded border border-border bg-background px-2 py-1 text-[10px] font-medium text-foreground disabled:opacity-40"
                          >
                            Prev
                          </button>
                          <button
                            type="button"
                            disabled={safePage >= totalPages}
                            onClick={() => setNodePage((p) => Math.min(totalPages, p + 1))}
                            className="rounded border border-border bg-background px-2 py-1 text-[10px] font-medium text-foreground disabled:opacity-40"
                          >
                            Next
                          </button>
                        </div>
                      </div>
                    </>
                  );
                })()}
              </section>
            </div>
          ) : null}

          {view === "tunnel" && config ? (
            <div className="flex flex-col gap-4">
              <section className="rounded-lg border border-border bg-card p-5 transition-colors duration-150">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-medium text-foreground">Global DNS &amp; Manual Failover</h2>
                    <p className="mt-0.5 text-[11px] text-faint">
                      Zone: <span className="font-mono text-foreground">{config.tunnel.cfZoneId || "not set"}</span> · Record: <span className="font-mono text-foreground">{config.tunnel.cfRecordName || "not set"}</span> · Active DNS: <span className="font-mono font-semibold text-foreground">{config.tunnel.activeNodeId || "unset"}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDnsModalOpen(true)}
                    className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-surface-hover"
                  >
                    Edit Global DNS
                  </button>
                </div>
              </section>
              <section className="rounded-lg border border-border bg-card p-5">
                <h2 className="mb-3 text-sm font-medium text-foreground">Per-Node Tunnel &amp; Failover Controls</h2>
                <div className="grid gap-3 md:grid-cols-2">
                  {config.nodes.map((node) => {
                    const isActive = config.tunnel.activeNodeId === node.id;
                    return (
                      <div key={node.id} className="flex flex-col gap-2 rounded-md border border-border bg-background p-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold text-foreground">{node.name}</div>
                            <div className="truncate font-mono text-[10px] text-faint">
                              Target: {node.tunnelTarget || node.egressIp || "not set"}
                            </div>
                          </div>
                          <span className={`shrink-0 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${isActive ? "border-success-border bg-success-soft text-success" : "border-border bg-surface-hover text-faint"}`}>
                            {isActive ? "Active DNS" : node.role}
                          </span>
                        </div>
                        {(() => {
                          const nodeHb = schedData?.agentHeartbeats?.find((a) => a.nodeId === node.id);
                          const tunnelLive = nodeHb?.freshness === "live" && Boolean(node.tunnelTarget);
                          return (
                            <div className="flex flex-wrap gap-1.5 border-t border-border/60 pt-2">
                              {!tunnelLive ? (
                                <button type="button" onClick={() => void runCommand("tunnel.start", node.id)} className="rounded-md border border-border px-2.5 py-1 text-[11px] font-medium hover:bg-surface-hover">Start Tunnel</button>
                              ) : null}
                              <button type="button" onClick={() => void runCommand("tunnel.restart", node.id)} className="rounded-md border border-border px-2.5 py-1 text-[11px] font-medium hover:bg-surface-hover">Restart Tunnel</button>
                              {tunnelLive ? (
                                <button type="button" onClick={() => void runCommand("tunnel.stop", node.id)} className="rounded-md border border-destructive-border bg-destructive-soft px-2.5 py-1 text-[11px] font-medium text-destructive hover:opacity-90">Stop Tunnel</button>
                              ) : null}
                              {!isActive ? (
                                <button type="button" onClick={() => void runCommand("dns.switch_active", node.id, { nodeId: node.id })} className="rounded-md bg-brand px-2.5 py-1 text-[11px] font-medium text-brand-foreground hover:bg-brand-200">Switch Active DNS</button>
                              ) : (
                                <span className="inline-flex items-center rounded-md border border-success-border bg-success-soft px-2.5 py-1 font-mono text-[10px] font-semibold uppercase text-success">
                                  Serving Live DNS
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          ) : null}

          {view === "scheduler" && config ? (
            <div className="flex flex-col gap-4">
              <section className="relative rounded-lg border border-border bg-card p-5 transition-colors duration-150">
                <HudCorners />
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-medium text-foreground">Scheduler & Worker Policy</h2>
                    <div className="mt-0.5 text-xs text-faint">
                      Global policy:{" "}
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${config.schedulerPolicy.globalPaused ? "border-warning-border bg-warning-soft text-warning" : "border-success-border bg-success-soft text-success"}`}>
                        {config.schedulerPolicy.globalPaused ? "POLICY: PAUSED" : "POLICY: ACTIVE"}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={schedLoading}
                    onClick={() => void loadSchedulerTelemetry()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover disabled:opacity-50"
                  >
                    {schedLoading ? (
                      <span
                        aria-hidden="true"
                        className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent"
                      />
                    ) : null}
                    {schedLoading ? "Refreshing..." : "Refresh Telemetry"}
                  </button>
                </div>
                <div className="mb-4 grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-xs text-faint">
                    Backup Interval (minutes)
                    <input type="number" value={config.schedulerPolicy.backupIntervalMinutes} onChange={(e) => setConfig({ ...config, schedulerPolicy: { ...config.schedulerPolicy, backupIntervalMinutes: Number(e.target.value || 360) } })} className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground transition-colors focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20" />
                  </label>
                  <label className="flex flex-col gap-1 text-xs text-faint">
                    Replication Interval (seconds)
                    <input type="number" value={config.schedulerPolicy.replicationIntervalSec} onChange={(e) => setConfig({ ...config, schedulerPolicy: { ...config.schedulerPolicy, replicationIntervalSec: Number(e.target.value || 60) } })} className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground transition-colors focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20" />
                  </label>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => void runCommand("scheduler.resume_all", "all")} className="rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-brand-foreground transition-colors hover:bg-brand-200">Start / Resume All</button>
                  <button type="button" onClick={() => void runCommand("scheduler.pause_all", "all")} className="rounded-md border border-destructive-border bg-destructive-soft px-3 py-1.5 text-xs font-medium text-destructive transition-colors hover:opacity-90">Pause / Stop All</button>
                </div>
              </section>

              <section className="rounded-lg border border-border bg-card p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-medium text-foreground">Daemons &amp; Cron Controls (Per-VPS)</h2>
                    <p className="text-[11px] text-faint">Aktif/nonaktifkan tiap daemon (agent, queue worker, scheduler runner, co-sync) per VPS atau setup sekaligus sesuai role VPS.</p>
                  </div>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  {config.nodes.map((node) => {
                    const agentHb = schedData?.agentHeartbeats?.find((a) => a.nodeId === node.id);
                    const nodeHostLc = node.host.trim().toLowerCase();
                    const liveHeaderHostLc = (telemetry?.hostname || "").trim().toLowerCase();
                    const isLocalServingNode =
                      Boolean(liveHeaderHostLc) &&
                      (node.id === (config.tunnel.activeNodeId || "") ||
                        (agentHb?.hostname && agentHb.hostname.trim().toLowerCase() === liveHeaderHostLc));
                    const hb = schedData?.heartbeats.find((h) => {
                      const wh = h.workerHost.trim().toLowerCase();
                      if (!wh) return false;
                      if (agentHb?.hostname && wh === agentHb.hostname.trim().toLowerCase()) return true;
                      if (isLocalServingNode && liveHeaderHostLc && wh === liveHeaderHostLc) return true;
                      if (nodeHostLc && (wh === nodeHostLc || wh.includes(nodeHostLc))) return true;
                      return wh === node.id.toLowerCase();
                    });
                    const localCronRunning = isLocalServingNode && Boolean(telemetry?.services?.find((s) => s.name === "cron")?.running);
                    const effectiveSchedState = hb ? hb.freshness : localCronRunning ? "live" : null;
                    const tone = effectiveSchedState
                      ? effectiveSchedState === "live"
                        ? "border-success-border bg-success-soft text-success"
                        : effectiveSchedState === "stale"
                          ? "border-warning-border bg-warning-soft text-warning"
                          : "border-destructive-border bg-destructive-soft text-destructive"
                      : "border-border bg-surface-hover text-faint";
                    return (
                      <div key={node.id} className="flex flex-col gap-2.5 rounded-md border border-border bg-background p-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-xs font-semibold text-foreground">{node.name}</span>
                              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase ${tone}`}>
                                {effectiveSchedState ? `scheduler: ${effectiveSchedState}` : "scheduler: no heartbeat"}
                              </span>
                              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase ${agentHb?.freshness === "live" ? "border-success-border bg-success-soft text-success" : agentHb?.freshness === "stale" ? "border-warning-border bg-warning-soft text-warning" : "border-border bg-surface-hover text-faint"}`}>
                                {agentHb ? `agent: ${agentHb.freshness}` : "agent: offline"}
                              </span>
                            </div>
                            <div className="mt-0.5 truncate font-mono text-[10px] text-faint">
                              {hb
                                ? `Host: ${hb.workerHost} | Last tick: ${hb.lastTickIso.slice(11, 19)}Z`
                                : localCronRunning
                                  ? `Host: ${telemetry?.hostname || node.id} | Local co-run loop active`
                                  : `Target node: ${node.id} (${node.host || "-"})`}
                            </div>
                          </div>
                        </div>
                        {hb?.lastError ? (
                          <div className="truncate rounded border border-destructive-border bg-destructive-soft px-2 py-1 font-mono text-[10px] text-destructive">
                            {hb.lastError}
                          </div>
                        ) : null}
                        <div className="grid grid-cols-1 gap-1.5 border-t border-border pt-2 sm:grid-cols-2">
                          {(["co-run", "co-watchdog", "co-u3-sync", "server-control-agent", "mysql-queue-worker", "scheduled-jobs-runner", "co-sync", "co-failover"] as const).map((daemon) => {
                            const active = Array.isArray(node.cronFiles) ? node.cronFiles.includes(daemon) : daemon === "server-control-agent";
                            const roleHint =
                              daemon === "co-sync"
                                ? node.role === "failover" ? "Failover sync" : "Off on primary"
                                : daemon === "co-failover"
                                  ? node.role === "failover" ? "Auto-failover" : "Off on primary"
                                  : daemon === "co-run"
                                    ? "@reboot supervisor"
                                    : daemon === "co-watchdog"
                                      ? "Tunnel watchdog"
                                      : daemon === "co-u3-sync"
                                        ? "U3 storage sync"
                                        : daemon === "server-control-agent"
                                          ? "Command executor"
                                          : daemon === "mysql-queue-worker"
                                            ? "Jobs queue worker"
                                            : "Scheduled jobs runner";
                            return (
                              <label key={daemon} className="flex items-center justify-between gap-2 rounded border border-border bg-card px-2.5 py-1.5 text-[11px]">
                                <span className="flex min-w-0 items-center gap-2">
                                  <input
                                    type="checkbox"
                                    checked={active}
                                    onChange={() => void toggleNodeDaemon(node.id, daemon)}
                                    className="h-3.5 w-3.5 accent-brand"
                                  />
                                  <span className="truncate font-mono text-[10px] text-foreground">{daemon}</span>
                                </span>
                                <span className="shrink-0 text-[9px] text-faint">{roleHint}</span>
                              </label>
                            );
                          })}
                        </div>
                        <div className="flex flex-wrap gap-1.5 border-t border-border pt-2">
                          <button type="button" disabled={Boolean(runningAction)} onClick={() => void syncWorkerAndCron("start", node.id, node.cronFiles)} className="rounded-md bg-brand px-2.5 py-1 text-[11px] font-medium text-brand-foreground transition-colors hover:bg-brand-200 disabled:opacity-50">
                            Apply &amp; Start Selected
                          </button>
                          <button type="button" disabled={Boolean(runningAction)} onClick={() => void syncWorkerAndCron("restart", node.id, node.cronFiles)} className="rounded-md border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-surface-hover disabled:opacity-50">
                            Restart Selected
                          </button>
                          <button type="button" disabled={Boolean(runningAction)} onClick={() => void syncWorkerAndCron("stop", node.id, node.cronFiles)} className="rounded-md border border-destructive-border bg-destructive-soft px-2.5 py-1 text-[11px] font-medium text-destructive hover:opacity-90 disabled:opacity-50">
                            Stop Selected
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(runningAction)}
                            onClick={() => {
                              const roleDefaults: CronFileKey[] =
                                node.role === "failover"
                                  ? ["co-run", "co-watchdog", "co-u3-sync", "server-control-agent", "mysql-queue-worker", "scheduled-jobs-runner", "co-sync", "co-failover"]
                                  : ["co-run", "co-watchdog", "co-u3-sync", "server-control-agent", "mysql-queue-worker", "scheduled-jobs-runner"];
                              void syncWorkerAndCron("start", node.id, roleDefaults);
                            }}
                            className="rounded-md border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-surface-hover disabled:opacity-50"
                          >
                            1-Click Setup All ({node.role === "failover" ? "Failover" : "Primary"})
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="rounded-lg border border-border bg-card p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-medium text-foreground">VPS Background Services</h2>
                    <p className="text-[11px] text-faint">Fokus layanan latar belakang di VPS yang menggerakkan sync, failover DNS, dan eksekusi antrean command.</p>
                  </div>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {[
                    { name: "co-sync.sh", role: "Cron sync repo & auto-rebuild failover VPS 2", status: "cron" },
                    { name: "co-failover / cf-watchdog.sh", role: "Memantau health tunnel Cloudflare & recovery DNS", status: "watchdog" },
                    { name: "co-run.sh", role: "Supervisor utama ui-server.mjs & next-server", status: "runtime" },
                    { name: "server-control-agent.mjs", role: "Eksekutor antrean command (Start Worker, Sync, Clone, Switch DNS)", status: schedData?.agentHeartbeats?.some((a) => a.freshness === "live") ? "live" : "offline" },
                    { name: "scheduled-jobs-runner.mjs", role: "Runner scan pekerjaan terjadwal & heartbeat scheduler", status: schedData?.heartbeats?.some((h) => h.freshness === "live") ? "live" : "no heartbeat" },
                  ].map((svc) => (
                    <div key={svc.name} className="flex flex-col gap-1 rounded-md border border-border bg-background p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-[11px] font-semibold text-foreground">{svc.name}</span>
                        <span className={`shrink-0 rounded-full border px-2 py-0.5 font-mono text-[9px] font-semibold uppercase ${svc.status === "live" ? "border-success-border bg-success-soft text-success" : svc.status === "offline" || svc.status === "no heartbeat" ? "border-warning-border bg-warning-soft text-warning" : "border-border bg-surface-hover text-faint"}`}>
                          {svc.status}
                        </span>
                      </div>
                      <p className="text-[11px] leading-snug text-faint">{svc.role}</p>
                    </div>
                  ))}
                </div>
                <div className="mt-3 rounded-md border border-warning-border/60 bg-warning-soft/40 px-3 py-2 text-[11px] text-faint">
                  Jika <strong className="text-foreground">agent: offline</strong>, tombol seperti <code>Start Worker</code>, <code>Full Sync</code>, dan <code>Clone</code> tetap masuk antrean di <code>Logs &amp; Commands</code> tetapi belum dieksekusi sampai <code>server-control-agent.mjs</code> aktif di VPS terkait.
                </div>
              </section>
            </div>
          ) : null}

          {view === "jobs_logs" && config ? (() => {
            const allRuns = schedData?.recentRuns || [];
            const q = jobsSearch.trim().toLowerCase();
            const filteredRuns = allRuns.filter((run) => {
              if (jobsStatusFilter !== "all" && run.status !== jobsStatusFilter) return false;
              if (!q) return true;
              return `${run.jobId} ${run.workerHost || ""} ${run.username || ""} ${run.errorMessage || ""} ${run.status}`.toLowerCase().includes(q);
            });
            const pageSize = 10;
            const totalPages = Math.max(1, Math.ceil(filteredRuns.length / pageSize));
            const safePage = Math.min(jobsPage, totalPages);
            const pagedRuns = filteredRuns.slice((safePage - 1) * pageSize, safePage * pageSize);
            return (
              <div className="flex flex-col gap-4">
                <section className="rounded-lg border border-border bg-card p-5">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-medium text-foreground">Jobs &amp; Queue Logs</h2>
                      <p className="text-[11px] text-faint">Monitoring detail antrean worker, riwayat eksekusi jobs, pencarian, filter status, pagination, dan aksi retry.</p>
                    </div>
                    <button
                      type="button"
                      disabled={schedLoading}
                      onClick={() => void loadSchedulerTelemetry()}
                      className="rounded-md border border-border bg-background px-2.5 py-1 text-[11px] font-medium hover:bg-surface-hover disabled:opacity-50"
                    >
                      {schedLoading ? "Refreshing..." : "Refresh Jobs"}
                    </button>
                  </div>
                  <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-md border border-border bg-background p-3">
                      <div className="text-[10px] font-semibold uppercase text-faint">Pending</div>
                      <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-warning">{schedData?.queueCounts?.pending ?? 0}</div>
                    </div>
                    <div className="rounded-md border border-border bg-background p-3">
                      <div className="text-[10px] font-semibold uppercase text-faint">Running</div>
                      <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-info">{schedData?.queueCounts?.running ?? 0}</div>
                    </div>
                    <div className="rounded-md border border-border bg-background p-3">
                      <div className="text-[10px] font-semibold uppercase text-faint">Failed</div>
                      <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-destructive">{schedData?.queueCounts?.failed ?? 0}</div>
                    </div>
                    <div className="rounded-md border border-border bg-background p-3">
                      <div className="text-[10px] font-semibold uppercase text-faint">Active Workers</div>
                      <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-success">{schedData?.heartbeats?.filter((h) => h.freshness === "live").length ?? 0}</div>
                    </div>
                  </div>
                  <div className="mb-3 flex flex-wrap items-center gap-2">
                    <label className="flex min-w-[200px] flex-1 items-center gap-1.5 text-[11px] text-faint">
                      <span>Search</span>
                      <input
                        value={jobsSearch}
                        onChange={(e) => { setJobsSearch(e.target.value); setJobsPage(1); }}
                        placeholder="Search job ID, worker, owner, error..."
                        className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                      />
                    </label>
                    <label className="flex items-center gap-1.5 text-[11px] text-faint">
                      <span>Status</span>
                      <select
                        value={jobsStatusFilter}
                        onChange={(e) => { setJobsStatusFilter(e.target.value as "all" | "completed" | "running" | "failed" | "cancelled"); setJobsPage(1); }}
                        className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                      >
                        <option value="all">All Status</option>
                        <option value="completed">Completed</option>
                        <option value="running">Running</option>
                        <option value="failed">Failed</option>
                      </select>
                    </label>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[680px] text-left text-xs">
                      <thead>
                        <tr className="border-b border-border text-[10px] uppercase tracking-[0.06em] text-faint">
                          <th className="py-1.5 pr-3 font-medium">Started</th>
                          <th className="py-1.5 pr-3 font-medium">Job / Try</th>
                          <th className="py-1.5 pr-3 font-medium">Worker / Owner</th>
                          <th className="py-1.5 pr-3 font-medium">Status</th>
                          <th className="py-1.5 pr-3 font-medium">Output / Error</th>
                          <th className="py-1.5 pr-3 font-medium">Duration</th>
                          <th className="py-1.5 font-medium">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pagedRuns.length === 0 ? (
                          <tr><td colSpan={7} className="py-3 text-faint">{schedLoading ? "Loading job logs..." : "Tidak ada job run yang cocok."}</td></tr>
                        ) : (
                          pagedRuns.map((run) => (
                            <tr key={run.id} className="border-b border-border/60">
                              <td className="whitespace-nowrap py-1.5 pr-3 font-mono text-[11px] text-faint">{run.startedAt ? run.startedAt.slice(0, 19).replace("T", " ") : "-"}</td>
                              <td className="py-1.5 pr-3 font-mono text-[11px]">{run.jobId} <span className="text-faint">(try #{run.attempt})</span></td>
                              <td className="py-1.5 pr-3 font-mono text-[11px] text-faint">{run.workerHost || "-"} · {run.username || "system"}</td>
                              <td className="py-1.5 pr-3">
                                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${run.status === "failed" ? "border-destructive-border bg-destructive-soft text-destructive" : run.status === "running" ? "border-info-border bg-info-soft text-info" : "border-success-border bg-success-soft text-success"}`}>
                                  {run.status}
                                </span>
                              </td>
                              <td className="max-w-xs truncate py-1.5 pr-3 text-[11px] text-foreground">
                                {run.errorMessage ? `Error: ${run.errorMessage}` : `Found ${run.rolesFound} role(s) -> pipeline`}
                              </td>
                              <td className="whitespace-nowrap py-1.5 pr-3 tabular-nums text-faint">{run.durationMs !== null ? `${run.durationMs} ms` : "-"}</td>
                              <td className="whitespace-nowrap py-1.5">
                                <div className="flex items-center gap-1">
                                  {(run.status === "failed" || run.status === "cancelled") ? (
                                    <button
                                      type="button"
                                      disabled={Boolean(runningAction)}
                                      onClick={() => void runJobQueueAction("retry", run.jobId)}
                                      className="rounded border border-border bg-card px-2 py-0.5 text-[10px] font-medium text-foreground hover:bg-surface-hover disabled:opacity-50"
                                    >
                                      Retry
                                    </button>
                                  ) : null}
                                  {(run.status === "pending" || run.status === "running") ? (
                                    <button
                                      type="button"
                                      disabled={Boolean(runningAction)}
                                      onClick={() => void runJobQueueAction("cancel", run.jobId)}
                                      className="rounded border border-warning-border bg-warning-soft px-2 py-0.5 text-[10px] font-medium text-warning hover:opacity-90 disabled:opacity-50"
                                    >
                                      Cancel
                                    </button>
                                  ) : null}
                                  <button
                                    type="button"
                                    onClick={() => setResourceInfoModal({
                                      title: `Job Detail: ${run.jobId}`,
                                      body: `Status: ${run.status} | Attempt: #${run.attempt} | Host: ${run.workerHost || "-"} | User: ${run.username || "system"} | Roles Found: ${run.rolesFound} | Duration: ${run.durationMs !== null ? `${run.durationMs} ms` : "-"}${run.errorMessage ? ` | Error: ${run.errorMessage}` : ""}`,
                                    })}
                                    className="rounded border border-border bg-card px-2 py-0.5 text-[10px] font-medium text-foreground hover:bg-surface-hover"
                                  >
                                    Detail
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-3 flex items-center justify-between text-[11px] text-faint">
                    <span>Showing {pagedRuns.length} of {filteredRuns.length} run(s)</span>
                    <div className="flex items-center gap-1.5">
                      <button type="button" disabled={safePage <= 1} onClick={() => setJobsPage((p) => Math.max(1, p - 1))} className="rounded border border-border px-2 py-0.5 hover:bg-surface-hover disabled:opacity-40">Prev</button>
                      <span className="font-mono">{safePage}/{totalPages}</span>
                      <button type="button" disabled={safePage >= totalPages} onClick={() => setJobsPage((p) => Math.min(totalPages, p + 1))} className="rounded border border-border px-2 py-0.5 hover:bg-surface-hover disabled:opacity-40">Next</button>
                    </div>
                  </div>
                </section>
              </div>
            );
          })() : null}

          {view === "sot" && config ? (
            <div className="flex flex-col gap-4">
              <section className="rounded-lg border border-border bg-card p-5 transition-colors duration-150">
                <h2 className="mb-3 text-sm font-medium text-foreground">Failover SOT Priority Order</h2>
                <div className="flex flex-col gap-2">
                  {config.sotPriority.map((entry, idx) => (
                    <div key={`${entry.tier}-${idx}`} className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-xs">
                      <div className="flex items-center gap-3">
                        <span className="font-medium tabular-nums text-faint">#{idx + 1}</span>
                        <label className="flex items-center gap-2">
                          <input type="checkbox" checked={entry.enabled} onChange={(e) => { const next = [...config.sotPriority]; next[idx] = { ...entry, enabled: e.target.checked }; setConfig({ ...config, sotPriority: next }); }} />
                          <span className="font-medium uppercase text-foreground">{entry.tier}</span>
                        </label>
                      </div>
                      <div className="flex gap-1">
                        <button type="button" onClick={() => moveSot(idx, -1)} className="rounded border border-border px-2 py-0.5 hover:bg-surface-hover">Up</button>
                        <button type="button" onClick={() => moveSot(idx, 1)} className="rounded border border-border px-2 py-0.5 hover:bg-surface-hover">Down</button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="rounded-lg border border-border bg-card p-5 transition-colors duration-150">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-medium text-foreground">Backup Matrix (Group A & B)</h2>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={Boolean(syncingAction)} onClick={() => void triggerMysqlBackup("backup", false)} className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50">{syncingAction === "backup:live" ? "Running..." : "Backup Now"}</button>
                    <button type="button" disabled={Boolean(syncingAction)} onClick={() => void triggerMysqlBackup("restore", true)} className="rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-surface-hover disabled:opacity-50">{syncingAction === "restore:dry" ? "Running..." : "Restore Dry-Run"}</button>
                    <button type="button" disabled={Boolean(syncingAction)} onClick={() => void triggerMysqlBackup("restore", false)} className="rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-surface-hover disabled:opacity-50">{syncingAction === "restore:live" ? "Running..." : "Restore Only-Empty"}</button>
                    <button type="button" onClick={() => void runCommand("replication.catch_up", "all")} className="rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-surface-hover">Catch-Up Outbox ({replication?.pending ?? 0})</button>
                  </div>
                </div>
                {syncResult ? <div className="mb-3 text-xs text-foreground">{syncResult}</div> : null}
                <div className="max-h-80 overflow-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-faint">
                        <th className="py-1.5 pr-3 font-medium">Table</th>
                        <th className="py-1.5 pr-3 font-medium">Group</th>
                        <th className="py-1.5 pr-3 font-medium">MySQL Rows</th>
                        <th className="py-1.5 pr-3 font-medium">Local Rows</th>
                        <th className="py-1.5 font-medium">Last Snapshot</th>
                      </tr>
                    </thead>
                    <tbody>
                      {backupMatrix.length === 0 ? (
                        <tr><td colSpan={5} className="py-2 text-faint">{matrixLoading ? "Loading backup matrix..." : "No backup status loaded yet."}</td></tr>
                      ) : (
                        backupMatrix.map((row) => (
                          <tr key={row.table} className="border-b border-border/60">
                            <td className="py-1.5 pr-3 font-mono">{row.table}</td>
                            <td className="py-1.5 pr-3 uppercase">{row.group}</td>
                            <td className="py-1.5 pr-3 tabular-nums">{row.mysqlRowCount ?? "-"}</td>
                            <td className="py-1.5 pr-3 tabular-nums">{row.localExists ? (row.localRowCount ?? 0) : "missing"}</td>
                            <td className="py-1.5 text-faint">{row.localUpdatedAt ? row.localUpdatedAt.slice(0, 19).replace("T", " ") : "-"}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="rounded-lg border border-border bg-card p-5 transition-colors duration-150">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-medium text-foreground">DB Sync &amp; Replication Log</h2>
                    <p className="text-[11px] text-faint">
                      Pending: {replication?.pending ?? 0} | Applied: {replication?.applied ?? 0} | Failed: {replication?.failed ?? 0}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Replication log filter"
                      value={repFilter}
                      onChange={(e) => setRepFilter(e.target.value as "all" | "pending" | "applied" | "failed")}
                      className="rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground"
                    >
                      <option value="all">All Status</option>
                      <option value="pending">Pending</option>
                      <option value="applied">Applied</option>
                      <option value="failed">Failed</option>
                    </select>
                    <button
                      type="button"
                      disabled={repLoading}
                      onClick={() => void loadReplicationEvents()}
                      className="rounded-md border border-border px-2.5 py-1 text-xs hover:bg-surface-hover disabled:opacity-50"
                    >
                      {repLoading ? "Loading..." : "Reload"}
                    </button>
                  </div>
                </div>
                <div className="max-h-72 overflow-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-faint">
                        <th className="py-1.5 pr-3 font-medium">Time</th>
                        <th className="py-1.5 pr-3 font-medium">Table</th>
                        <th className="py-1.5 pr-3 font-medium">Op</th>
                        <th className="py-1.5 pr-3 font-medium">Status</th>
                        <th className="py-1.5 pr-3 font-medium">Tries</th>
                        <th className="py-1.5 font-medium">Detail / Error</th>
                      </tr>
                    </thead>
                    <tbody>
                      {repEvents.filter((ev) => repFilter === "all" || ev.status === repFilter).length === 0 ? (
                        <tr><td colSpan={6} className="py-2 text-faint">{repLoading ? "Loading replication events..." : "Belum ada event sinkronisasi database."}</td></tr>
                      ) : (
                        repEvents
                          .filter((ev) => repFilter === "all" || ev.status === repFilter)
                          .map((ev) => (
                            <tr key={ev.id} className="border-b border-border/60">
                              <td className="whitespace-nowrap py-1.5 pr-3 font-mono text-[11px] text-faint">{(ev.updatedAt || ev.createdAt) ? (ev.updatedAt || ev.createdAt || "").slice(0, 19).replace("T", " ") : "-"}</td>
                              <td className="py-1.5 pr-3 font-mono">{ev.table}{ev.pk ? <span className="block truncate text-[9px] text-faint">{ev.pk}</span> : null}</td>
                              <td className="py-1.5 pr-3 uppercase">{ev.op || ev.operation || "-"}</td>
                              <td className={`py-1.5 pr-3 font-medium ${ev.status === "failed" ? "text-destructive" : "text-foreground"}`}>{ev.status}</td>
                              <td className="py-1.5 pr-3 tabular-nums">{ev.attempts ?? 0}</td>
                              <td className="max-w-xs truncate py-1.5 text-faint">{ev.lastError || "-"}</td>
                            </tr>
                          ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          ) : null}

          {view === "logs" ? (
            <div className="flex flex-col gap-4">
              <section className="rounded-lg border border-border bg-card p-5 transition-colors duration-150">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1">
                    {ALLOWED_LOG_KEYS.map((k) => (
                      <button key={k} type="button" onClick={() => setLogKey(k)} className={`rounded-md px-2.5 py-1 text-xs font-medium ${logKey === k ? "border border-brand-border bg-brand-soft text-brand-text" : "border border-border hover:bg-surface-hover"}`}>
                        {k}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-1 text-[11px] text-faint">
                      <span>Lines</span>
                      <select value={logLineCount} onChange={(e) => setLogLineCount(Number(e.target.value))} className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground transition-colors focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20">
                        <option value={60}>60 lines</option>
                        <option value={120}>120 lines</option>
                        <option value={250}>250 lines</option>
                      </select>
                    </label>
                    <label className="flex items-center gap-1 text-[11px] text-faint">
                      <span>Filter</span>
                      <input value={localLogFilter} onChange={(e) => setLocalLogFilter(e.target.value)} placeholder="Filter log..." className="w-32 rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground" />
                    </label>
                    <button type="button" disabled={logLines.length === 0} onClick={() => { const blob = new Blob([logLines.join("\n")], { type: "text/plain;charset=utf-8" }); const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = `local-${logKey}.log`; a.click(); URL.revokeObjectURL(url); }} className="rounded-md border border-border px-2.5 py-1 text-xs hover:bg-surface-hover disabled:opacity-50">Download .log</button>
                    <button type="button" disabled={logsLoading} onClick={() => void loadLogs(logKey, logLineCount)} className="rounded-md border border-border px-2.5 py-1 text-xs hover:bg-surface-hover disabled:opacity-50">{logsLoading ? "Loading..." : "Reload"}</button>
                  </div>
                </div>
                <pre className="max-h-80 overflow-auto rounded-md border border-border bg-background p-3 font-mono text-[11px] leading-relaxed">
                  {(() => {
                    const q = localLogFilter.trim().toLowerCase();
                    const visible = q ? logLines.filter((l) => l.toLowerCase().includes(q)) : logLines;
                    if (visible.length === 0) return <span className="text-faint">No log output available.</span>;
                    return visible.map((line, i) => {
                      const isErr = /error|fatal|exception|failed/i.test(line);
                      const isWarn = !isErr && /warn|retry|timeout/i.test(line);
                      return (
                        <div key={`${i}-${line.slice(0, 12)}`} className={isErr ? "text-red-400" : isWarn ? "text-amber-400" : "text-foreground"}>
                          {line}
                        </div>
                      );
                    });
                  })()}
                </pre>
              </section>
              <DeployAndRemoteLogsPanel nodes={config?.nodes || []} onNotify={(kind, title, detail) => { if (kind === "ok") toastSuccess(title, detail); else toastError(title, detail); }} />

              <section className="rounded-lg border border-border bg-card p-5 transition-colors duration-150">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-medium text-foreground">Command Queue History</h2>
                    <p className="text-[11px] text-faint">Antrean perintah kontrol VPS (co_server_commands) yang dijalankan oleh server-control-agent.mjs. Jika worker.start nyangkut PENDING, pastikan agent.mjs aktif pada node target atau klik Cancel.</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-1.5 text-[11px] text-faint">
                      <span>Search</span>
                      <input
                        value={cmdSearch}
                        onChange={(e) => { setCmdSearch(e.target.value); setCmdPage(1); }}
                        placeholder="Filter action / node / result..."
                        className="rounded-md border border-border bg-background px-2.5 py-1 text-xs text-foreground"
                      />
                    </label>
                    <label className="flex items-center gap-1.5 text-[11px] text-faint">
                      <span>Status</span>
                      <select
                        aria-label="Command status filter"
                        value={cmdFilter}
                        onChange={(e) => { setCmdFilter(e.target.value as "all" | "pending" | "running" | "completed" | "failed"); setCmdPage(1); }}
                        className="rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground"
                      >
                      <option value="all">All Status</option>
                      <option value="pending">Pending</option>
                      <option value="running">Running</option>
                      <option value="completed">Completed</option>
                      <option value="failed">Failed</option>
                      </select>
                    </label>
                  </div>
                </div>
                <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="rounded-md border border-border bg-background px-3 py-2 text-[11px]"><span className="text-faint">Total</span><div className="font-mono text-sm font-semibold text-foreground">{commands.length}</div></div>
                  <div className="rounded-md border border-warning-border/60 bg-warning-soft/30 px-3 py-2 text-[11px]"><span className="text-faint">Pending</span><div className="font-mono text-sm font-semibold text-warning">{commands.filter((c) => c.status === "pending").length}</div></div>
                  <div className="rounded-md border border-success-border/60 bg-success-soft/30 px-3 py-2 text-[11px]"><span className="text-faint">Completed</span><div className="font-mono text-sm font-semibold text-success">{commands.filter((c) => c.status === "completed").length}</div></div>
                  <div className="rounded-md border border-destructive-border/60 bg-destructive-soft/30 px-3 py-2 text-[11px]"><span className="text-faint">Failed</span><div className="font-mono text-sm font-semibold text-destructive">{commands.filter((c) => c.status === "failed").length}</div></div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-[10px] uppercase tracking-[0.06em] text-faint">
                        <th className="py-1.5 pr-3 font-medium">Action / Node</th>
                        <th className="py-1.5 pr-3 font-medium">Status</th>
                        <th className="py-1.5 pr-3 font-medium">Requested / Claimed By</th>
                        <th className="py-1.5 pr-3 font-medium">Output / Result</th>
                        <th className="py-1.5 text-right font-medium">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(() => {
                        const q = cmdSearch.trim().toLowerCase();
                        const filtered = commands.filter((cmd) => {
                          if (cmdFilter !== "all" && cmd.status !== cmdFilter) return false;
                          if (!q) return true;
                          return `${cmd.action} ${cmd.targetNodeId} ${cmd.requestedBy} ${cmd.claimedBy || ""} ${cmd.result || ""}`.toLowerCase().includes(q);
                        });
                        const pageSize = 10;
                        const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
                        const safePage = Math.min(Math.max(1, cmdPage), totalPages);
                        const pageRows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);
                        if (pageRows.length === 0) {
                          return <tr><td colSpan={5} className="py-2 text-faint">No matching commands found.</td></tr>;
                        }
                        return pageRows.map((cmd) => (
                          <tr key={cmd.id} className="border-b border-border/60">
                            <td className="py-1.5 pr-3 font-mono text-[11px]">{cmd.action} <span className="text-faint">→ {cmd.targetNodeId}</span></td>
                            <td className="py-1.5 pr-3">
                              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase ${cmd.status === "failed" ? "border-destructive-border bg-destructive-soft text-destructive" : cmd.status === "pending" ? "border-warning-border bg-warning-soft text-warning" : cmd.status === "completed" ? "border-success-border bg-success-soft text-success" : "border-info-border bg-info-soft text-info"}`}>
                                {cmd.status}
                              </span>
                            </td>
                            <td className="py-1.5 pr-3 font-mono text-[11px] text-faint">{cmd.requestedBy} / {cmd.claimedBy || "waiting"}</td>
                            <td className="max-w-sm truncate py-1.5 pr-3 font-mono text-[11px] text-foreground">{cmd.result || "Menunggu eksekusi agent..."}</td>
                            <td className="py-1.5 text-right">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => setCmdDetail(cmd)}
                                  className="rounded border border-border bg-background px-2 py-0.5 text-[10px] font-medium text-foreground hover:bg-surface-hover"
                                >
                                  Detail
                                </button>
                                {cmd.status === "pending" || cmd.status === "running" ? (
                                  <button
                                    type="button"
                                    disabled={cancelingCmdId === cmd.id}
                                    onClick={async () => {
                                      const isForce = cmd.status === "running";
                                      setCancelingCmdId(cmd.id);
                                      try {
                                        const res = await fetch("/api/admin/server-control/commands", {
                                          method: "POST",
                                          headers: { "Content-Type": "application/json" },
                                          body: JSON.stringify({
                                            action: isForce ? "force_cancel_command" : "cancel_command",
                                            commandId: cmd.id,
                                          }),
                                        });
                                        const data = await res.json();
                                        if (data.ok) {
                                          toastSuccess(
                                            isForce ? "Command Force Cancelled" : "Command Cancelled",
                                            `Command ${cmd.id} dibatalkan.`,
                                          );
                                          setCommands((prev) => prev.map((c) => (c.id === cmd.id ? { ...c, status: "failed", result: isForce ? "Force cancelled by admin" : "Cancelled by admin" } : c)));
                                        } else {
                                          toastError("Cancel Failed", "Command tidak ditemukan atau sudah selesai.");
                                        }
                                      } finally {
                                        setCancelingCmdId("");
                                      }
                                    }}
                                    className="rounded border border-destructive-border bg-destructive-soft px-2 py-0.5 text-[10px] font-medium text-destructive hover:opacity-90 disabled:opacity-50"
                                  >
                                    {cancelingCmdId === cmd.id ? "..." : cmd.status === "running" ? "Force Cancel" : "Cancel"}
                                  </button>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        ));
                      })()}
                    </tbody>
                  </table>
                </div>
                {(() => {
                  const q = cmdSearch.trim().toLowerCase();
                  const filteredCount = commands.filter((cmd) => {
                    if (cmdFilter !== "all" && cmd.status !== cmdFilter) return false;
                    if (!q) return true;
                    return `${cmd.action} ${cmd.targetNodeId} ${cmd.requestedBy} ${cmd.claimedBy || ""} ${cmd.result || ""}`.toLowerCase().includes(q);
                  }).length;
                  const totalPages = Math.max(1, Math.ceil(filteredCount / 10));
                  const safePage = Math.min(Math.max(1, cmdPage), totalPages);
                  return (
                    <div className="mt-3 flex items-center justify-between gap-2 text-[11px] text-faint">
                      <span>Showing {filteredCount === 0 ? 0 : Math.min(10, filteredCount - (safePage - 1) * 10)} of {filteredCount} command(s) · Page {safePage}/{totalPages}</span>
                      <div className="flex items-center gap-1.5">
                        <button type="button" disabled={safePage <= 1} onClick={() => setCmdPage((p) => Math.max(1, p - 1))} className="rounded border border-border bg-background px-2 py-1 text-[10px] font-medium text-foreground disabled:opacity-40">Prev</button>
                        <button type="button" disabled={safePage >= totalPages} onClick={() => setCmdPage((p) => Math.min(totalPages, p + 1))} className="rounded border border-border bg-background px-2 py-1 text-[10px] font-medium text-foreground disabled:opacity-40">Next</button>
                      </div>
                    </div>
                  );
                })()}
              </section>
            </div>
          ) : null}
        </main>
      </div>

      {dnsModalOpen && config ? (
        <div className="fixed inset-0 z-[10040] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg rounded-lg border border-border bg-card p-5 shadow-xl">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">Edit Global DNS &amp; Manual Failover</h3>
              <button type="button" onClick={() => setDnsModalOpen(false)} className="rounded border border-border px-2 py-0.5 text-xs text-faint hover:bg-surface-hover">Close</button>
            </div>
            <div className="grid gap-3">
              <label className="flex flex-col gap-1 text-[11px] text-faint">
                Cloudflare Zone ID
                <input
                  value={config.tunnel.cfZoneId}
                  onChange={(e) => setConfig({ ...config, tunnel: { ...config.tunnel, cfZoneId: e.target.value } })}
                  placeholder="Cloudflare Zone ID"
                  className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground"
                />
              </label>
              <label className="flex flex-col gap-1 text-[11px] text-faint">
                DNS Record Name
                <input
                  value={config.tunnel.cfRecordName}
                  onChange={(e) => setConfig({ ...config, tunnel: { ...config.tunnel, cfRecordName: e.target.value } })}
                  placeholder="e.g. career.asal.my.id"
                  className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground"
                />
              </label>
              <label className="flex flex-col gap-1 text-[11px] text-faint">
                Cloudflare API Token
                <input
                  type="password"
                  value={config.tunnel.cfApiToken || ""}
                  onChange={(e) => setConfig({ ...config, tunnel: { ...config.tunnel, cfApiToken: e.target.value } })}
                  placeholder={config.tunnel.hasCfApiToken ? "CF API Token saved (kosongkan jika tidak ganti)" : "Cloudflare API Token"}
                  className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground"
                />
              </label>
              <label className="flex flex-col gap-1 text-[11px] text-faint">
                Active DNS Node
                <select
                  value={config.tunnel.activeNodeId}
                  onChange={(e) => setConfig({ ...config, tunnel: { ...config.tunnel, activeNodeId: e.target.value } })}
                  className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                >
                  {config.nodes.map((n) => (
                    <option key={n.id} value={n.id}>{n.name} ({n.id})</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setDnsModalOpen(false)} className="rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-brand-foreground hover:bg-brand-200">Done (Click Save Config)</button>
            </div>
          </div>
        </div>
      ) : null}

      {gitRepoModalOpen && config ? (
        <div className="fixed inset-0 z-[10040] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg rounded-lg border border-border bg-card p-5 shadow-xl">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">Edit GitHub Repository (Global Auto-Clone)</h3>
              <button type="button" onClick={() => setGitRepoModalOpen(false)} className="rounded border border-border px-2 py-0.5 text-xs text-faint hover:bg-surface-hover">Close</button>
            </div>
            <div className="grid gap-3">
              <label className="flex flex-col gap-1 text-[11px] text-faint">
                Repository URL (HTTPS)
                <input
                  value={config.gitRepo?.url ?? "https://github.com/aqshalzuhdi/career-ops.git"}
                  onChange={(e) => setConfig({ ...config, gitRepo: { url: e.target.value, branch: config.gitRepo?.branch || "main", hasPat: config.gitRepo?.hasPat, pat: config.gitRepo?.pat } })}
                  placeholder="https://github.com/owner/repo.git"
                  className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground"
                />
              </label>
              <label className="flex flex-col gap-1 text-[11px] text-faint">
                Branch
                <input
                  value={config.gitRepo?.branch ?? "main"}
                  onChange={(e) => setConfig({ ...config, gitRepo: { url: config.gitRepo?.url || "https://github.com/aqshalzuhdi/career-ops.git", branch: e.target.value, hasPat: config.gitRepo?.hasPat, pat: config.gitRepo?.pat } })}
                  placeholder="main"
                  className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground"
                />
              </label>
              <label className="flex flex-col gap-1 text-[11px] text-faint">
                Classic PAT (Private Repo)
                <input
                  type="password"
                  value={config.gitRepo?.pat ?? ""}
                  onChange={(e) => setConfig({ ...config, gitRepo: { url: config.gitRepo?.url || "https://github.com/aqshalzuhdi/career-ops.git", branch: config.gitRepo?.branch || "main", hasPat: config.gitRepo?.hasPat, pat: e.target.value } })}
                  placeholder={config.gitRepo?.hasPat ? "PAT saved (kosongkan jika tidak ganti)" : "ghp_..."}
                  className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground"
                />
              </label>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setGitRepoModalOpen(false)} className="rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-brand-foreground hover:bg-brand-200">Done (Click Save Config)</button>
            </div>
          </div>
        </div>
      ) : null}

      {nodeModal && config && config.nodes[nodeModal.index] ? (() => {
        const idx = nodeModal.index;
        const node = config.nodes[idx];
        const tokenActive = Boolean(node.hasAgentToken || node.agentToken);
        const cronSnippet = `* * * * * CAREER_OPS_NODE_ID="${node.id}" CAREER_OPS_NODE_TOKEN="${node.agentToken || "<NODE_TOKEN>"}" node /opt/career-ops/web/scripts/server-control-agent.mjs --once >> /tmp/co-agent.log 2>&1`;
        return (
          <div className="fixed inset-0 z-[10040] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true">
            <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-border bg-card p-5 shadow-xl">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-foreground">{nodeModal.isNew ? "Add Server Node (VPS)" : `Edit Server Node: ${node.name}`}</h3>
                <button type="button" onClick={() => setNodeModal(null)} className="rounded border border-border px-2 py-0.5 text-xs text-faint hover:bg-surface-hover">Close</button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-[11px] text-faint">
                  Node Name
                  <input value={node.name} onChange={(e) => { const next = [...config.nodes]; next[idx] = { ...node, name: e.target.value }; setConfig({ ...config, nodes: next }); }} placeholder="e.g. VPS 1 (Primary)" className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground" />
                </label>
                <label className="flex flex-col gap-1 text-[11px] text-faint">
                  Role
                  <select value={node.role} onChange={(e) => { const next = [...config.nodes]; next[idx] = { ...node, role: e.target.value === "failover" || e.target.value === "lb_member" ? e.target.value : "primary" }; setConfig({ ...config, nodes: next }); }} className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground">
                    <option value="primary">Primary</option>
                    <option value="failover">Failover</option>
                    <option value="lb_member">LB Member</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-[11px] text-faint">
                  Host / Hostname
                  <input value={node.host} onChange={(e) => { const next = [...config.nodes]; next[idx] = { ...node, host: e.target.value }; setConfig({ ...config, nodes: next }); }} placeholder="Host / hostname" className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground" />
                </label>
                <label className="flex flex-col gap-1 text-[11px] text-faint">
                  Egress IP
                  <input value={node.egressIp} onChange={(e) => { const next = [...config.nodes]; next[idx] = { ...node, egressIp: e.target.value }; setConfig({ ...config, nodes: next }); }} placeholder="Egress IP" className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground" />
                </label>
                <label className="flex flex-col gap-1 text-[11px] text-faint sm:col-span-2">
                  Health URL (HTTPS)
                  <input value={node.healthUrl} onChange={(e) => { const next = [...config.nodes]; next[idx] = { ...node, healthUrl: e.target.value }; setConfig({ ...config, nodes: next }); }} placeholder="https://..." className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground" />
                </label>
              </div>

              <div className="mt-4 border-t border-border pt-3">
                <div className="mb-2 text-[11px] font-semibold uppercase text-faint">Agent Auth Token</div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-[11px] text-faint">
                    Auth Mode
                    <select value={node.authMode || (tokenActive ? "token" : "unauthenticated")} onChange={(e) => { const next = [...config.nodes]; next[idx] = { ...node, authMode: e.target.value === "token" ? "token" : "unauthenticated" }; setConfig({ ...config, nodes: next }); }} className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground">
                      <option value="token">Token Auth (Recommended)</option>
                      <option value="unauthenticated">Unauthenticated (Legacy)</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] text-faint">
                    Agent Token
                    <input type="password" value={node.agentToken || ""} onChange={(e) => { const next = [...config.nodes]; next[idx] = { ...node, agentToken: e.target.value, clearAgentToken: false }; setConfig({ ...config, nodes: next }); }} placeholder={node.hasAgentToken ? `Saved (${node.agentTokenPreview || "••••"})` : "Paste or generate agent token"} className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground" />
                  </label>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const bytes = new Uint8Array(12);
                      crypto.getRandomValues(bytes);
                      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
                      const next = [...config.nodes];
                      next[idx] = { ...node, agentToken: `co_node_${hex}`, authMode: "token", clearAgentToken: false };
                      setConfig({ ...config, nodes: next });
                      toastSuccess("Token Generated", `Generated token for ${node.name}. Click Save Config.`);
                    }}
                    className="rounded-md border border-border px-2.5 py-1 text-[11px] font-medium hover:bg-surface-hover"
                  >
                    Generate Token
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(cronSnippet);
                      toastSuccess("Copied!", `Copied agent cron command for ${node.id}.`);
                    }}
                    className="rounded-md border border-border px-2.5 py-1 text-[11px] font-medium hover:bg-surface-hover"
                  >
                    Copy Agent Cron
                  </button>
                  {tokenActive ? (
                    <button
                      type="button"
                      onClick={() => {
                        const next = [...config.nodes];
                        next[idx] = { ...node, agentToken: "", clearAgentToken: true, hasAgentToken: false, authMode: "unauthenticated" };
                        setConfig({ ...config, nodes: next });
                        toastSuccess("Token Revoked", `Token cleared for ${node.name}. Click Save Config.`);
                      }}
                      className="rounded-md border border-destructive-border bg-destructive-soft px-2.5 py-1 text-[11px] font-medium text-destructive"
                    >
                      Revoke Token
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="mt-4 border-t border-border pt-3">
                <div className="mb-2 flex items-center justify-between text-[11px]"><span className="font-semibold uppercase text-faint">SSH Provisioning</span><span className="text-[10px] text-faint">Wajib isi key/password lalu Save Config.</span></div>
                <div className="grid gap-3 sm:grid-cols-4">
                  <label className="flex flex-col gap-1 text-[11px] text-faint sm:col-span-2">
                    SSH Host / IP
                    <input value={node.ssh?.host || ""} onChange={(e) => { const next = [...config.nodes]; next[idx] = { ...node, ssh: { host: e.target.value, port: node.ssh?.port || 22, user: node.ssh?.user || "root", authType: node.ssh?.authType || "key", secret: node.ssh?.secret, hasSecret: node.ssh?.hasSecret } }; setConfig({ ...config, nodes: next }); }} placeholder="SSH host / IP" className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground" />
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] text-faint">
                    SSH Port
                    <input type="number" value={node.ssh?.port || 22} onChange={(e) => { const next = [...config.nodes]; next[idx] = { ...node, ssh: { host: node.ssh?.host || "", port: Number(e.target.value) || 22, user: node.ssh?.user || "root", authType: node.ssh?.authType || "key", secret: node.ssh?.secret, hasSecret: node.ssh?.hasSecret } }; setConfig({ ...config, nodes: next }); }} className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground" />
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] text-faint">
                    SSH User
                    <input value={node.ssh?.user || "root"} onChange={(e) => { const next = [...config.nodes]; next[idx] = { ...node, ssh: { host: node.ssh?.host || "", port: node.ssh?.port || 22, user: e.target.value, authType: node.ssh?.authType || "key", secret: node.ssh?.secret, hasSecret: node.ssh?.hasSecret } }; setConfig({ ...config, nodes: next }); }} placeholder="root" className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground" />
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] text-faint">
                    SSH Auth Type
                    <select aria-label="SSH auth type" value={node.ssh?.authType || "key"} onChange={(e) => { const next = [...config.nodes]; next[idx] = { ...node, ssh: { host: node.ssh?.host || "", port: node.ssh?.port || 22, user: node.ssh?.user || "root", authType: e.target.value === "password" ? "password" : "key", secret: node.ssh?.secret, hasSecret: node.ssh?.hasSecret } }; setConfig({ ...config, nodes: next }); }} className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground">
                      <option value="key">Key (PEM)</option>
                      <option value="password">Password</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] text-faint sm:col-span-3">
                    {(node.ssh?.authType || "key") === "password" ? "SSH Password" : "SSH Private Key (PEM)"}
                    {(node.ssh?.authType || "key") === "password" ? (
                      <input type="password" value={node.ssh?.secret || ""} onChange={(e) => { const next = [...config.nodes]; next[idx] = { ...node, ssh: { host: node.ssh?.host || "", port: node.ssh?.port || 22, user: node.ssh?.user || "root", authType: "password", secret: e.target.value, hasSecret: node.ssh?.hasSecret } }; setConfig({ ...config, nodes: next }); }} placeholder={node.ssh?.hasSecret ? "SSH Password saved (kosongkan jika tidak ganti)" : "SSH Password"} className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground" />
                    ) : (
                      <textarea rows={3} value={node.ssh?.secret || ""} onChange={(e) => { const next = [...config.nodes]; next[idx] = { ...node, ssh: { host: node.ssh?.host || "", port: node.ssh?.port || 22, user: node.ssh?.user || "root", authType: "key", secret: e.target.value, hasSecret: node.ssh?.hasSecret } }; setConfig({ ...config, nodes: next }); }} placeholder={node.ssh?.hasSecret ? "Saved (kosongkan jika tidak ganti)" : "Paste SSH Private Key (-----BEGIN OPENSSH PRIVATE KEY-----)"} className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-[10px] text-foreground" />
                    )}
                  </label>
                </div>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-[11px] text-faint">
                    Override Git Repo URL (opsional)
                    <input value={node.gitRepoUrl || ""} onChange={(e) => { const next = [...config.nodes]; next[idx] = { ...node, gitRepoUrl: e.target.value }; setConfig({ ...config, nodes: next }); }} placeholder="Kosong = ikut global" className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground" />
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] text-faint">
                    Override Branch (opsional)
                    <input value={node.gitRepoBranch || ""} onChange={(e) => { const next = [...config.nodes]; next[idx] = { ...node, gitRepoBranch: e.target.value }; setConfig({ ...config, nodes: next }); }} placeholder="Kosong = ikut global" className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground" />
                  </label>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={sshBusyNodeId === node.id}
                    onClick={async () => {
                      setSshBusyNodeId(node.id);
                      try {
                        const res = await fetch("/api/admin/server-control/nodes/provision", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ action: "test_ssh", nodeId: node.id, ssh: node.ssh }),
                        });
                        const data = await res.json();
                        if (data.ok) toastSuccess("SSH Connected", `${data.detail} (${data.latencyMs}ms)`);
                        else toastError("SSH Failed", data.detail || "Connection failed");
                      } finally {
                        setSshBusyNodeId("");
                      }
                    }}
                    className="rounded-md border border-border px-2.5 py-1 text-[11px] font-medium hover:bg-surface-hover disabled:opacity-50"
                  >
                    {sshBusyNodeId === node.id ? "Testing..." : "Test SSH"}
                  </button>
                  <button
                    type="button"
                    disabled={sshBusyNodeId === node.id}
                    onClick={async () => {
                      setSshBusyNodeId(node.id);
                      try {
                        const res = await fetch("/api/admin/server-control/nodes/provision", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ action: "clone_repo", nodeId: node.id, ssh: node.ssh }),
                        });
                        const data = await res.json();
                        if (data.ok) toastSuccess("Repo Synced", data.detail || `Cloned/updated ${node.id}`);
                        else toastError("Clone / Pull Failed", data.detail || data.error || "Operation failed");
                      } finally {
                        setSshBusyNodeId("");
                      }
                    }}
                    className="rounded-md border border-border px-2.5 py-1 text-[11px] font-medium hover:bg-surface-hover disabled:opacity-50"
                  >
                    {sshBusyNodeId === node.id ? "Syncing..." : "Clone / Pull Repo (SSH)"}
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(bootstrapBusyNodeId) || sshBusyNodeId === node.id}
                    onClick={async () => {
                      setBootstrapBusyNodeId(node.id);
                      setBootstrapResult(null);
                      try {
                        const res = await fetch("/api/admin/server-control/nodes/provision", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ action: "bootstrap_node", nodeId: node.id, ssh: node.ssh }),
                        });
                        const data = await res.json();
                        if (Array.isArray(data.steps)) {
                          setBootstrapResult({ nodeId: node.id, ok: Boolean(data.ok), steps: data.steps });
                        }
                        if (data.queued && data.commandId) {
                          toastSuccess("Bootstrap Queued", `${data.detail || `Queued ${data.commandId}`}`);
                          setBootstrapResult({
                            nodeId: node.id,
                            ok: true,
                            steps: [{ step: "queued", ok: true, detail: `${data.commandId} running in background. Open Logs & Commands for live step progress and error traces.` }],
                          });
                        } else if (data.ok) toastSuccess("Node Bootstrapped", data.detail || `${node.id} siap digunakan.`);
                        else toastError("Bootstrap Incomplete", data.detail || data.error || "Periksa detail step.");
                      } finally {
                        setBootstrapBusyNodeId("");
                      }
                    }}
                    className="rounded-md bg-brand px-2.5 py-1 text-[11px] font-medium text-brand-foreground hover:bg-brand-200 disabled:opacity-50"
                  >
                    {bootstrapBusyNodeId === node.id ? "Bootstrapping..." : "Bootstrap Node (Full Setup)"}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setNodeModal(null); setView("scheduler"); }}
                    className="rounded border border-border bg-card px-2 py-1 text-[10px] font-medium text-foreground hover:bg-surface-hover"
                  >
                    Open Cron &amp; Daemons
                  </button>
                </div>
                {bootstrapResult && bootstrapResult.nodeId === node.id ? (
                  <div className="mt-2 rounded-md border border-border bg-background p-2.5 text-[11px]">
                    <div className="mb-1.5 font-medium text-foreground">
                      Bootstrap Steps ({bootstrapResult.ok ? "ALL PASS" : "PARTIAL / FAILED"})
                    </div>
                    <ul className="space-y-1">
                      {bootstrapResult.steps.map((s) => (
                        <li key={s.step} className="flex items-start justify-between gap-2 font-mono text-[10px]">
                          <span className={s.ok ? "text-success" : "text-destructive"}>{s.ok ? "PASS" : "FAIL"} · {s.step}</span>
                          <span className="truncate text-right text-faint">{s.detail}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>

              <div className="mt-4 border-t border-border pt-3">
                <div className="mb-2 text-[11px] font-semibold uppercase text-faint">Cloudflare Tunnel (Per-Node)</div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-[11px] text-faint">
                    Tunnel Target
                    <input value={node.tunnelTarget || ""} onChange={(e) => { const next = [...config.nodes]; next[idx] = { ...node, tunnelTarget: e.target.value }; setConfig({ ...config, nodes: next }); }} placeholder="xxx.cfargotunnel.com or IP" className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground" />
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] text-faint">
                    Cloudflare Tunnel Token
                    <input type="password" value={node.cfTunnelToken || ""} onChange={(e) => { const next = [...config.nodes]; next[idx] = { ...node, cfTunnelToken: e.target.value, clearCfTunnelToken: false }; setConfig({ ...config, nodes: next }); }} placeholder={node.hasCfTunnelToken ? `Saved (${node.cfTunnelTokenPreview || "••••"})` : "Per-node Tunnel Token"} className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground" />
                  </label>
                </div>
              </div>

              <div className="mt-4 flex justify-end gap-2">
                <button type="button" onClick={() => setNodeModal(null)} className="rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-brand-foreground hover:bg-brand-200">Done (Click Save Config)</button>
              </div>
            </div>
          </div>
        );
      })() : null}

      {nodeDetailId && config ? (() => {
        const node = config.nodes.find((n) => n.id === nodeDetailId);
        if (!node) return null;
        const cronSnippet = `* * * * * CAREER_OPS_NODE_ID="${node.id}" CAREER_OPS_NODE_TOKEN="${node.agentToken || "<NODE_TOKEN>"}" node /opt/career-ops/web/scripts/server-control-agent.mjs --once >> /tmp/co-agent.log 2>&1`;
        return (
          <div className="fixed inset-0 z-[10040] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true">
            <div className="w-full max-w-lg rounded-lg border border-border bg-card p-5 shadow-xl">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-foreground">Node Detail: {node.name}</h3>
                <button type="button" onClick={() => setNodeDetailId(null)} className="rounded border border-border px-2 py-0.5 text-xs text-faint hover:bg-surface-hover">Close</button>
              </div>
              <dl className="grid grid-cols-2 gap-2 text-xs">
                <div><dt className="text-[10px] text-faint">Node ID</dt><dd className="font-mono text-foreground">{node.id}</dd></div>
                <div><dt className="text-[10px] text-faint">Role</dt><dd className="font-mono uppercase text-foreground">{node.role}</dd></div>
                <div><dt className="text-[10px] text-faint">Host</dt><dd className="font-mono text-foreground">{node.host || "-"}</dd></div>
                <div><dt className="text-[10px] text-faint">Egress IP</dt><dd className="font-mono text-foreground">{node.egressIp || "-"}</dd></div>
                <div><dt className="text-[10px] text-faint">Agent Auth</dt><dd className="font-mono text-foreground">{node.hasAgentToken ? `Saved (${node.agentTokenPreview || "active"})` : "No Auth"}</dd></div>
                <div><dt className="text-[10px] text-faint">Tunnel Target</dt><dd className="font-mono text-foreground">{node.tunnelTarget || "-"}</dd></div>
                <div><dt className="text-[10px] text-faint">SSH Host</dt><dd className="font-mono text-foreground">{node.ssh?.host ? `${node.ssh.user || "root"}@${node.ssh.host}:${node.ssh.port || 22}` : "-"}</dd></div>
                <div><dt className="text-[10px] text-faint">Last Seen</dt><dd className="font-mono text-foreground">{node.lastSeenAt ? new Date(node.lastSeenAt).toLocaleString() : "-"}</dd></div>
              </dl>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={() => { void navigator.clipboard?.writeText(node.id); toastSuccess("Copied", `Node ID ${node.id} disalin.`); }} className="rounded border border-border px-2.5 py-1 text-[11px] font-medium hover:bg-surface-hover">Copy ID</button>
                <button type="button" onClick={() => { void navigator.clipboard?.writeText(cronSnippet); toastSuccess("Copied", `Agent cron command disalin.`); }} className="rounded border border-border px-2.5 py-1 text-[11px] font-medium hover:bg-surface-hover">Copy Agent Cron</button>
              </div>
            </div>
          </div>
        );
      })() : null}

      {cmdDetail ? (
        <div className="fixed inset-0 z-[10040] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg rounded-lg border border-border bg-card p-5 shadow-xl">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">Command Detail: {cmdDetail.action}</h3>
              <button type="button" onClick={() => setCmdDetail(null)} className="rounded border border-border px-2 py-0.5 text-xs text-faint hover:bg-surface-hover">Close</button>
            </div>
            <dl className="grid grid-cols-2 gap-2 text-xs">
              <div><dt className="text-[10px] text-faint">Command ID</dt><dd className="font-mono text-foreground">{cmdDetail.id}</dd></div>
              <div><dt className="text-[10px] text-faint">Target Node</dt><dd className="font-mono text-foreground">{cmdDetail.targetNodeId}</dd></div>
              <div><dt className="text-[10px] text-faint">Status</dt><dd className="font-mono uppercase text-foreground">{cmdDetail.status}</dd></div>
              <div><dt className="text-[10px] text-faint">Requested / Claimed</dt><dd className="font-mono text-foreground">{cmdDetail.requestedBy} / {cmdDetail.claimedBy || "waiting"}</dd></div>
            </dl>
            <div className="mt-3">
              <div className="mb-1 text-[10px] text-faint">Output / Result</div>
              <pre className="max-h-60 overflow-auto whitespace-pre-wrap rounded border border-border bg-background p-2.5 font-mono text-[11px] text-foreground">{cmdDetail.result || "Menunggu eksekusi agent..."}</pre>
            </div>
          </div>
        </div>
      ) : null}

      {resourceModal && config ? (
        <div className="fixed inset-0 z-[10040] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg border border-border bg-card p-5 shadow-xl">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">
                {resourceModal.isNew ? "Add Resource" : `Edit ${resourceModal.kind === "database" ? "Database" : resourceModal.kind === "storage" ? "Object Storage" : "Redis Profile"}`}
              </h3>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setResourceInfoModal({
                    title: "Panduan Konfigurasi Resource",
                    body: "Pilih tipe resource (Database, Object Storage, atau Redis) pada combobox. Password & access key disimpan terenkripsi dan boleh dikosongkan saat Edit untuk mempertahankan nilai lama. Untuk replikasi & backup, lihat panel Failover SOT Priority dan Backup Matrix di tab Database & Storage.",
                  })}
                  className="rounded-md border border-border px-2 py-0.5 text-xs font-medium text-faint hover:bg-surface-hover"
                >
                  ?
                </button>
                <button type="button" onClick={() => setResourceModal(null)} className="rounded-md border border-border px-2 py-0.5 text-xs hover:bg-surface-hover">Tutup</button>
              </div>
            </div>
            {resourceModal.isNew ? (
              <div className="mb-3 flex flex-col gap-1 text-xs">
                <label className="font-medium text-foreground">Tipe Resource</label>
                <select
                  aria-label="Resource type selector"
                  value={resourceModal.kind}
                  onChange={(e) => {
                    const nextKind = e.target.value as "database" | "storage" | "redis";
                    if (nextKind === resourceModal.kind) return;
                    if (nextKind === "database") {
                      const idx = config.databases.length;
                      setConfig({
                        ...config,
                        databases: [...config.databases, { id: `db-${Date.now()}`, name: `Database ${idx + 1}`, engine: "mysql", host: "", port: 3306, database: "", username: "", sslMode: "required", poolSize: 5, role: "standby", replicationMode: "off", enabled: true }],
                      });
                      setResourceModal({ kind: "database", index: idx, isNew: true });
                    } else if (nextKind === "storage") {
                      const idx = config.objectStorages.length;
                      setConfig({
                        ...config,
                        objectStorages: [...config.objectStorages, { id: `s3-${Date.now()}`, name: `Storage ${idx + 1}`, provider: "s3", endpoint: "", region: "auto", bucket: "", prefix: "", role: "backup", enabled: true }],
                      });
                      setResourceModal({ kind: "storage", index: idx, isNew: true });
                    } else {
                      const prev = config.redisProfiles || [];
                      const idx = prev.length;
                      setConfig({
                        ...config,
                        redisProfiles: [...prev, { id: `redis-${Date.now()}`, name: `Redis ${idx + 1}`, role: idx === 0 ? "primary" : "standby", enabled: true, host: "", port: 6379, username: "", tls: false, keyPrefix: "co:", defaultTtlSeconds: 60, failOpen: true }],
                      });
                      setResourceModal({ kind: "redis", index: idx, isNew: true });
                    }
                  }}
                  className="rounded-md border border-border bg-background px-2.5 py-1.5 text-foreground"
                >
                  <option value="database">Database (MySQL / PostgreSQL)</option>
                  <option value="storage">Object Storage (U3 / S3 / R2 / MinIO)</option>
                  <option value="redis">Redis Cache</option>
                </select>
                <span className="text-[10px] text-faint">Input form otomatis menyesuaikan tipe resource yang dipilih.</span>
              </div>
            ) : null}
            {resourceModal.kind === "database" && config.databases[resourceModal.index] ? (() => {
              const item = config.databases[resourceModal.index];
              const update = (patch: Partial<DatabaseProfile>) => {
                const next = [...config.databases];
                next[resourceModal.index] = { ...item, ...patch };
                setConfig({ ...config, databases: next });
              };
              return (
                <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
                  <label className="flex flex-col gap-1 sm:col-span-2">
                    <span className="font-medium text-foreground">Nama Profil</span>
                    <input value={item.name} placeholder="Primary MySQL" onChange={(e) => update({ name: e.target.value })} className="rounded-md border border-border bg-background px-2.5 py-1.5 text-foreground" />
                    <span className="text-[10px] text-faint">Label identitas agar mudah dikenali di card Database &amp; Storage.</span>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-medium text-foreground">Engine</span>
                    <select value={item.engine} onChange={(e) => update({ engine: e.target.value === "postgresql" ? "postgresql" : "mysql" })} className="rounded-md border border-border bg-background px-2.5 py-1.5 text-foreground">
                      <option value="mysql">MySQL</option>
                      <option value="postgresql">PostgreSQL (Roadmap 0.161.0)</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-medium text-foreground">Role</span>
                    <select value={item.role} onChange={(e) => update({ role: e.target.value as DatabaseProfile["role"] })} className="rounded-md border border-border bg-background px-2.5 py-1.5 text-foreground">
                      <option value="primary">primary</option>
                      <option value="replica">replica</option>
                      <option value="standby">standby</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-medium text-foreground">Host</span>
                    <input value={item.host} placeholder="db.example.com" onChange={(e) => update({ host: e.target.value })} className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-foreground" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-medium text-foreground">Port</span>
                    <input type="number" value={item.port} placeholder="3306" onChange={(e) => update({ port: Number(e.target.value) || 3306 })} className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-foreground" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-medium text-foreground">Database Name</span>
                    <input value={item.database} placeholder="career_ops" onChange={(e) => update({ database: e.target.value })} className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-foreground" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-medium text-foreground">Username</span>
                    <input value={item.username} placeholder="db_user" onChange={(e) => update({ username: e.target.value })} className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-foreground" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-medium text-foreground">SSL Mode</span>
                    <select value={item.sslMode} onChange={(e) => update({ sslMode: e.target.value as DatabaseProfile["sslMode"] })} className="rounded-md border border-border bg-background px-2.5 py-1.5 text-foreground">
                      <option value="disabled">disabled</option>
                      <option value="required">required</option>
                      <option value="verify_ca">verify_ca</option>
                      <option value="verify_identity">verify_identity</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-medium text-foreground">Password</span>
                    <input type="password" value={item.secret || ""} placeholder={item.hasSecret ? "Saved (kosongkan untuk menjaga)" : "Password"} onChange={(e) => update({ secret: e.target.value })} className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-foreground" />
                    <span className="text-[10px] text-faint">Disimpan terenkripsi di server-control config.</span>
                  </label>
                  <label className="flex flex-col gap-1 sm:col-span-2">
                    <span className="font-medium text-foreground">CA Certificate PEM (Opsional)</span>
                    <textarea value={item.caCertPem || ""} placeholder={item.hasCaCert ? "CA Certificate saved (kosongkan untuk menjaga)" : "-----BEGIN CERTIFICATE-----"} onChange={(e) => update({ caCertPem: e.target.value, clearCaCert: false })} rows={2} className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-[10px] text-foreground" />
                  </label>
                </div>
              );
            })() : null}
            {resourceModal.kind === "storage" && config.objectStorages[resourceModal.index] ? (() => {
              const item = config.objectStorages[resourceModal.index];
              const update = (patch: Partial<ObjectStorageProfile>) => {
                const next = [...config.objectStorages];
                next[resourceModal.index] = { ...item, ...patch };
                setConfig({ ...config, objectStorages: next });
              };
              return (
                <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
                  <label className="flex flex-col gap-1 sm:col-span-2">
                    <span className="font-medium text-foreground">Nama Profil</span>
                    <input value={item.name} placeholder="U3 Backup Storage" onChange={(e) => update({ name: e.target.value })} className="rounded-md border border-border bg-background px-2.5 py-1.5 text-foreground" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-medium text-foreground">Provider</span>
                    <select value={item.provider} onChange={(e) => update({ provider: e.target.value as ObjectStorageProfile["provider"] })} className="rounded-md border border-border bg-background px-2.5 py-1.5 text-foreground">
                      <option value="u3">u3</option>
                      <option value="s3">s3</option>
                      <option value="r2">r2</option>
                      <option value="minio">minio</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-medium text-foreground">Role</span>
                    <select value={item.role} onChange={(e) => update({ role: e.target.value as ObjectStorageProfile["role"] })} className="rounded-md border border-border bg-background px-2.5 py-1.5 text-foreground">
                      <option value="primary">primary</option>
                      <option value="backup">backup</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 sm:col-span-2">
                    <span className="font-medium text-foreground">Endpoint URL</span>
                    <input value={item.endpoint} placeholder="https://s3.example.com" onChange={(e) => update({ endpoint: e.target.value })} className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-foreground" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-medium text-foreground">Bucket</span>
                    <input value={item.bucket} placeholder="career-ops-data" onChange={(e) => update({ bucket: e.target.value })} className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-foreground" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-medium text-foreground">Region</span>
                    <input value={item.region} placeholder="auto" onChange={(e) => update({ region: e.target.value })} className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-foreground" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-medium text-foreground">Access Key</span>
                    <input type="password" value={item.accessKey || ""} placeholder={item.hasAccessKey ? "Saved" : "Access Key"} onChange={(e) => update({ accessKey: e.target.value })} className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-foreground" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-medium text-foreground">Secret Key</span>
                    <input type="password" value={item.secretKey || ""} placeholder={item.hasSecretKey ? "Saved" : "Secret Key"} onChange={(e) => update({ secretKey: e.target.value })} className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-foreground" />
                  </label>
                </div>
              );
            })() : null}
            {resourceModal.kind === "redis" && (config.redisProfiles || [])[resourceModal.index] ? (() => {
              const list = config.redisProfiles || [];
              const item = list[resourceModal.index];
              const update = (patch: Partial<RedisProfile>) => {
                const next = [...list];
                next[resourceModal.index] = { ...item, ...patch };
                setConfig({ ...config, redisProfiles: next });
              };
              return (
                <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
                  <label className="flex flex-col gap-1 sm:col-span-2">
                    <span className="font-medium text-foreground">Nama Profil</span>
                    <input value={item.name} placeholder="Primary Redis" onChange={(e) => update({ name: e.target.value })} className="rounded-md border border-border bg-background px-2.5 py-1.5 text-foreground" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-medium text-foreground">Host</span>
                    <input value={item.host} placeholder="127.0.0.1" onChange={(e) => update({ host: e.target.value })} className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-foreground" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-medium text-foreground">Port</span>
                    <input type="number" value={item.port} placeholder="6379" onChange={(e) => update({ port: Number(e.target.value) || 6379 })} className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-foreground" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-medium text-foreground">Key Prefix</span>
                    <input value={item.keyPrefix} placeholder="co:" onChange={(e) => update({ keyPrefix: e.target.value })} className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-foreground" />
                    <span className="text-[10px] text-faint">Memisahkan key cache antar aplikasi.</span>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-medium text-foreground">Password</span>
                    <input type="password" value={item.secret || ""} placeholder={item.hasSecret ? "Saved" : "Opsional"} onChange={(e) => update({ secret: e.target.value })} className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-foreground" />
                  </label>
                </div>
              );
            })() : null}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setResourceModal(null)} className="rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-hover">Cancel</button>
              <button
                type="button"
                onClick={async () => {
                  setResourceModal(null);
                  await saveConfig();
                }}
                className="rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-brand-foreground hover:bg-brand-200"
              >
                Simpan &amp; Save Config
              </button>
            </div>
          </div>
        </div>
      ) : null}
          {view === "overview" ? (
            <div className="mt-4">
              <div className="flex flex-col gap-4">
                <AlertsPanel onNotify={(kind, title, detail) => { if (kind === "ok") toastSuccess(title, detail); else toastError(title, detail); }} />
                <SecurityHygienePanel />
              </div>
            </div>
          ) : null}
          {view === "databases" ? (
            <div className="mt-4">
              <BackupsAndEnvPanel nodes={config?.nodes || []} onNotify={(kind, title, detail) => { if (kind === "ok") toastSuccess(title, detail); else toastError(title, detail); }} />
            </div>
          ) : null}
      {resourceInfoModal ? (
        <div className="fixed inset-0 z-[10050] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-lg border border-border bg-card p-5 shadow-xl">
            <h4 className="text-sm font-semibold text-foreground">{resourceInfoModal.title}</h4>
            <p className="mt-2 text-xs leading-relaxed text-faint">{resourceInfoModal.body}</p>
            <div className="mt-4 flex justify-end">
              <button type="button" onClick={() => setResourceInfoModal(null)} className="rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-brand-foreground hover:bg-brand-200">Mengerti</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
