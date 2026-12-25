"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Loader2, Search, X } from "@/components/icons";
import { cn } from "@/lib/cn";

type BreakdownRow = {
  id?: number;
  company: string;
  title: string;
  location: string;
  portal: string;
  url: string;
  status: string;
  reason: string;
};

type BreakdownResponse = {
  ok: boolean;
  total: number;
  page: number;
  pageSize: number;
  items: BreakdownRow[];
  portals: string[];
  counts: {
    all: number;
    added: number;
    skipped_title: number;
    skipped_location: number;
    skipped_age: number;
    skipped_dup?: number;
  };
  source: "mysql" | "local" | "u3" | "none";
};

const STATUS_TABS = [
  { key: "all", label: "Semua" },
  { key: "added", label: "Added" },
  { key: "skipped_title", label: "Skipped: Title" },
  { key: "skipped_location", label: "Skipped: Location" },
  { key: "skipped_age", label: "Skipped: Age" },
  { key: "skipped_dup", label: "Skipped: Dupe" },
] as const;

export function RunBreakdownModal({
  jobId,
  runId,
  summaryText,
  onClose,
}: {
  jobId: string;
  runId: string;
  summaryText?: string;
  onClose: () => void;
}) {
  const [data, setData] = useState<BreakdownResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<string>("all");
  const [portal, setPortal] = useState<string>("");

  const pageSize = 25;

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
      status,
    });
    if (q.trim()) params.set("q", q.trim());
    if (portal) params.set("portal", portal);

    fetch(`/api/scheduled-jobs/${encodeURIComponent(jobId)}/runs/${encodeURIComponent(runId)}/breakdown?${params.toString()}`, {
      cache: "no-store",
    })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
        return json as BreakdownResponse;
      })
      .then((json) => {
        if (active) setData(json);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Gagal memuat breakdown.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [jobId, runId, page, q, status, portal]);

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  function statusBadgeClass(s: string) {
    if (s === "added") return "border-success-border bg-success-soft text-success";
    if (s === "skipped_title") return "border-warning-border bg-warning-soft text-warning";
    if (s === "skipped_location" || s === "skipped_age") return "border-border bg-surface-hover text-muted";
    return "border-border bg-surface text-muted";
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="flex max-h-[88vh] w-full max-w-5xl flex-col rounded-md border border-border bg-surface text-foreground shadow-lg">
        <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-foreground">Breakdown Hasil Scan</h3>
            <p className="mt-0.5 truncate text-xs text-muted">
              {summaryText || `Run ID: ${runId}`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {data?.source && data.source !== "none" && (
              <span className="rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] uppercase text-faint">
                {data.source}
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup modal breakdown"
              className="rounded border border-border p-1 text-muted hover:bg-surface-hover hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5 text-xs">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
            <input
              type="text"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Cari company, title, lokasi, atau alasan…"
              className="w-full rounded-md border border-border bg-background py-1.5 pl-8 pr-2.5 text-xs text-foreground focus:border-brand focus:outline-none"
            />
          </div>
          <select
            value={portal}
            onChange={(e) => {
              setPortal(e.target.value);
              setPage(1);
            }}
            className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
          >
            <option value="">Semua Portal</option>
            {(data?.portals || []).map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap gap-1.5 border-b border-border px-4 py-2 text-[11px]">
          {STATUS_TABS.map((tab) => {
            const count = data?.counts?.[tab.key] ?? 0;
            const active = status === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setStatus(tab.key);
                  setPage(1);
                }}
                className={cn(
                  "rounded-full border px-2.5 py-1 font-medium transition-colors",
                  active
                    ? "border-brand bg-brand/10 text-brand-text"
                    : "border-border bg-background text-muted hover:text-foreground",
                )}
              >
                {tab.label} ({count})
              </button>
            );
          })}
        </div>

        <div className="flex-1 overflow-auto">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-muted">
              <Loader2 className="size-4 animate-spin" /> Memuat breakdown…
            </div>
          ) : error ? (
            <div className="py-12 text-center text-xs text-destructive">{error}</div>
          ) : !data || data.items.length === 0 ? (
            <div className="py-12 text-center text-xs text-muted">
              Tidak ada data breakdown yang cocok untuk filter ini.
            </div>
          ) : (
            <table className="w-full min-w-[760px] border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-background text-[10px] uppercase tracking-wide text-faint">
                <tr className="border-b border-border">
                  <th className="px-3 py-2 font-medium">Company</th>
                  <th className="px-3 py-2 font-medium">Title / Job</th>
                  <th className="px-3 py-2 font-medium">Location</th>
                  <th className="px-3 py-2 font-medium">Portal</th>
                  <th className="px-3 py-2 font-medium">Status &amp; Alasan</th>
                  <th className="px-3 py-2 text-right font-medium">Link</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((row, idx) => (
                  <tr key={`${row.url}-${idx}`} className="border-b border-border/60 hover:bg-surface-hover/50">
                    <td className="px-3 py-2 font-medium text-foreground">{row.company || "-"}</td>
                    <td className="px-3 py-2 text-foreground">{row.title || "-"}</td>
                    <td className="px-3 py-2 text-muted">{row.location || "-"}</td>
                    <td className="px-3 py-2 font-mono text-[11px] text-muted">{row.portal || "-"}</td>
                    <td className="px-3 py-2">
                      <span className={cn("inline-flex rounded border px-1.5 py-0.5 text-[10px] font-medium", statusBadgeClass(row.status))}>
                        {row.reason || row.status}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {row.url ? (
                        <a
                          href={row.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-brand-text hover:underline"
                        >
                          Buka <ExternalLink className="size-3" />
                        </a>
                      ) : (
                        <span className="text-faint">-</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border px-4 py-2.5 text-xs text-muted">
          <span>
            Menampilkan {data?.items.length ?? 0} dari {data?.total ?? 0} item
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded border border-border px-2.5 py-1 text-foreground hover:bg-surface-hover disabled:opacity-40"
            >
              Prev
            </button>
            <span className="font-mono text-[11px]">
              {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded border border-border px-2.5 py-1 text-foreground hover:bg-surface-hover disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
