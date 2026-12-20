"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "@/components/icons";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TablePagination } from "@/components/ui/table-pagination";

type UserTrafficLog = {
  ts: string;
  username: string;
  ip: string;
  category: string;
  method: string;
  path: string;
  status: number;
  detail: string;
  durationMs?: number;
  authType?: "session" | "api_token" | "anonymous";
  tokenId?: string;
  tokenName?: string;
};

type TokenMeta = {
  id: string;
  name: string;
  prefix: string;
};

type TrafficSummary = {
  total: number;
  session: number;
  apiToken: number;
  callback: number;
};

export function MyTrafficLogs() {
  const [logs, setLogs] = useState<UserTrafficLog[]>([]);
  const [tokens, setTokens] = useState<TokenMeta[]>([]);
  const [summary, setSummary] = useState<TrafficSummary | null>(null);
  const [pipelineTelemetry, setPipelineTelemetry] = useState<{
    entries: Array<{ ts: string; slot: string; presetId: string; savedTokens: number; savedPercent: number; groundingScore?: number; slopScore?: number; guardrailBlocked?: boolean }>;
    summary: { totalRuns: number; totalSavedTokens: number; avgSavedPercent: number; avgGroundingScore: number | null; avgSlopScore: number | null; blockedCount: number };
  } | null>(null);
  const [serverCategories, setServerCategories] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState("ALL");
  const [tokenFilter, setTokenFilter] = useState("ALL");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [methodFilter, setMethodFilter] = useState("ALL");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ limit: "500" });
      if (sourceFilter !== "ALL") params.set("source", sourceFilter);
      if (tokenFilter !== "ALL") params.set("tokenId", tokenFilter);
      if (categoryFilter !== "ALL") params.set("category", categoryFilter);
      if (methodFilter !== "ALL") params.set("method", methodFilter);
      if (debouncedQuery) params.set("q", debouncedQuery);

      const res = await fetch(`/api/my-logs?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Gagal memuat traffic log Anda.");
        return;
      }
      setLogs(data.logs || []);
      setTokens(data.tokens || []);
      if (data.summary) setSummary(data.summary);
      if (data.pipelineTelemetry) setPipelineTelemetry(data.pipelineTelemetry);
      if (Array.isArray(data.categories)) setServerCategories(data.categories);
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setLoading(false);
    }
  }, [sourceFilter, tokenFilter, categoryFilter, methodFilter, debouncedQuery]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const categories = [
    "ALL",
    ...Array.from(
      new Set([...serverCategories, ...logs.map((l) => l.category).filter(Boolean)]),
    ).sort(),
  ];
  const q = query.trim().toLowerCase();

  const filtered = logs.filter((l) => {
    const auth = l.authType || "session";
    if (sourceFilter === "session" && (l.category === "CALLBACK" || l.category === "WORKER" || auth !== "session")) {
      return false;
    }
    if (sourceFilter === "api_token" && auth !== "api_token") return false;
    if (sourceFilter === "callback" && l.category !== "CALLBACK") return false;
    if (tokenFilter !== "ALL" && l.tokenId !== tokenFilter) return false;
    if (categoryFilter !== "ALL" && l.category !== categoryFilter) return false;
    if (methodFilter !== "ALL" && l.method !== methodFilter) return false;
    if (!q) return true;
    return (
      l.path.toLowerCase().includes(q) ||
      l.detail.toLowerCase().includes(q) ||
      l.ip.toLowerCase().includes(q) ||
      (l.tokenName || "").toLowerCase().includes(q)
    );
  });

  const totalCount = summary ? summary.total : logs.length;
  const sessionCount = summary
    ? summary.session
    : logs.filter((l) => l.category !== "CALLBACK" && l.category !== "WORKER" && (l.authType || "session") === "session").length;
  const tokenCount = summary
    ? summary.apiToken
    : logs.filter((l) => l.category !== "CALLBACK" && l.category !== "WORKER" && l.authType === "api_token").length;
  const callbackCount = summary
    ? summary.callback
    : logs.filter((l) => l.category === "CALLBACK").length;

  useEffect(() => {
    setPage(1);
  }, [query, sourceFilter, tokenFilter, categoryFilter, methodFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedLogs = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground">My Traffic Logs</h1>
          <p className="text-sm text-muted">
            Riwayat akses akun Anda beserta seluruh aktivitas token API dan pengiriman callback.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={loadLogs}>
          <RefreshCw className="size-4" /> Refresh
        </Button>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-md border border-border bg-surface p-3">
          <div className="text-[11px] uppercase tracking-wider text-faint">Total Aktivitas</div>
          <div className="mt-1 text-xl font-bold text-foreground">{totalCount}</div>
        </div>
        <div className="rounded-md border border-border bg-surface p-3">
          <div className="text-[11px] uppercase tracking-wider text-faint">Akses Akun (Session)</div>
          <div className="mt-1 text-xl font-bold text-foreground">{sessionCount}</div>
        </div>
        <div className="rounded-md border border-border bg-surface p-3">
          <div className="text-[11px] uppercase tracking-wider text-faint">Akses Token API</div>
          <div className="mt-1 text-xl font-bold text-foreground">{tokenCount}</div>
        </div>
        <div className="rounded-md border border-border bg-surface p-3">
          <div className="text-[11px] uppercase tracking-wider text-faint">Callback Terkirim</div>
          <div className="mt-1 text-xl font-bold text-foreground">{callbackCount}</div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari path, token, IP, atau detail..."
          className="max-w-xs"
        />
        <select
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value)}
          className="rounded-md border border-border bg-surface px-3 py-2 text-xs text-foreground"
        >
          <option value="ALL">Semua Sumber</option>
          <option value="session">Session Akun</option>
          <option value="api_token">Token API</option>
          <option value="callback">Callback</option>
        </select>
        {tokens.length > 0 && (
          <select
            value={tokenFilter}
            onChange={(e) => setTokenFilter(e.target.value)}
            className="rounded-md border border-border bg-surface px-3 py-2 text-xs text-foreground"
          >
            <option value="ALL">Semua Token</option>
            {tokens.map((t) => (
              <option key={t.id} value={t.id}>{t.name} ({t.prefix}...)</option>
            ))}
          </select>
        )}
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-md border border-border bg-surface px-3 py-2 text-xs text-foreground"
        >
          {categories.map((c) => (
            <option key={c} value={c}>{c === "ALL" ? "Semua Kategori" : c}</option>
          ))}
        </select>
        <select
          value={methodFilter}
          onChange={(e) => setMethodFilter(e.target.value)}
          className="rounded-md border border-border bg-surface px-3 py-2 text-xs text-foreground"
        >
          {["ALL", "GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => (
            <option key={m} value={m}>{m === "ALL" ? "Semua Method" : m}</option>
          ))}
        </select>
        <span className="ml-auto text-xs text-muted">{filtered.length} log</span>
      </div>

      <div className="overflow-x-auto rounded-md border border-border bg-surface">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-border bg-bg uppercase text-faint">
            <tr>
              <th className="px-3 py-2.5">Waktu</th>
              <th className="px-3 py-2.5">Sumber</th>
              <th className="px-3 py-2.5">Kategori</th>
              <th className="px-3 py-2.5">Request</th>
              <th className="px-3 py-2.5">Status</th>
              <th className="px-3 py-2.5">IP</th>
              <th className="px-3 py-2.5">Detail</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loading ? (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-muted">Memuat log...</td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-muted">Belum ada aktivitas yang cocok.</td>
              </tr>
            ) : (
              pagedLogs.map((l, idx) => (
                <tr key={idx}>
                  <td className="px-3 py-2 whitespace-nowrap text-faint">{new Date(l.ts).toLocaleString()}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {l.category === "CALLBACK" ? (
                      <Badge variant="outline" className="text-[10px]">Callback</Badge>
                    ) : l.category === "WORKER" ? (
                      <Badge variant="outline" className="text-[10px]">Worker</Badge>
                    ) : l.authType === "api_token" ? (
                      <Badge variant="outline" className="font-mono text-[10px]">
                        Token: {l.tokenName || l.tokenId?.slice(0, 8) || "API"}
                      </Badge>
                    ) : l.authType === "anonymous" ? (
                      <Badge variant="outline" className="text-[10px]">Anonymous</Badge>
                    ) : (
                      <Badge variant="outline" className="text-[10px]">Session</Badge>
                    )}
                  </td>
                  <td className="px-3 py-2"><Badge variant="outline">{l.category}</Badge></td>
                  <td className="px-3 py-2 font-mono text-foreground">{l.method} {l.path}</td>
                  <td className="px-3 py-2 font-mono whitespace-nowrap">
                    <Badge tone={l.status >= 500 ? "bad" : l.status >= 400 ? "warn" : "good"}>{l.status}</Badge>
                    {typeof l.durationMs === "number" && (
                      <span className="ml-1.5 text-[11px] text-faint">{l.durationMs}ms</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-faint">{l.ip}</td>
                  <td className="px-3 py-2 text-faint">{l.detail}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <TablePagination page={safePage} totalItems={filtered.length} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="log" />

      {pipelineTelemetry && (
        <div className="rounded-md border border-border bg-surface p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Telemetri Prompt &amp; AI Pipeline</h2>
              <p className="text-xs text-muted">Statistik efisiensi token dan pemeriksaan Guardrails per eksekusi AI.</p>
            </div>
            <div className="flex flex-wrap gap-2 text-xs font-mono">
              <Badge variant="outline">Runs: {pipelineTelemetry.summary.totalRuns}</Badge>
              <Badge variant="outline">Hemat: {pipelineTelemetry.summary.totalSavedTokens.toLocaleString()} tok ({pipelineTelemetry.summary.avgSavedPercent}%)</Badge>
              {pipelineTelemetry.summary.avgGroundingScore !== null && <Badge variant="outline">Grounding: {pipelineTelemetry.summary.avgGroundingScore}/100</Badge>}
              {pipelineTelemetry.summary.avgSlopScore !== null && <Badge variant="outline">Slop: {pipelineTelemetry.summary.avgSlopScore}/100</Badge>}
              <Badge variant="outline">Diblokir: {pipelineTelemetry.summary.blockedCount}</Badge>
            </div>
          </div>
          {pipelineTelemetry.entries.length > 0 && (
            <div className="overflow-x-auto rounded border border-border">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-bg text-[11px] uppercase text-faint">
                  <tr>
                    <th className="px-2.5 py-1.5">Waktu</th>
                    <th className="px-2.5 py-1.5">Slot</th>
                    <th className="px-2.5 py-1.5">Preset</th>
                    <th className="px-2.5 py-1.5">Hemat Token</th>
                    <th className="px-2.5 py-1.5">Grounding / Slop</th>
                    <th className="px-2.5 py-1.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {pipelineTelemetry.entries.slice(0, 10).map((e, idx) => (
                    <tr key={idx}>
                      <td className="px-2.5 py-1.5 whitespace-nowrap text-faint">{new Date(e.ts).toLocaleString()}</td>
                      <td className="px-2.5 py-1.5 font-mono text-foreground">{e.slot}</td>
                      <td className="px-2.5 py-1.5 text-muted">{e.presetId}</td>
                      <td className="px-2.5 py-1.5 font-mono text-foreground">{e.savedTokens} ({e.savedPercent}%)</td>
                      <td className="px-2.5 py-1.5 font-mono text-muted">
                        {typeof e.groundingScore === "number" ? `G:${e.groundingScore}` : "-"}{" "}
                        {typeof e.slopScore === "number" ? `S:${e.slopScore}` : ""}
                      </td>
                      <td className="px-2.5 py-1.5">
                        <Badge tone={e.guardrailBlocked ? "bad" : "good"}>
                          {e.guardrailBlocked ? "Blocked" : "OK"}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
