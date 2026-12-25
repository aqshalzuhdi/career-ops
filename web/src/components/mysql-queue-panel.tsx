"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronRight, Loader2, RefreshCw, RotateCcw, Trash2, Server, Terminal } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

type QueuePayloadSummary = {
  name: string | null;
  engine: string | null;
  portalMode: string | null;
  portalCount: number | null;
  positiveKeywords: string[];
  webhookEnabled: boolean;
  webhookUrl: string | null;
  webhookDeliveryMode: string | null;
  tokenConfigured: boolean;
};

type QueueItem = {
  id: string;
  jobId: string;
  username: string;
  status: "pending" | "processing" | "failed" | "completed";
  attempts: number;
  maxAttempts: number;
  workerHost: string | null;
  lastError: string | null;
  availableAt?: number;
  reservedAt?: number | null;
  finishedAt?: number | null;
  createdAt: string;
  payloadSummary?: QueuePayloadSummary | null;
};

type RunLog = {
  id: string;
  queueId?: string | null;
  jobId: string;
  username: string;
  workerHost: string;
  status: string;
  rolesFound: number;
  attempt: number;
  durationMs: number | null;
  stdoutTail?: string | null;
  errorMessage: string | null;
  startedAt: string;
  finishedAt?: string | null;
};

function formatTs(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "" || value === 0) return "-";
  const date = typeof value === "number" ? new Date(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("id-ID", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function MysqlQueuePanel() {
  const [enabled, setEnabled] = useState(false);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [queueTotal, setQueueTotal] = useState(0);
  const [qPage, setQPage] = useState(1);
  const [qPageSize, setQPageSize] = useState(10);
  const [queueTotalPages, setQueueTotalPages] = useState(1);
  const [qSearch, setQSearch] = useState("");
  const [qStatus, setQStatus] = useState("ALL");

  const [runs, setRuns] = useState<RunLog[]>([]);
  const [runsTotal, setRunsTotal] = useState(0);
  const [rPage, setRPage] = useState(1);
  const [rPageSize, setRPageSize] = useState(10);
  const [runsTotalPages, setRunsTotalPages] = useState(1);
  const [rSearch, setRSearch] = useState("");
  const [rStatus, setRStatus] = useState("ALL");

  const [expandedQueue, setExpandedQueue] = useState<Record<string, boolean>>({});
  const [expandedRuns, setExpandedRuns] = useState<Record<string, boolean>>({});

  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async (overrides?: {
    qPage?: number;
    qPageSize?: number;
    qSearch?: string;
    qStatus?: string;
    rPage?: number;
    rPageSize?: number;
    rSearch?: string;
    rStatus?: string;
  }) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        qPage: String(overrides?.qPage ?? qPage),
        qPageSize: String(overrides?.qPageSize ?? qPageSize),
        qSearch: overrides?.qSearch ?? qSearch,
        qStatus: overrides?.qStatus ?? qStatus,
        rPage: String(overrides?.rPage ?? rPage),
        rPageSize: String(overrides?.rPageSize ?? rPageSize),
        rSearch: overrides?.rSearch ?? rSearch,
        rStatus: overrides?.rStatus ?? rStatus,
      });
      const res = await fetch(`/api/scheduled-jobs/queue?${qs.toString()}`, { cache: "no-store" });
      if (res.ok) {
        const d = await res.json();
        setEnabled(Boolean(d.enabled));
        setQueue(d.queue || []);
        setQueueTotal(Number(d.queueTotal ?? (d.queue || []).length));
        setQPage(Number(d.queuePage || 1));
        setQueueTotalPages(Number(d.queueTotalPages || 1));
        setRuns(d.runs || []);
        setRunsTotal(Number(d.runsTotal ?? (d.runs || []).length));
        setRPage(Number(d.runsPage || 1));
        setRunsTotalPages(Number(d.runsTotalPages || 1));
      }
    } finally {
      setLoading(false);
    }
  }, [qPage, qPageSize, qSearch, qStatus, rPage, rPageSize, rSearch, rStatus]);

  useEffect(() => {
    void load();
  }, [load]);

  async function mutateQueue(action: "retry" | "delete", queueId: string) {
    setBusyId(queueId);
    try {
      await fetch("/api/scheduled-jobs/queue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, queueId }),
      });
      await load();
    } finally {
      setBusyId(null);
    }
  }

  if (!loading && !enabled) return null;

  const badgeClass = (status: string) => {
    if (status === "processing" || status === "running") return "border-amber-500/40 bg-amber-500/10 text-amber-500";
    if (status === "failed") return "border-destructive/40 bg-destructive-soft text-destructive";
    if (status === "completed" || status === "success") return "border-emerald-500/40 bg-emerald-500/10 text-emerald-500";
    return "border-border bg-surface-hover text-muted-foreground";
  };

  return (
    <div className="mt-6 grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <Server className="size-4 text-brand-text" />
            Background Queue ({queueTotal})
          </CardTitle>
          <Button type="button" variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            {loading ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
          </Button>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="search"
              value={qSearch}
              onChange={(e) => {
                const v = e.target.value;
                setQSearch(v);
                setQPage(1);
                void load({ qPage: 1, qSearch: v });
              }}
              placeholder="Cari job ID, user, host, error..."
              className="h-8 w-full min-w-0 flex-1 sm:min-w-[140px] text-xs"
            />
            <select
              value={qStatus}
              onChange={(e) => {
                const v = e.target.value;
                setQStatus(v);
                setQPage(1);
                void load({ qPage: 1, qStatus: v });
              }}
              className="h-8 rounded-md border border-border bg-surface px-2 text-xs text-foreground"
            >
              <option value="ALL">Semua Status</option>
              <option value="pending">pending</option>
              <option value="processing">processing</option>
              <option value="failed">failed</option>
              <option value="completed">completed</option>
            </select>
            <select
              value={qPageSize}
              onChange={(e) => {
                const v = Number(e.target.value);
                setQPageSize(v);
                setQPage(1);
                void load({ qPage: 1, qPageSize: v });
              }}
              className="h-8 rounded-md border border-border bg-surface px-2 text-xs text-foreground"
            >
              <option value={10}>10 / hal</option>
              <option value={20}>20 / hal</option>
              <option value={50}>50 / hal</option>
              <option value={100}>100 / hal</option>
            </select>
          </div>

          {queue.length === 0 ? (
            <p className="py-4 text-center text-xs text-muted-foreground">Belum ada data di antrean background.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {queue.map((q) => {
                const isOpen = Boolean(expandedQueue[q.id]);
                const summary = q.payloadSummary;
                return (
                  <div key={q.id} className="flex flex-col gap-1.5 rounded-md border border-border p-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setExpandedQueue((prev) => ({ ...prev, [q.id]: !prev[q.id] }))}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        aria-expanded={isOpen}
                      >
                        {isOpen ? (
                          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
                        ) : (
                          <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                        )}
                        <Badge variant="outline" className={badgeClass(q.status)}>
                          {q.status}
                        </Badge>
                        <span className="truncate font-mono text-[11px]">{q.jobId.slice(0, 12)}</span>
                        <span className="text-muted-foreground">@{q.username}</span>
                      </button>
                      <div className="flex items-center gap-1">
                        <span className="text-[11px] text-muted-foreground">
                          {q.attempts}/{q.maxAttempts}
                        </span>
                        {q.status === "failed" && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={busyId === q.id}
                            onClick={() => mutateQueue("retry", q.id)}
                            title="Retry"
                            className="h-6 px-1.5"
                          >
                            {busyId === q.id ? <Loader2 className="size-3 animate-spin" /> : <RotateCcw className="size-3" />}
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={busyId === q.id}
                          onClick={() => mutateQueue("delete", q.id)}
                          title="Hapus"
                          className="h-6 px-1.5 text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="size-3" />
                        </Button>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                      {summary?.name && <span className="font-medium text-foreground">{summary.name}</span>}
                      {q.workerHost && <span>Worker: {q.workerHost}</span>}
                      <span>Dibuat: {formatTs(q.createdAt)}</span>
                    </div>
                    {q.lastError && (
                      <div className="rounded bg-destructive-soft px-2 py-1 font-mono text-[11px] text-destructive break-words">
                        {q.lastError}
                      </div>
                    )}
                    {isOpen && (
                      <div className="mt-1 flex flex-col gap-1.5 rounded border border-border bg-surface-hover/50 p-2 text-[11px]">
                        <div className="grid gap-1 sm:grid-cols-2">
                          <div>
                            <span className="text-muted-foreground">Queue ID: </span>
                            <span className="font-mono break-all">{q.id}</span>
                          </div>
                          <div>
                            <span className="text-muted-foreground">Full Job ID: </span>
                            <span className="font-mono break-all">{q.jobId}</span>
                          </div>
                          <div>
                            <span className="text-muted-foreground">Created: </span>
                            <span>{formatTs(q.createdAt)}</span>
                          </div>
                          <div>
                            <span className="text-muted-foreground">Available: </span>
                            <span>{formatTs(q.availableAt)}</span>
                          </div>
                          <div>
                            <span className="text-muted-foreground">Reserved: </span>
                            <span>{formatTs(q.reservedAt)}</span>
                          </div>
                          <div>
                            <span className="text-muted-foreground">Finished: </span>
                            <span>{formatTs(q.finishedAt)}</span>
                          </div>
                        </div>
                        {summary && (
                          <div className="mt-1 border-t border-border pt-1.5 flex flex-col gap-1">
                            <div className="font-medium text-foreground">Ringkasan Payload (ter-redact)</div>
                            <div className="grid gap-1 sm:grid-cols-2">
                              <div>
                                <span className="text-muted-foreground">Engine: </span>
                                <span>{summary.engine || "-"}</span>
                              </div>
                              <div>
                                <span className="text-muted-foreground">Portal: </span>
                                <span>
                                  {summary.portalMode || "-"}
                                  {summary.portalCount !== null ? ` (${summary.portalCount})` : ""}
                                </span>
                              </div>
                              <div>
                                <span className="text-muted-foreground">Webhook: </span>
                                <span>
                                  {summary.webhookEnabled ? `aktif (${summary.webhookDeliveryMode || "per_run"})` : "nonaktif"}
                                </span>
                              </div>
                              <div>
                                <span className="text-muted-foreground">Token: </span>
                                <span>{summary.tokenConfigured ? "terkonfigurasi [REDACTED]" : "kosong"}</span>
                              </div>
                            </div>
                            {summary.webhookUrl && (
                              <div>
                                <span className="text-muted-foreground">Callback URL: </span>
                                <span className="font-mono break-all">{summary.webhookUrl}</span>
                              </div>
                            )}
                            {summary.positiveKeywords.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                <span className="text-muted-foreground">Keywords:</span>
                                {summary.positiveKeywords.map((kw) => (
                                  <Badge key={kw} variant="outline" className="px-1.5 py-0 text-[10px]">
                                    {kw}
                                  </Badge>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-muted-foreground">
            <span>
              Hal {qPage} / {queueTotalPages} ({queueTotal} data)
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={loading || qPage <= 1}
                onClick={() => {
                  const next = qPage - 1;
                  setQPage(next);
                  void load({ qPage: next });
                }}
                className="h-7 px-2 text-xs"
              >
                Sebelumnya
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={loading || qPage >= queueTotalPages}
                onClick={() => {
                  const next = qPage + 1;
                  setQPage(next);
                  void load({ qPage: next });
                }}
                className="h-7 px-2 text-xs"
              >
                Berikutnya
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <Terminal className="size-4 text-brand-text" />
            Worker Execution Logs ({runsTotal})
          </CardTitle>
          <Button type="button" variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            {loading ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
          </Button>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="search"
              value={rSearch}
              onChange={(e) => {
                const v = e.target.value;
                setRSearch(v);
                setRPage(1);
                void load({ rPage: 1, rSearch: v });
              }}
              placeholder="Cari job ID, user, host, error..."
              className="h-8 w-full min-w-0 flex-1 sm:min-w-[140px] text-xs"
            />
            <select
              value={rStatus}
              onChange={(e) => {
                const v = e.target.value;
                setRStatus(v);
                setRPage(1);
                void load({ rPage: 1, rStatus: v });
              }}
              className="h-8 rounded-md border border-border bg-surface px-2 text-xs text-foreground"
            >
              <option value="ALL">Semua Status</option>
              <option value="running">running</option>
              <option value="success">success</option>
              <option value="failed">failed</option>
            </select>
            <select
              value={rPageSize}
              onChange={(e) => {
                const v = Number(e.target.value);
                setRPageSize(v);
                setRPage(1);
                void load({ rPage: 1, rPageSize: v });
              }}
              className="h-8 rounded-md border border-border bg-surface px-2 text-xs text-foreground"
            >
              <option value={10}>10 / hal</option>
              <option value={20}>20 / hal</option>
              <option value={50}>50 / hal</option>
              <option value={100}>100 / hal</option>
            </select>
          </div>

          {runs.length === 0 ? (
            <p className="py-4 text-center text-xs text-muted-foreground">Belum ada log eksekusi worker.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {runs.map((r) => {
                const isOpen = Boolean(expandedRuns[r.id]);
                return (
                  <div key={r.id} className="flex flex-col gap-1 rounded-md border border-border p-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setExpandedRuns((prev) => ({ ...prev, [r.id]: !prev[r.id] }))}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        aria-expanded={isOpen}
                      >
                        {isOpen ? (
                          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
                        ) : (
                          <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                        )}
                        <Badge variant="outline" className={badgeClass(r.status)}>
                          {r.status}
                        </Badge>
                        <span className="font-mono text-[11px]">{r.jobId.slice(0, 12)}</span>
                        <span className="text-muted-foreground">@{r.username}</span>
                      </button>
                      <span className="shrink-0 text-[11px] text-muted-foreground">
                        {r.durationMs !== null ? `${Math.round(r.durationMs / 1000)}s` : "..."} · {r.rolesFound} roles
                      </span>
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      Host: {r.workerHost || "-"} · Attempt #{r.attempt} · {formatTs(r.startedAt)}
                    </div>
                    {r.errorMessage && (
                      <div className="rounded bg-destructive-soft px-2 py-1 font-mono text-[11px] text-destructive break-words">
                        {r.errorMessage}
                      </div>
                    )}
                    {isOpen && (
                      <div className="mt-1 flex flex-col gap-1.5 rounded border border-border bg-surface-hover/50 p-2 text-[11px]">
                        <div className="grid gap-1 sm:grid-cols-2">
                          <div>
                            <span className="text-muted-foreground">Run ID: </span>
                            <span className="font-mono break-all">{r.id}</span>
                          </div>
                          <div>
                            <span className="text-muted-foreground">Full Job ID: </span>
                            <span className="font-mono break-all">{r.jobId}</span>
                          </div>
                          <div>
                            <span className="text-muted-foreground">Queue ID: </span>
                            <span className="font-mono break-all">{r.queueId || "-"}</span>
                          </div>
                          <div>
                            <span className="text-muted-foreground">Attempt: </span>
                            <span>{r.attempt}</span>
                          </div>
                          <div>
                            <span className="text-muted-foreground">Started: </span>
                            <span>{formatTs(r.startedAt)}</span>
                          </div>
                          <div>
                            <span className="text-muted-foreground">Finished: </span>
                            <span>{formatTs(r.finishedAt)}</span>
                          </div>
                        </div>
                        <div className="mt-1 border-t border-border pt-1.5">
                          <div className="mb-1 font-medium text-foreground">Stdout Tail</div>
                          {r.stdoutTail ? (
                            <pre className="max-h-60 overflow-auto rounded border border-border bg-surface p-2 font-mono text-[10px] leading-relaxed text-foreground whitespace-pre-wrap break-words">
                              {r.stdoutTail}
                            </pre>
                          ) : (
                            <div className="text-muted-foreground">Tidak ada output stdout yang tersimpan.</div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-muted-foreground">
            <span>
              Hal {rPage} / {runsTotalPages} ({runsTotal} data)
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={loading || rPage <= 1}
                onClick={() => {
                  const next = rPage - 1;
                  setRPage(next);
                  void load({ rPage: next });
                }}
                className="h-7 px-2 text-xs"
              >
                Sebelumnya
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={loading || rPage >= runsTotalPages}
                onClick={() => {
                  const next = rPage + 1;
                  setRPage(next);
                  void load({ rPage: next });
                }}
                className="h-7 px-2 text-xs"
              >
                Berikutnya
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
