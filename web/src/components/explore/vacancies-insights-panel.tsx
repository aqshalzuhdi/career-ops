"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
  Search,
} from "@/components/icons";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { Modal } from "@/components/ui/modal";
import { SearchableSelect } from "@/components/ui/searchable-select";

type DetailMetric = "unique" | "added" | "skipped_location" | "empty_location" | "skipped_title" | "skipped_dup";

type DetailJobRow = {
  groupKey: string;
  id: number;
  runId: string;
  jobId: string;
  sourceType: "scheduled" | "explore_manual";
  company: string;
  title: string;
  location: string;
  portal: string;
  url: string;
  status: string;
  reason: string;
  createdAt: string;
  dateKey: string;
  seenCount: number;
};

const DETAIL_METRIC_LABEL: Record<DetailMetric, string> = {
  unique: "Lowongan Unik",
  added: "Lolos Filter",
  skipped_location: "Skip Lokasi",
  empty_location: "Lokasi Kosong",
  skipped_title: "Skip Title",
  skipped_dup: "Duplikat",
};

function safeExternalHref(raw: string | undefined): string {
  const s = String(raw || "").trim();
  return /^https?:\/\//i.test(s) ? s : "";
}

const DAILY_CHART_CONFIG = {
  added: { label: "Lolos", color: "var(--chart-1)" },
  skippedLocation: { label: "Skip Lokasi", color: "var(--chart-2)" },
  skippedDup: { label: "Duplikat", color: "var(--chart-3)" },
  skippedTitle: { label: "Skip Title", color: "var(--chart-4)" },
} satisfies ChartConfig;

const DAILY_SERIES = [
  { key: "added" as const, label: "Lolos", colorVar: "var(--chart-1)" },
  { key: "skippedLocation" as const, label: "Skip Lokasi", colorVar: "var(--chart-2)" },
  { key: "skippedDup" as const, label: "Duplikat", colorVar: "var(--chart-3)" },
  { key: "skippedTitle" as const, label: "Skip Title", colorVar: "var(--chart-4)" },
];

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
  portalUrl?: string;
  company: string;
  companyUrl?: string;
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
  skippedDup: number;
};

type Paginated<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

type StatusCatalogRow = {
  status: string;
  label: string;
  count: number;
  pct: number;
};

type InsightsPayload = {
  enabled: boolean;
  days: number;
  permissions: { canRead: boolean; canUpdate: boolean };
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
  oee: {
    availabilityPct: number;
    performancePct: number;
    qualityPct: number;
    oeePct: number;
    freshCount: number;
    relevantCount: number;
    qualifiedCount: number;
  };
  statusCatalog: StatusCatalogRow[];
  sourceBreakdown: { scheduled: number; exploreManual: number };
  topSkippedLocations: Paginated<LocationBucket>;
  topSkippedTitleTokens: Paginated<TokenBucket>;
  portalStats: Paginated<PortalStat>;
  dailyTrend: DailyBucket[];
  reasonBreakdown: Array<{ status: string; reason: string; count: number }>;
  availablePortals: string[];
  pqInsights?: {
    performance: {
      totalFresh: number;
      skippedTitle: number;
      lossPct: number;
      reasons: Array<{ reason: string; count: number; sharePct: number }>;
      topPortals: Array<{ portal: string; freshCount: number; skippedTitle: number; lossRatePct: number }>;
    };
    quality: {
      totalRelevant: number;
      added: number;
      skippedLocation: number;
      emptyLocationCount: number;
      nonEmptySkippedLocationCount: number;
      emptyLocationSharePct: number;
      lossPct: number;
      reasons: Array<{ reason: string; count: number; sharePct: number }>;
      topPortals: Array<{ portal: string; relevantCount: number; skippedLocation: number; emptyLocationCount: number; lossRatePct: number }>;
    };
    recommendations: Array<{
      severity: "high" | "medium" | "info";
      area: "performance" | "quality" | "portal";
      title: string;
      detail: string;
    }>;
  };
};

const DAY_OPTIONS = [
  { value: "7", label: "7 hari terakhir" },
  { value: "14", label: "14 hari terakhir" },
  { value: "30", label: "30 hari terakhir" },
  { value: "90", label: "90 hari terakhir" },
];

const SOURCE_OPTIONS = [
  { value: "all", label: "Semua sumber" },
  { value: "scheduled", label: "Scheduled Scans" },
  { value: "explore_manual", label: "Explore Manual" },
];

const STATUS_STYLE: Record<string, { bar: string; badge: string }> = {
  skipped_title: { bar: "bg-slate-500", badge: "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30" },
  skipped_dup: { bar: "bg-violet-500", badge: "bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/30" },
  skipped_location: { bar: "bg-amber-500", badge: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30" },
  added: { bar: "bg-emerald-500", badge: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30" },
};

function Pager({
  page,
  totalPages,
  total,
  onChange,
  loading = false,
}: {
  page: number;
  totalPages: number;
  total: number;
  onChange: (next: number) => void;
  loading?: boolean;
}) {
  return (
    <div className="mt-3 flex items-center justify-between border-t border-border/70 pt-2.5 text-[11px] text-muted">
      <div className="flex items-center gap-2">
        <span>
          {total} data · Hal {page}/{totalPages}
        </span>
        {loading && (
          <span className="inline-flex items-center gap-1 text-brand-text" aria-live="polite">
            <Loader2 className="size-3 animate-spin" />
            Memuat...
          </span>
        )}
      </div>
      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={loading || page <= 1}
          onClick={() => onChange(page - 1)}
          aria-label="Halaman sebelumnya"
          className="inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface text-foreground hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronLeft className="size-3.5" />
        </button>
        <button
          type="button"
          disabled={loading || page >= totalPages}
          onClick={() => onChange(page + 1)}
          aria-label="Halaman berikutnya"
          className="inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface text-foreground hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronRight className="size-3.5" />
        </button>
      </div>
    </div>
  );
}

export function VacanciesInsightsPanel() {
  const [days, setDays] = useState<string>("30");
  const [portal, setPortal] = useState<string>("");
  const [source, setSource] = useState<string>("all");

  const [locQ, setLocQ] = useState<string>("");
  const [locPage, setLocPage] = useState<number>(1);
  const [tokQ, setTokQ] = useState<string>("");
  const [tokPage, setTokPage] = useState<number>(1);
  const [portalQ, setPortalQ] = useState<string>("");
  const [portalPage, setPortalPage] = useState<number>(1);

  const [showSeries, setShowSeries] = useState({
    added: true,
    skippedLocation: true,
    skippedTitle: true,
    skippedDup: true,
  });

  const [data, setData] = useState<InsightsPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [expandedLoc, setExpandedLoc] = useState<string | null>(null);
  const [expandedToken, setExpandedToken] = useState<string | null>(null);
  const [savingKeyword, setSavingKeyword] = useState<string | null>(null);
  const [detailCtx, setDetailCtx] = useState<{
    portal: string;
    company: string;
    metric: DetailMetric;
  } | null>(null);
  const [detailQ, setDetailQ] = useState<string>("");
  const [detailPage, setDetailPage] = useState<number>(1);
  const [detailData, setDetailData] = useState<Paginated<DetailJobRow> | null>(null);
  const [detailLoading, setDetailLoading] = useState<boolean>(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const loadInsights = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        days,
        source,
        locPage: String(locPage),
        locPageSize: "8",
        tokPage: String(tokPage),
        tokPageSize: "8",
        portalPage: String(portalPage),
        portalPageSize: "10",
      });
      if (portal) qs.set("portal", portal);
      if (locQ.trim()) qs.set("locQ", locQ.trim());
      if (tokQ.trim()) qs.set("tokQ", tokQ.trim());
      if (portalQ.trim()) qs.set("portalQ", portalQ.trim());

      const r = await fetch(`/api/vacancies/insights?${qs.toString()}`, { cache: "no-store" });
      const json = await r.json();
      if (!r.ok) {
        setError(String(json.error || "Gagal memuat vacancies insights"));
        return;
      }
      setData(json as InsightsPayload);
    } catch {
      setError("Gagal menghubungi server untuk memuat insights");
    } finally {
      setLoading(false);
    }
  }, [days, source, portal, locQ, locPage, tokQ, tokPage, portalQ, portalPage]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadInsights();
    }, 180);
    return () => clearTimeout(timer);
  }, [loadInsights]);

  const loadDetail = useCallback(async () => {
    if (!detailCtx) return;
    setDetailLoading(true);
    setDetailError(null);
    try {
      const qs = new URLSearchParams({
        detail: "1",
        days,
        source,
        portal,
        detailPortal: detailCtx.portal,
        detailCompany: "",
        detailMetric: detailCtx.metric,
        detailQ,
        detailPage: String(detailPage),
        detailPageSize: "10",
      });
      const res = await fetch(`/api/vacancies/insights?${qs.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) {
        setDetailError(json?.error || "Gagal memuat detail lowongan");
        return;
      }
      setDetailData((json?.detail ?? null) as Paginated<DetailJobRow> | null);
    } catch {
      setDetailError("Gagal menghubungi server untuk memuat detail lowongan");
    } finally {
      setDetailLoading(false);
    }
  }, [detailCtx, days, source, portal, detailQ, detailPage]);

  useEffect(() => {
    if (!detailCtx) return;
    const timer = setTimeout(() => {
      void loadDetail();
    }, 180);
    return () => clearTimeout(timer);
  }, [detailCtx, loadDetail]);

  function openPortalDetail(portalName: string, companyName: string, metric: DetailMetric) {
    setDetailQ("");
    setDetailPage(1);
    setDetailData(null);
    setDetailError(null);
    setDetailCtx({ portal: portalName, company: companyName, metric });
  }

  const portalOptions = useMemo(() => {
    return [
      { value: "", label: "Semua portal" },
      ...(data?.availablePortals ?? []).map((p) => ({ value: p, label: p })),
    ];
  }, [data?.availablePortals]);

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
      if (existingList.some((item) => item.trim().toLowerCase() === clean.toLowerCase())) {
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

  const visibleDailySeries = useMemo(
    () => DAILY_SERIES.filter((s) => showSeries[s.key]),
    [showSeries],
  );

  const canUpdate = data?.permissions?.canUpdate !== false;

  return (
    <div className="space-y-5">
      <div className="rounded-md border border-border bg-surface p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="size-4 text-brand-text" />
              <h2 className="text-sm font-semibold text-foreground">Filter Global</h2>
            </div>
            <p className="mt-0.5 text-xs text-muted">
              Semua metrik, OEE, chart tren harian, dan tabel di bawah terhubung ke filter ini.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center">
            <SearchableSelect
              value={days}
              onChange={(v) => {
                setDays(v || "30");
                setLocPage(1);
                setTokPage(1);
                setPortalPage(1);
              }}
              options={DAY_OPTIONS}
              placeholder="Rentang waktu"
              searchPlaceholder="Cari rentang..."
              className="w-full lg:w-[165px]"
            />
            <SearchableSelect
              value={source}
              onChange={(v) => {
                setSource(v || "all");
                setLocPage(1);
                setTokPage(1);
                setPortalPage(1);
              }}
              options={SOURCE_OPTIONS}
              placeholder="Sumber"
              searchPlaceholder="Cari sumber..."
              className="w-full lg:w-[175px]"
            />
            <SearchableSelect
              value={portal}
              onChange={(v) => {
                setPortal(v);
                setLocPage(1);
                setTokPage(1);
                setPortalPage(1);
              }}
              options={portalOptions}
              placeholder="Semua portal"
              searchPlaceholder="Cari portal / company..."
              className="w-full lg:w-[220px]"
            />
            <button
              type="button"
              onClick={() => void loadInsights()}
              disabled={loading}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-surface-hover disabled:opacity-50"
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
      </div>

      {data && !data.enabled && (
        <div className="rounded-md border border-border bg-surface p-5 text-xs text-muted">
          Insight membutuhkan MySQL aktif untuk membaca riwayat `co_scheduled_scan_breakdowns`.
        </div>
      )}

      {data && data.enabled && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-md border border-border bg-surface p-4">
              <p className="text-[11px] font-medium text-muted">OEE Filter Score</p>
              <p className="mt-1 text-2xl font-bold tracking-tight text-foreground">{data.oee.oeePct}%</p>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-hover">
                <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${Math.min(100, data.oee.oeePct)}%` }} />
              </div>
              <p className="mt-1.5 text-[10px] text-faint">
                {data.summary.totalUniqueJobs} unik / {data.summary.totalRawEvents} event scan
              </p>
            </div>
            <div className="rounded-md border border-border bg-surface p-4">
              <p className="text-[11px] font-medium text-muted">Availability (Fresh)</p>
              <p className="mt-1 text-2xl font-bold tracking-tight text-violet-600 dark:text-violet-400">
                {data.oee.availabilityPct}%
              </p>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-hover">
                <div className="h-full rounded-full bg-violet-500 transition-all" style={{ width: `${Math.min(100, data.oee.availabilityPct)}%` }} />
              </div>
              <p className="mt-1.5 text-[10px] text-faint">
                {data.oee.freshCount} segar · {data.summary.skippedDup} duplikat
              </p>
            </div>
            <div className="rounded-md border border-border bg-surface p-4">
              <p className="text-[11px] font-medium text-muted">Performance (Role Match)</p>
              <p className="mt-1 text-2xl font-bold tracking-tight text-slate-700 dark:text-slate-200">
                {data.oee.performancePct}%
              </p>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-hover">
                <div className="h-full rounded-full bg-slate-500 transition-all" style={{ width: `${Math.min(100, data.oee.performancePct)}%` }} />
              </div>
              <p className="mt-1.5 text-[10px] text-faint">
                {data.oee.relevantCount} relevan · {data.summary.skippedTitle} skip title
              </p>
            </div>
            <div className="rounded-md border border-border bg-surface p-4">
              <p className="text-[11px] font-medium text-muted">Quality (Location Match)</p>
              <p className="mt-1 text-2xl font-bold tracking-tight text-emerald-600 dark:text-emerald-400">
                {data.oee.qualityPct}%
              </p>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-hover">
                <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${Math.min(100, data.oee.qualityPct)}%` }} />
              </div>
              <p className="mt-1.5 text-[10px] text-faint">
                {data.summary.added} lolos · {data.summary.skippedLocation} skip lokasi
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <div className="flex flex-col rounded-md border border-border bg-surface p-4 xl:col-span-2">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">Tren Harian Lowongan Unik</h3>
                  <p className="text-[11px] text-muted">Klik filter kategori untuk menyembunyikan atau menampilkan bar.</p>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  {DAILY_SERIES.map((s) => {
                    const active = showSeries[s.key];
                    return (
                      <button
                        key={s.key}
                        type="button"
                        onClick={() =>
                          setShowSeries((prev) => ({
                            ...prev,
                            [s.key]: !prev[s.key],
                          }))
                        }
                        className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 transition ${
                          active ? "border-border bg-background text-foreground" : "border-border/50 bg-transparent text-faint opacity-60"
                        }`}
                      >
                        <span className="size-2 rounded-[2px]" style={{ backgroundColor: s.colorVar }} />
                        {s.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {data.dailyTrend.length === 0 ? (
                <div className="flex flex-1 items-center justify-center py-12 text-center text-xs text-faint">Belum ada data tren harian pada rentang waktu ini.</div>
              ) : visibleDailySeries.length === 0 ? (
                <div className="flex flex-1 items-center justify-center py-12 text-center text-xs text-faint">Pilih minimal satu kategori untuk menampilkan grafik.</div>
              ) : (
                <div className="mt-4 flex-1 min-h-[320px] w-full">
                  <ChartContainer config={DAILY_CHART_CONFIG} className="h-full min-h-[320px] w-full aspect-auto">
                    <BarChart
                      accessibilityLayer
                      data={data.dailyTrend}
                      barGap={6}
                      barCategoryGap="24%"
                      margin={{ top: 12, right: 12, left: -4, bottom: 0 }}
                    >
                      <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.5} />
                      <XAxis
                        dataKey="date"
                        tickLine={false}
                        tickMargin={10}
                        axisLine={false}
                        tickFormatter={(value) => String(value).slice(5)}
                      />
                      <YAxis
                        tickLine={false}
                        axisLine={false}
                        width={36}
                        allowDecimals={false}
                      />
                      <ChartTooltip
                        cursor={{ fill: "var(--surface-hover)", opacity: 0.45 }}
                        content={<ChartTooltipContent indicator="dot" />}
                      />
                      <ChartLegend content={<ChartLegendContent />} />
                      {visibleDailySeries.map((s) => (
                        <Bar
                          key={s.key}
                          dataKey={s.key}
                          fill={`var(--color-${s.key})`}
                          radius={4}
                          maxBarSize={44}
                        />
                      ))}
                    </BarChart>
                  </ChartContainer>
                </div>
              )}
            </div>

            <div className="rounded-md border border-border bg-surface p-4">
              <h3 className="text-sm font-semibold text-foreground">Ringkasan Status Filter</h3>
              <p className="mt-0.5 text-[11px] text-muted">
                Distribusi {data.summary.totalUniqueJobs} lowongan unik berdasarkan hasil seleksi.
              </p>
              <div className="mt-4 space-y-3">
                {data.statusCatalog.map((row) => {
                  const st = STATUS_STYLE[row.status] || { bar: "bg-brand", badge: "border-border bg-surface-hover text-foreground" };
                  return (
                    <div key={row.status} className="rounded-md border border-border/80 bg-background p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className={`inline-flex rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${st.badge}`}>
                            {row.status}
                          </span>
                          <p className="mt-1 text-xs leading-snug text-foreground">{row.label}</p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="font-mono text-sm font-bold text-foreground">{row.count}</p>
                          <p className="font-mono text-[10px] text-faint">{row.pct}%</p>
                        </div>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-hover">
                        <div className={`h-full rounded-full ${st.bar}`} style={{ width: `${Math.min(100, row.pct)}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {data.pqInsights && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-md border border-border bg-surface p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-foreground">Detail Performance · Role Match</h3>
                      <p className="mt-0.5 text-[11px] text-muted">
                        Dari {data.pqInsights.performance.totalFresh} lowongan fresh, {data.pqInsights.performance.skippedTitle} gugur karena title ({data.pqInsights.performance.lossPct}%).
                      </p>
                    </div>
                    <span className="shrink-0 rounded border border-border bg-background px-2 py-0.5 font-mono text-[11px] font-semibold text-foreground">
                      {data.oee.performancePct}%
                    </span>
                  </div>

                  {data.pqInsights.performance.reasons.length > 0 && (
                    <div className="mt-3 space-y-2">
                      <p className="text-[11px] font-medium text-muted">Penyebab Utama Skip Title</p>
                      {data.pqInsights.performance.reasons.map((r) => (
                        <div key={r.reason} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="truncate text-foreground">{r.reason}</span>
                            <span className="shrink-0 font-mono text-[11px] text-muted">
                              {r.count} ({r.sharePct}%)
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-hover">
                            <div className="h-full rounded-full bg-slate-500" style={{ width: `${Math.min(100, r.sharePct)}%` }} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {data.pqInsights.performance.topPortals.length > 0 && (
                    <div className="mt-4 border-t border-border/70 pt-3">
                      <p className="mb-2 text-[11px] font-medium text-muted">Portal dengan Skip Title Tertinggi</p>
                      <div className="space-y-1.5">
                        {data.pqInsights.performance.topPortals.map((tp) => (
                          <div key={tp.portal} className="flex items-center justify-between gap-2 rounded border border-border/60 bg-background px-2.5 py-1.5 text-xs">
                            <span className="truncate font-medium text-foreground">{tp.portal}</span>
                            <button
                              type="button"
                              onClick={() => openPortalDetail(tp.portal, "", "skipped_title")}
                              className="shrink-0 cursor-pointer font-mono text-[11px] text-foreground underline decoration-dotted underline-offset-2 hover:opacity-80"
                            >
                              {tp.skippedTitle}/{tp.freshCount} ({tp.lossRatePct}%)
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="rounded-md border border-border bg-surface p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-foreground">Detail Quality · Location Match</h3>
                      <p className="mt-0.5 text-[11px] text-muted">
                        Dari {data.pqInsights.quality.totalRelevant} lowongan relevan, {data.pqInsights.quality.skippedLocation} gugur karena lokasi ({data.pqInsights.quality.lossPct}%).
                      </p>
                    </div>
                    <span className="shrink-0 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                      {data.oee.qualityPct}%
                    </span>
                  </div>

                  <div className="mt-3 rounded-md border border-border/70 bg-background p-3">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-muted">Lokasi Kosong (isu ekstraksi)</span>
                      <span className="font-mono font-semibold text-amber-600 dark:text-amber-400">
                        {data.pqInsights.quality.emptyLocationCount} ({data.pqInsights.quality.emptyLocationSharePct}%)
                      </span>
                    </div>
                    <div className="mt-1.5 flex h-2 w-full overflow-hidden rounded-full bg-surface-hover">
                      <div
                        className="h-full bg-amber-500"
                        style={{ width: `${Math.min(100, data.pqInsights.quality.emptyLocationSharePct)}%` }}
                      />
                      <div
                        className="h-full bg-sky-500"
                        style={{ width: `${Math.max(0, 100 - data.pqInsights.quality.emptyLocationSharePct)}%` }}
                      />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-muted">Tidak Cocok Allow/Block (isu filter)</span>
                      <span className="font-mono font-semibold text-sky-600 dark:text-sky-400">
                        {data.pqInsights.quality.nonEmptySkippedLocationCount}
                      </span>
                    </div>
                  </div>

                  {data.pqInsights.quality.reasons.length > 0 && (
                    <div className="mt-3 space-y-2">
                      <p className="text-[11px] font-medium text-muted">Penyebab Utama Skip Lokasi</p>
                      {data.pqInsights.quality.reasons.map((r) => (
                        <div key={r.reason} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="truncate text-foreground">{r.reason}</span>
                            <span className="shrink-0 font-mono text-[11px] text-muted">
                              {r.count} ({r.sharePct}%)
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-hover">
                            <div className="h-full rounded-full bg-amber-500" style={{ width: `${Math.min(100, r.sharePct)}%` }} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {data.pqInsights.quality.topPortals.length > 0 && (
                    <div className="mt-4 border-t border-border/70 pt-3">
                      <p className="mb-2 text-[11px] font-medium text-muted">Portal dengan Skip Lokasi Tertinggi</p>
                      <div className="space-y-1.5">
                        {data.pqInsights.quality.topPortals.map((tp) => (
                          <div key={tp.portal} className="flex items-center justify-between gap-2 rounded border border-border/60 bg-background px-2.5 py-1.5 text-xs">
                            <span className="truncate font-medium text-foreground">{tp.portal}</span>
                            <button
                              type="button"
                              onClick={() => openPortalDetail(tp.portal, "", "skipped_location")}
                              className="shrink-0 cursor-pointer font-mono text-[11px] text-amber-600 underline decoration-dotted underline-offset-2 hover:opacity-80 dark:text-amber-400"
                            >
                              {tp.skippedLocation}/{tp.relevantCount} ({tp.lossRatePct}%)
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {data.pqInsights.recommendations.length > 0 && (
                <div className="rounded-md border border-border bg-surface p-4">
                  <h3 className="text-sm font-semibold text-foreground">Rekomendasi Optimasi Otomatis</h3>
                  <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    {data.pqInsights.recommendations.map((rec, idx) => {
                      const cls =
                        rec.severity === "high"
                          ? "border-amber-500/35 bg-amber-500/10"
                          : rec.severity === "medium"
                            ? "border-sky-500/35 bg-sky-500/10"
                            : "border-emerald-500/35 bg-emerald-500/10";
                      return (
                        <div key={`${rec.area}-${idx}`} className={`rounded-md border p-3 ${cls}`}>
                          <p className="text-xs font-semibold text-foreground">{rec.title}</p>
                          <p className="mt-1 text-[11px] leading-relaxed text-muted">{rec.detail}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-md border border-border bg-surface p-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <h3 className="text-sm font-semibold text-foreground">Top Lokasi Ter-skip</h3>
                <div className="relative w-full sm:w-52">
                  {loading ? <Loader2 className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 animate-spin text-brand-text" /> : <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-faint" />}
                  <input
                    type="text"
                    value={locQ}
                    onChange={(e) => {
                      setLocQ(e.target.value);
                      setLocPage(1);
                    }}
                    placeholder="Cari lokasi..."
                    className="w-full rounded-md border border-border bg-background py-1.5 pr-2.5 pl-8 text-xs text-foreground"
                  />
                </div>
              </div>
              {data.topSkippedLocations.items.length === 0 ? (
                <p className="py-6 text-center text-xs text-faint">Tidak ada lokasi ter-skip yang cocok.</p>
              ) : (
                <ul className="mt-3 divide-y divide-border">
                  {data.topSkippedLocations.items.map((loc) => {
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
                          {!loc.isEmpty && canUpdate && (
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
                              <div key={s.groupKey} className="flex items-center justify-between gap-2 rounded border border-border/70 bg-background px-2.5 py-1.5">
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
              <Pager
                page={data.topSkippedLocations.page}
                totalPages={data.topSkippedLocations.totalPages}
                total={data.topSkippedLocations.total}
                onChange={setLocPage}
                loading={loading}
              />
            </div>

            <div className="rounded-md border border-border bg-surface p-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <h3 className="text-sm font-semibold text-foreground">Top Keyword Title Ter-skip</h3>
                <div className="relative w-full sm:w-52">
                  {loading ? <Loader2 className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 animate-spin text-brand-text" /> : <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-faint" />}
                  <input
                    type="text"
                    value={tokQ}
                    onChange={(e) => {
                      setTokQ(e.target.value);
                      setTokPage(1);
                    }}
                    placeholder="Cari keyword title..."
                    className="w-full rounded-md border border-border bg-background py-1.5 pr-2.5 pl-8 text-xs text-foreground"
                  />
                </div>
              </div>
              {data.topSkippedTitleTokens.items.length === 0 ? (
                <p className="py-6 text-center text-xs text-faint">Tidak ada keyword title ter-skip yang cocok.</p>
              ) : (
                <ul className="mt-3 divide-y divide-border">
                  {data.topSkippedTitleTokens.items.map((tk) => {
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
                          {canUpdate && (
                            <button
                              type="button"
                              disabled={savingKeyword === `title:${tk.token}`}
                              onClick={() => void addFilterValue("title", tk.token)}
                              className="inline-flex shrink-0 items-center gap-1 rounded border border-border px-2 py-0.5 text-[10px] text-foreground hover:bg-surface-hover disabled:opacity-50"
                            >
                              <Plus className="size-3" />
                              Keyword
                            </button>
                          )}
                        </div>
                        {isOpen && tk.samples.length > 0 && (
                          <div className="mt-2 space-y-1.5 pl-5">
                            {tk.samples.map((s) => (
                              <div key={s.groupKey} className="flex items-center justify-between gap-2 rounded border border-border/70 bg-background px-2.5 py-1.5">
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
              <Pager
                page={data.topSkippedTitleTokens.page}
                totalPages={data.topSkippedTitleTokens.totalPages}
                total={data.topSkippedTitleTokens.total}
                onChange={setTokPage}
                loading={loading}
              />
            </div>
          </div>

          <div className="rounded-md border border-border bg-surface p-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <h3 className="text-sm font-semibold text-foreground">Performa per Portal</h3>
              <div className="relative w-full sm:w-60">
                {loading ? <Loader2 className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 animate-spin text-brand-text" /> : <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-faint" />}
                <input
                  type="text"
                  value={portalQ}
                  onChange={(e) => {
                    setPortalQ(e.target.value);
                    setPortalPage(1);
                  }}
                  placeholder="Cari portal..."
                  className="w-full rounded-md border border-border bg-background py-1.5 pr-2.5 pl-8 text-xs text-foreground"
                />
              </div>
            </div>
            {data.portalStats.items.length === 0 ? (
              <p className="py-6 text-center text-xs text-faint">Tidak ada data portal yang cocok.</p>
            ) : (
              <div className={`mt-3 overflow-x-auto transition-opacity ${loading ? "pointer-events-none opacity-60" : ""}`}>
                <table className="w-full min-w-[620px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-[11px] text-muted">
                      <th className="py-2 pr-3 font-medium">Portal</th>
                      <th className="px-2 py-2 text-right font-medium">Unik</th>
                      <th className="px-2 py-2 text-right font-medium">Lolos</th>
                      <th className="px-2 py-2 text-right font-medium">Skip Lokasi</th>
                      <th className="px-2 py-2 text-right font-medium">Kosong</th>
                      <th className="px-2 py-2 text-right font-medium">Skip Title</th>
                      <th className="pl-2 py-2 text-right font-medium">Dup</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {data.portalStats.items.map((ps) => {
                      const portalHref = safeExternalHref(ps.portalUrl);
                      const renderCountBtn = (value: number, metric: DetailMetric, colorClass: string, suffix?: string) =>
                        value > 0 ? (
                          <button
                            type="button"
                            onClick={() => openPortalDetail(ps.portal, ps.company, metric)}
                            title={`Lihat detail ${DETAIL_METRIC_LABEL[metric]}`}
                            className={`cursor-pointer font-mono underline decoration-dotted underline-offset-2 hover:opacity-80 ${colorClass}`}
                          >
                            {value}
                            {suffix ? ` ${suffix}` : ""}
                          </button>
                        ) : (
                          <span className="font-mono text-faint">0</span>
                        );

                      return (
                        <tr key={ps.portal} className="hover:bg-surface-hover/40">
                          <td className="py-2 pr-3 align-top">
                            <p className="max-w-[220px] truncate font-medium text-foreground">{ps.portal}</p>
                            {portalHref ? (
                              <a
                                href={portalHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="mt-0.5 inline-flex max-w-[220px] items-center gap-1 truncate text-[10px] text-brand-text hover:underline"
                                title={portalHref}
                              >
                                <span className="truncate">{portalHref.replace(/^https?:\/\//i, "")}</span>
                                <ExternalLink className="size-2.5 shrink-0" />
                              </a>
                            ) : (
                              <span className="text-[10px] text-faint">-</span>
                            )}
                          </td>

                          <td className="px-2 py-2 text-right align-top">
                            {renderCountBtn(ps.totalUnique, "unique", "text-foreground font-semibold")}
                          </td>
                          <td className="px-2 py-2 text-right align-top">
                            {renderCountBtn(ps.added, "added", "text-emerald-600 dark:text-emerald-400", `(${ps.passRatePct}%)`)}
                          </td>
                          <td className="px-2 py-2 text-right align-top">
                            {renderCountBtn(ps.skippedLocation, "skipped_location", "text-amber-600 dark:text-amber-400")}
                          </td>
                          <td className="px-2 py-2 text-right align-top">
                            {renderCountBtn(ps.emptyLocationCount, "empty_location", "text-muted")}
                          </td>
                          <td className="px-2 py-2 text-right align-top">
                            {renderCountBtn(ps.skippedTitle, "skipped_title", "text-muted")}
                          </td>
                          <td className="pl-2 py-2 text-right align-top">
                            {renderCountBtn(ps.skippedDup, "skipped_dup", "text-violet-600 dark:text-violet-400")}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <Pager
              page={data.portalStats.page}
              totalPages={data.portalStats.totalPages}
              total={data.portalStats.total}
              onChange={setPortalPage}
              loading={loading}
            />
          </div>
        </>
      )}

      <Modal
        isOpen={Boolean(detailCtx)}
        onClose={() => setDetailCtx(null)}
        labelledBy="portal-detail-modal-title"
        panelClassName="max-w-5xl"
      >
        {detailCtx && (
          <div className="space-y-4">
            <div className="flex flex-col gap-2 border-b border-border pb-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h3 id="portal-detail-modal-title" className="text-sm font-semibold text-foreground">
                  Detail {DETAIL_METRIC_LABEL[detailCtx.metric]} — {detailCtx.portal}
                </h3>
                <p className="mt-0.5 truncate text-xs text-muted">
                  Grouped by Portal · Rentang {days} hari terakhir
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailCtx(null)}
                className="self-start rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-surface-hover sm:self-auto"
              >
                Tutup
              </button>
            </div>

            <div className="relative w-full sm:max-w-sm">
              {detailLoading ? (
                <Loader2 className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 animate-spin text-brand-text" />
              ) : (
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-faint" />
              )}
              <input
                type="text"
                value={detailQ}
                onChange={(e) => {
                  setDetailQ(e.target.value);
                  setDetailPage(1);
                }}
                placeholder="Cari title, lokasi, alasan, atau URL..."
                className="w-full rounded-md border border-border bg-background py-1.5 pr-2.5 pl-8 text-xs text-foreground"
              />
            </div>

            {detailError ? (
              <div className="rounded-md border border-destructive-border bg-destructive-soft px-3 py-2 text-xs text-destructive">
                {detailError}
              </div>
            ) : !detailData && detailLoading ? (
              <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted">
                <Loader2 className="size-4 animate-spin text-brand-text" />
                Memuat detail lowongan...
              </div>
            ) : !detailData || detailData.items.length === 0 ? (
              <p className="py-8 text-center text-xs text-faint">Tidak ada data lowongan yang cocok.</p>
            ) : (
              <div className={`overflow-x-auto transition-opacity ${detailLoading ? "pointer-events-none opacity-60" : ""}`}>
                <table className="w-full min-w-[720px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-[11px] text-muted">
                      <th className="py-2 pr-3 font-medium">Lowongan</th>
                      <th className="px-2 py-2 font-medium">Company</th>
                      <th className="px-2 py-2 font-medium">Lokasi</th>
                      <th className="px-2 py-2 font-medium">Sumber</th>
                      <th className="px-2 py-2 font-medium">Status</th>
                      <th className="px-2 py-2 font-medium">Alasan</th>
                      <th className="px-2 py-2 text-right font-medium">Seen</th>
                      <th className="pl-2 py-2 text-right font-medium">Tanggal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {detailData.items.map((row) => {
                      const st = STATUS_STYLE[row.status] || { bar: "bg-brand", badge: "border-border bg-surface-hover text-foreground" };
                      const rowHref = safeExternalHref(row.url);
                      return (
                        <tr key={row.groupKey} className="hover:bg-surface-hover/40">
                          <td className="py-2 pr-3 align-top">
                            <p className="max-w-[260px] font-medium text-foreground">{row.title || "-"}</p>
                            {rowHref && (
                              <a
                                href={rowHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-brand-text hover:underline"
                              >
                                <span>Buka lowongan</span>
                                <ExternalLink className="size-2.5 shrink-0" />
                              </a>
                            )}
                          </td>
                          <td className="px-2 py-2 align-top text-muted">{row.company || "-"}</td>
                          <td className="px-2 py-2 align-top text-muted">{row.location || "Kosong"}</td>
                          <td className="px-2 py-2 align-top text-muted">
                            {row.sourceType === "explore_manual" ? "Explore" : "Scheduled"}
                          </td>
                          <td className="px-2 py-2 align-top">
                            <span className={`inline-flex rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${st.badge}`}>
                              {row.status}
                            </span>
                          </td>
                          <td className="px-2 py-2 align-top">
                            <p className="max-w-[200px] text-muted">{row.reason || "-"}</p>
                          </td>
                          <td className="px-2 py-2 text-right align-top font-mono text-foreground">{row.seenCount}x</td>
                          <td className="pl-2 py-2 text-right align-top font-mono text-faint">{row.dateKey}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {detailData && (
              <Pager
                page={detailData.page}
                totalPages={detailData.totalPages}
                total={detailData.total}
                onChange={setDetailPage}
                loading={detailLoading}
              />
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
