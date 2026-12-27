"use client";

import { useCallback, useEffect, useState } from "react";
import { BarChart3, ChevronDown, ChevronRight, ExternalLink, Loader2, Plus, RefreshCw } from "@/components/icons";

type InsightSample = {
  groupKey: string;
  company: string;
  title: string;
  location: string;
  portal: string;
  url: string;
  status: string;
  reason: string;
  seenCount: number;
};

type LocationBucket = {
  location: string;
  isEmpty: boolean;
  count: number;
  rawEvents: number;
  samples: InsightSample[];
};

type TokenBucket = {
  token: string;
  count: number;
  samples: InsightSample[];
};

type PortalStat = {
  portal: string;
  company: string;
  totalUnique: number;
  totalRaw: number;
  added: number;
  passRatePct: number;
  skippedLocation: number;
  skippedTitle: number;
  skippedDup: number;
  emptyLocationCount: number;
};

type DailyBucket = {
  date: string;
  total: number;
  added: number;
  skippedLocation: number;
  skippedTitle: number;
};

type InsightsPayload = {
  enabled: boolean;
  days: number;
  summary: {
    totalUniqueJobs: number;
    totalRawEvents: number;
    added: number;
    addedRatePct: number;
    skippedLocation: number;
    skippedTitle: number;
    skippedDup: number;
    skippedAge: number;
    skippedExperience: number;
    skippedExpired: number;
    skippedOther: number;
  };
  sourceBreakdown: { scheduled: number; exploreManual: number };
  topSkippedLocations: LocationBucket[];
  topSkippedTitleTokens: TokenBucket[];
  portalStats: PortalStat[];
  dailyTrend: DailyBucket[];
  reasonBreakdown: Array<{ status: string; reason: string; count: number }>;
  availablePortals: string[];
};

export function FilterInsightsPanel() {
  const [days, setDays] = useState<number>(30);
  const [portal, setPortal] = useState<string>("");
  const [source, setSource] = useState<string>("all");
  const [data, setData] = useState<InsightsPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [expandedLoc, setExpandedLoc] = useState<string | null>(null);
  const [expandedToken, setExpandedToken] = useState<string | null>(null);
  const [savingKeyword, setSavingKeyword] = useState<string | null>(null);

  const loadInsights = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ days: String(days), source });
      if (portal) qs.set("portal", portal);
      const r = await fetch(`/api/explore/insights?${qs.toString()}`, { cache: "no-store" });
      const json = await r.json();
      if (!r.ok) {
        setError(String(json.error || "Gagal memuat filter insights"));
        return;
      }
      setData(json as InsightsPayload);
    } catch {
      setError("Gagal menghubungi server untuk memuat insights");
    } finally {
      setLoading(false);
    }
  }, [days, portal, source]);

  useEffect(() => {
    void loadInsights();
  }, [loadInsights]);

  async function addFilterValue(kind: "location" | "title", rawValue: string) {
    const clean = rawValue.trim();
    if (!clean) return;
    const key = `${kind}:${clean}`;
    setSavingKeyword(key);
    setNotice(null);
    setError(null);
    try {
      const gr = await fetch("/api/portals", { cache: "no-store" });
      const cur = await gr.json().catch(() => ({}));
      if (!gr.ok) {
        setError(String(cur.error || "Gagal membaca filter portal"));
        return;
      }
      const existingList: string[] =
        kind === "location"
          ? Array.isArray(cur?.locationFilter?.allow)
            ? cur.locationFilter.allow.map(String)
            : []
          : Array.isArray(cur?.titleFilter?.positive)
            ? cur.titleFilter.positive.map(String)
            : [];
      const exists = existingList.some((item) => item.trim().toLowerCase() === clean.toLowerCase());
      if (exists) {
        setNotice(`"${clean}" sudah ada di filter.`);
        return;
      }
      const payload =
        kind === "location"
          ? { action: "save_filters", allow: [...existingList, clean] }
          : { action: "save_filters", positive: [...existingList, clean] };
      const sr = await fetch("/api/portals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const sJson = await sr.json().catch(() => ({}));
      if (!sr.ok) {
        setError(String(sJson.error || "Gagal menyimpan filter baru"));
        return;
      }
      setNotice(
        kind === "location"
          ? `Ditambahkan ke Location Allow: "${clean}"`
          : `Ditambahkan ke Title Positive: "${clean}"`,
      );
    } catch {
      setError("Gagal menyimpan filter baru");
    } finally {
      setSavingKeyword(null);
    }
  }

  const maxTrend = Math.max(1, ...(data?.dailyTrend.map((d) => d.total) ?? [1]));

  return (
    <section className="mt-6 rounded-md border border-border bg-surface p-4 sm:p-5">
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <BarChart3 className="size-4 text-brand-text" />
            <h2 className="text-sm font-semibold text-foreground">Scan &amp; Explore Filter Insights</h2>
          </div>
          <p className="mt-0.5 text-xs text-muted">
            Dikelompokkan per lowongan unik dari breakdown Scheduled Scans &amp; Explore agar evaluasi filter lokasi/role tidak terbias duplikat.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            aria-label="Rentang waktu insight"
            className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
          >
            <option value={7}>7 hari</option>
            <option value={14}>14 hari</option>
            <option value={30}>30 hari</option>
            <option value={90}>90 hari</option>
          </select>
          <select
            value={source}
            onChange={(e) => setSource(e.target.value)}
            aria-label="Sumber data insight"
            className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
          >
            <option value="all">Semua sumber</option>
            <option value="scheduled">Scheduled Scans</option>
            <option value="explore_manual">Explore Manual</option>
          </select>
          <select
            value={portal}
            onChange={(e) => setPortal(e.target.value)}
            aria-label="Filter portal insight"
            className="max-w-[180px] rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
          >
            <option value="">Semua portal</option>
            {(data?.availablePortals ?? []).map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void loadInsights()}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground hover:bg-surface-hover disabled:opacity-50"
          >
            {loading ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <p className="mt-3 rounded border border-destructive-border bg-destructive-soft px-3 py-2 text-xs text-destructive">
          {error}
        </p>
      )}
      {notice && (
        <p className="mt-3 rounded border border-success-border bg-success-soft px-3 py-2 text-xs text-success">
          {notice}
        </p>
      )}

      {data && !data.enabled && (
        <p className="mt-4 text-xs text-muted">
          Insight membutuhkan MySQL aktif untuk membaca riwayat `co_scheduled_scan_breakdowns`.
        </p>
      )}

      {data && data.enabled && (
        <div className="mt-4 space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-md border border-border bg-background p-3">
              <p className="text-[11px] text-muted">Lowongan Unik</p>
              <p className="mt-1 text-lg font-semibold text-foreground">{data.summary.totalUniqueJobs}</p>
              <p className="mt-0.5 text-[10px] text-faint">Dari {data.summary.totalRawEvents} event scan</p>
            </div>
            <div className="rounded-md border border-border bg-background p-3">
              <p className="text-[11px] text-muted">Lolos Filter (Added)</p>
              <p className="mt-1 text-lg font-semibold text-success">{data.summary.added}</p>
              <p className="mt-0.5 text-[10px] text-faint">Rasio lolos {data.summary.addedRatePct}%</p>
            </div>
            <div className="rounded-md border border-border bg-background p-3">
              <p className="text-[11px] text-muted">Ter-skip Lokasi</p>
              <p className="mt-1 text-lg font-semibold text-warning">{data.summary.skippedLocation}</p>
              <p className="mt-0.5 text-[10px] text-faint">Duplikat: {data.summary.skippedDup}</p>
            </div>
            <div className="rounded-md border border-border bg-background p-3">
              <p className="text-[11px] text-muted">Ter-skip Title / Role</p>
              <p className="mt-1 text-lg font-semibold text-foreground">{data.summary.skippedTitle}</p>
              <p className="mt-0.5 text-[10px] text-faint">
                Scheduled: {data.sourceBreakdown.scheduled} · Manual: {data.sourceBreakdown.exploreManual}
              </p>
            </div>
          </div>

          {data.dailyTrend.length > 0 && (
            <div className="rounded-md border border-border bg-background p-3">
              <p className="mb-2 text-xs font-medium text-foreground">Tren Harian Lowongan Unik</p>
              <div className="flex items-end gap-1.5 overflow-x-auto pb-1">
                {data.dailyTrend.map((d) => {
                  const pct = Math.max(8, Math.round((d.total / maxTrend) * 100));
                  return (
                    <div
                      key={d.date}
                      title={`${d.date}: ${d.total} unik (${d.added} lolos, ${d.skippedLocation} skip lokasi, ${d.skippedTitle} skip title)`}
                      className="flex min-w-[26px] flex-1 flex-col items-center gap-1"
                    >
                      <div className="flex h-16 w-full items-end rounded-sm bg-surface-hover/60 p-0.5">
                        <div className="w-full rounded-sm bg-brand/80" style={{ height: `${pct}%` }} />
                      </div>
                      <span className="text-[9px] text-faint">{d.date.slice(5)}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-md border border-border bg-background p-3">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-xs font-semibold text-foreground">Top Lokasi Ter-skip</h3>
                <span className="text-[10px] text-faint">{data.topSkippedLocations.length} lokasi</span>
              </div>
              {data.topSkippedLocations.length === 0 ? (
                <p className="py-4 text-center text-xs text-faint">Belum ada lowongan ter-skip lokasi.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {data.topSkippedLocations.slice(0, 10).map((loc) => {
                    const isOpen = expandedLoc === loc.location;
                    return (
                      <li key={loc.location} className="py-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setExpandedLoc(isOpen ? null : loc.location)}
                            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                          >
                            {isOpen ? <ChevronDown className="size-3.5 shrink-0 text-muted" /> : <ChevronRight className="size-3.5 shrink-0 text-muted" />}
                            <span className={loc.isEmpty ? "truncate font-medium text-warning" : "truncate text-foreground"}>
                              {loc.location}
                            </span>
                            <span className="shrink-0 rounded bg-surface-hover px-1.5 py-0.5 font-mono text-[10px] text-muted">
                              {loc.count}
                            </span>
                          </button>
                          {!loc.isEmpty && (
                            <button
                              type="button"
                              disabled={savingKeyword === `location:${loc.location}`}
                              onClick={() => void addFilterValue("location", loc.location)}
                              className="inline-flex shrink-0 items-center gap-1 rounded border border-border px-2 py-0.5 text-[10px] text-foreground hover:bg-surface-hover disabled:opacity-50"
                            >
                              <Plus className="size-3" />
                              Allow
                            </button>
                          )}
                        </div>
                        {isOpen && loc.samples.length > 0 && (
                          <div className="mt-2 space-y-1.5 pl-5">
                            {loc.samples.map((s) => (
                              <div key={s.groupKey} className="flex items-center justify-between gap-2 rounded border border-border/70 bg-surface px-2 py-1.5">
                                <div className="min-w-0 flex-1">
                                  <p className="truncate font-medium text-foreground">{s.title || "(tanpa judul)"}</p>
                                  <p className="truncate text-[10px] text-faint">
                                    {s.company} · {s.seenCount}x ter-scan
                                  </p>
                                </div>
                                {s.url && (
                                  <a
                                    href={s.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={`Buka ${s.title}`}
                                    className="shrink-0 text-muted hover:text-foreground"
                                  >
                                    <ExternalLink className="size-3.5" />
                                  </a>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="rounded-md border border-border bg-background p-3">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-xs font-semibold text-foreground">Top Keyword Title Ter-skip</h3>
                <span className="text-[10px] text-faint">{data.topSkippedTitleTokens.length} token</span>
              </div>
              {data.topSkippedTitleTokens.length === 0 ? (
                <p className="py-4 text-center text-xs text-faint">Belum ada lowongan ter-skip title.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {data.topSkippedTitleTokens.slice(0, 12).map((tk) => {
                    const isOpen = expandedToken === tk.token;
                    return (
                      <li key={tk.token} className="py-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setExpandedToken(isOpen ? null : tk.token)}
                            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                          >
                            {isOpen ? <ChevronDown className="size-3.5 shrink-0 text-muted" /> : <ChevronRight className="size-3.5 shrink-0 text-muted" />}
                            <span className="truncate font-mono text-foreground">{tk.token}</span>
                            <span className="shrink-0 rounded bg-surface-hover px-1.5 py-0.5 font-mono text-[10px] text-muted">
                              {tk.count}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={savingKeyword === `title:${tk.token}`}
                            onClick={() => void addFilterValue("title", tk.token)}
                            className="inline-flex shrink-0 items-center gap-1 rounded border border-border px-2 py-0.5 text-[10px] text-foreground hover:bg-surface-hover disabled:opacity-50"
                          >
                            <Plus className="size-3" />
                            Keyword
                          </button>
                        </div>
                        {isOpen && tk.samples.length > 0 && (
                          <div className="mt-2 space-y-1.5 pl-5">
                            {tk.samples.map((s) => (
                              <div key={s.groupKey} className="flex items-center justify-between gap-2 rounded border border-border/70 bg-surface px-2 py-1.5">
                                <div className="min-w-0 flex-1">
                                  <p className="truncate font-medium text-foreground">{s.title || "(tanpa judul)"}</p>
                                  <p className="truncate text-[10px] text-faint">
                                    {s.company} · {s.location || "Lokasi kosong"} · {s.seenCount}x
                                  </p>
                                </div>
                                {s.url && (
                                  <a
                                    href={s.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={`Buka ${s.title}`}
                                    className="shrink-0 text-muted hover:text-foreground"
                                  >
                                    <ExternalLink className="size-3.5" />
                                  </a>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          <div className="rounded-md border border-border bg-background p-3">
            <h3 className="mb-2 text-xs font-semibold text-foreground">Performa per Portal / Company</h3>
            {data.portalStats.length === 0 ? (
              <p className="py-3 text-xs text-faint">Belum ada data portal pada rentang waktu ini.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-[11px] text-muted">
                      <th className="py-1.5 pr-3 font-medium">Portal / Company</th>
                      <th className="px-2 py-1.5 text-right font-medium">Unik</th>
                      <th className="px-2 py-1.5 text-right font-medium">Lolos</th>
                      <th className="px-2 py-1.5 text-right font-medium">Skip Lokasi</th>
                      <th className="px-2 py-1.5 text-right font-medium">Kosong</th>
                      <th className="px-2 py-1.5 text-right font-medium">Skip Title</th>
                      <th className="pl-2 py-1.5 text-right font-medium">Dup</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {data.portalStats.map((ps) => (
                      <tr key={ps.portal}>
                        <td className="py-2 pr-3">
                          <p className="max-w-[220px] truncate font-medium text-foreground">{ps.portal}</p>
                        </td>
                        <td className="px-2 py-2 text-right font-mono text-foreground">{ps.totalUnique}</td>
                        <td className="px-2 py-2 text-right font-mono text-success">
                          {ps.added} ({ps.passRatePct}%)
                        </td>
                        <td className="px-2 py-2 text-right font-mono text-warning">{ps.skippedLocation}</td>
                        <td className="px-2 py-2 text-right font-mono text-faint">{ps.emptyLocationCount}</td>
                        <td className="px-2 py-2 text-right font-mono text-muted">{ps.skippedTitle}</td>
                        <td className="pl-2 py-2 text-right font-mono text-faint">{ps.skippedDup}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {data.reasonBreakdown.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {data.reasonBreakdown.slice(0, 10).map((r) => (
                <span
                  key={`${r.status}:${r.reason}`}
                  className="rounded border border-border bg-background px-2 py-0.5 text-[10px] text-muted"
                >
                  {r.status}: {r.reason} ({r.count})
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
