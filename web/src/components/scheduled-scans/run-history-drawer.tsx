"use client";

import { CheckCircle2, XCircle, Clock, X, TerminalSquare, Loader2, Ban } from "@/components/icons";
import { useRef } from "react";
import type { JobRun } from "@/lib/scheduled-jobs";
import { cn } from "@/lib/cn";
import { useState } from "react";
import { RunBreakdownModal } from "@/components/scheduled-scans/run-breakdown-modal";
import { Modal } from "@/components/ui/modal";
import { runStatusTone } from "@/lib/scheduled-run-status.mjs";

export function RunHistoryDrawer({
  isOpen,
  onClose,
  runs,
  jobId,
}: {
  isOpen: boolean;
  onClose: () => void;
  runs: JobRun[];
  jobId?: string;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const [activeBreakdown, setActiveBreakdown] = useState<{ runId: string; summary?: string } | null>(null);
  if (!isOpen) return null;

  return (
    <Modal isOpen={isOpen} onClose={onClose} labelledBy="run-history-title" initialFocusRef={closeRef} overlayClassName="justify-end" panelClassName="!my-0 !mr-0 !h-full !max-h-none max-w-md rounded-none rounded-l-2xl border-y-0 border-r-0 p-0 flex flex-col">
        <div className="flex items-center justify-between border-b border-border p-4">
          <div className="flex items-center gap-2">
            <TerminalSquare className="size-5 text-brand-text" />
            <h2 id="run-history-title" className="text-base font-semibold text-foreground">Execution Run History</h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close run history"
            className="rounded-lg p-1.5 text-faint transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
          >
            <X className="size-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {runs.length === 0 ? (
            <div className="rounded-md border border-dashed border-border p-6 text-center text-sm text-muted">
              No scan executions recorded yet.
            </div>
          ) : (
            runs.map((run, i) => {
              const isSuccess = run.state === "success";
              const isRunning = run.state === "running";
              const isQueued = run.state === "queued";
              const isCancelled = run.state === "cancelled";
              const tone = runStatusTone(run.state);
              return (
                <div
                  key={`${run.id || "run"}-${i}`}
                  className="rounded-md border border-border bg-surface p-3.5 text-xs transition-colors hover:border-brand/30"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-medium">
                      {isSuccess ? (
                        <CheckCircle2 className="size-4 text-success" />
                      ) : isRunning ? (
                        <Loader2 className="size-4 animate-spin text-brand-text" />
                      ) : isQueued ? (
                        <Clock className="size-4 text-warning" />
                      ) : isCancelled ? (
                        <Ban className="size-4 text-muted" />
                      ) : (
                        <XCircle className="size-4 text-destructive" />
                      )}
                      <span className={cn(tone === "success" ? "text-success" : tone === "failed" ? "text-destructive" : "text-muted")}>
                        {isSuccess ? "Success" : isRunning ? "Running" : isQueued ? "Queued" : isCancelled ? "Cancelled" : "Failed"}
                      </span>
                      {run.engine && (
                        <span className="rounded bg-surface-hover px-1.5 py-0.5 text-[10px] text-faint uppercase font-mono">
                          {run.engine}
                        </span>
                      )}
                    </div>
                    <span className="flex items-center gap-1 text-[11px] text-faint">
                      <Clock className="size-3" />
                      {new Date(run.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                    </span>
                  </div>

                  <p className="mt-2 text-muted leading-relaxed">{run.message || (isRunning ? "Scan in progress..." : isQueued ? "Waiting in queue..." : isCancelled ? "Scan cancelled" : isSuccess ? "Execution completed" : "Execution failed")}</p>

                  {Array.isArray(run.scannedPortals) && run.scannedPortals.length > 0 && (
                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      <span className="text-[10px] text-faint">Scanned:</span>
                      {run.scannedPortals.map((name) => (
                        <span key={name} className="rounded border border-border bg-surface-hover px-1.5 py-0.5 text-[10px] font-mono text-foreground">
                          {name}
                        </span>
                      ))}
                    </div>
                  )}

                  {run.batchStats && (
                    <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3 rounded border border-border/70 bg-background p-2 text-[10px] font-mono">
                      <div><span className="text-faint block">Found</span><span className="font-semibold text-foreground">{run.batchStats.found ?? 0}</span></div>
                      <div><span className="text-faint block">Title Filt</span><span className="font-semibold text-foreground">{run.batchStats.filteredTitle ?? 0}</span></div>
                      <div><span className="text-faint block">Loc Filt</span><span className="font-semibold text-foreground">{run.batchStats.filteredLocation ?? 0}</span></div>
                      <div><span className="text-faint block">Dupes</span><span className="font-semibold text-foreground">{run.batchStats.dupes ?? 0}</span></div>
                      <div><span className="text-faint block">Added</span><span className="font-semibold text-success">{run.batchStats.newAdded ?? run.rolesFound ?? 0}</span></div>
                      <div><span className="text-faint block">Errors</span><span className={cn("font-semibold", (run.batchStats.errors ?? 0) > 0 ? "text-destructive" : "text-foreground")}>{run.batchStats.errors ?? 0}</span></div>
                    </div>
                  )}

                  {(() => {
                    const ext = run as JobRun & { breakdownRunId?: string; breakdownCount?: number; id?: string };
                    const targetRunId = ext.breakdownRunId || ext.id;
                    if (!targetRunId || (!ext.breakdownCount && !run.batchStats)) return null;
                    return (
                      <div className="mt-2">
                        <button
                          type="button"
                          onClick={() => setActiveBreakdown({ runId: targetRunId, summary: run.message })}
                          className="inline-flex items-center gap-1.5 rounded border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-surface-hover"
                        >
                          Lihat Breakdown{ext.breakdownCount ? ` (${ext.breakdownCount})` : ""}
                        </button>
                      </div>
                    );
                  })()}

                  {Array.isArray(run.matchedJobs) && run.matchedJobs.length > 0 && (
                    <details className="mt-2 rounded border border-border/60 bg-background/60 p-2">
                      <summary className="cursor-pointer text-[11px] font-medium text-foreground">
                        Matched Results ({run.matchedJobs.length})
                      </summary>
                      <ul className="mt-1.5 space-y-1 max-h-40 overflow-y-auto">
                        {run.matchedJobs.map((job, jIdx) => (
                          <li key={`${job.url}-${jIdx}`} className="flex flex-col border-t border-border/30 pt-1 first:border-t-0 first:pt-0">
                            <a href={job.url} target="_blank" rel="noreferrer" className="truncate font-medium text-brand-text hover:underline">
                              {job.title}
                            </a>
                            {(job.company || job.location) && (
                              <span className="truncate text-[10px] text-faint">
                                {[job.company, job.location].filter(Boolean).join(" · ")}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}

                  {(() => {
                    const wh = (run as JobRun & { webhookStats?: { eventsCreated?: number; eventsDelivered?: number; eventsFailed?: number; eventsPending?: number } }).webhookStats;
                    if (!wh) return null;
                    const failed = Number(wh.eventsFailed || 0);
                    const delivered = Number(wh.eventsDelivered || 0);
                    const created = Number(wh.eventsCreated || 0);
                    return (
                      <div className="mt-2 flex flex-wrap items-center gap-2 rounded border border-border/60 bg-surface-hover/50 px-2 py-1 text-[11px]">
                        <span className="font-medium text-muted">Webhook</span>
                        <span className={cn("font-mono", failed > 0 ? "text-destructive" : "text-success")}>
                          {delivered}/{created} delivered{failed > 0 ? `, ${failed} failed` : ""}
                        </span>
                      </div>
                    );
                  })()}

                  <div className="mt-2 flex items-center justify-between text-[11px] text-faint border-t border-border/40 pt-1.5">
                    <span>Date: {new Date(run.at).toLocaleDateString()}</span>
                    {typeof run.rolesFound === "number" && (
                      <span className="font-semibold text-foreground">{run.rolesFound} roles found</span>
                    )}
                  </div>
                </div>
              );
            })
          )}
              {activeBreakdown && (
        <RunBreakdownModal
          jobId={jobId || "all"}
          runId={activeBreakdown.runId}
          summaryText={activeBreakdown.summary}
          onClose={() => setActiveBreakdown(null)}
        />
      )}
    </div>
    </Modal>
  );
}
