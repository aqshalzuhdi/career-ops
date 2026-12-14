"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw, RotateCcw, Trash2, Server, Terminal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type QueueItem = {
  id: string;
  jobId: string;
  username: string;
  status: "pending" | "processing" | "failed" | "completed";
  attempts: number;
  maxAttempts: number;
  workerHost: string | null;
  lastError: string | null;
  createdAt: string;
};

type RunLog = {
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
};

export function MysqlQueuePanel() {
  const [enabled, setEnabled] = useState(false);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [runs, setRuns] = useState<RunLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/scheduled-jobs/queue", { cache: "no-store" });
      if (res.ok) {
        const d = await res.json();
        setEnabled(Boolean(d.enabled));
        setQueue(d.queue || []);
        setRuns(d.runs || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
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
            MySQL Queue ({queue.length})
          </CardTitle>
          <Button type="button" variant="outline" size="sm" onClick={load} disabled={loading}>
            {loading ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
          </Button>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {queue.length === 0 ? (
            <p className="py-4 text-center text-xs text-muted-foreground">Belum ada antrean di MySQL queue.</p>
          ) : (
            queue.map((q) => (
              <div key={q.id} className="flex flex-col gap-1.5 rounded-md border border-border p-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 truncate">
                    <Badge variant="outline" className={badgeClass(q.status)}>
                      {q.status}
                    </Badge>
                    <span className="truncate font-mono text-[11px]">{q.jobId.slice(0, 8)}</span>
                    <span className="text-muted-foreground">@{q.username}</span>
                  </div>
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
                {q.workerHost && (
                  <div className="text-[11px] text-muted-foreground">Worker: {q.workerHost}</div>
                )}
                {q.lastError && (
                  <div className="rounded bg-destructive-soft px-2 py-1 font-mono text-[11px] text-destructive">
                    {q.lastError}
                  </div>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <Terminal className="size-4 text-brand-text" />
            Worker Execution Logs ({runs.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {runs.length === 0 ? (
            <p className="py-4 text-center text-xs text-muted-foreground">Belum ada log eksekusi worker.</p>
          ) : (
            runs.map((r) => (
              <div key={r.id} className="flex flex-col gap-1 rounded-md border border-border p-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 truncate">
                    <Badge variant="outline" className={badgeClass(r.status)}>
                      {r.status}
                    </Badge>
                    <span className="font-mono text-[11px]">{r.jobId.slice(0, 8)}</span>
                    <span className="text-muted-foreground">@{r.username}</span>
                  </div>
                  <span className="text-[11px] text-muted-foreground">
                    {r.durationMs !== null ? `${Math.round(r.durationMs / 1000)}s` : "..."} · {r.rolesFound} roles
                  </span>
                </div>
                <div className="text-[11px] text-muted-foreground">
                  Host: {r.workerHost || "-"} · {r.startedAt}
                </div>
                {r.errorMessage && (
                  <div className="rounded bg-destructive-soft px-2 py-1 font-mono text-[11px] text-destructive">
                    {r.errorMessage}
                  </div>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
