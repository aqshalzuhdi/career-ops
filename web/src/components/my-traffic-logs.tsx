"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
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

export function MyTrafficLogs() {
  const [logs, setLogs] = useState<UserTrafficLog[]>([]);
  const [tokens, setTokens] = useState<TokenMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState("ALL");
  const [tokenFilter, setTokenFilter] = useState("ALL");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [methodFilter, setMethodFilter] = useState("ALL");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/my-logs?limit=500");
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Gagal memuat traffic log Anda.");
        return;
      }
      setLogs(data.logs || []);
      setTokens(data.tokens || []);
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const categories = ["ALL", ...Array.from(new Set(logs.map((l) => l.category).filter(Boolean)))];
  const q = query.trim().toLowerCase();

  const filtered = logs.filter((l) => {
    const auth = l.authType || "session";
    if (sourceFilter !== "ALL" && auth !== sourceFilter) return false;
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

  const sessionCount = logs.filter((l) => (l.authType || "session") === "session").length;
  const tokenCount = logs.filter((l) => l.authType === "api_token").length;
  const callbackCount = logs.filter((l) => l.category === "CALLBACK").length;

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
          <div className="mt-1 text-xl font-bold text-foreground">{logs.length}</div>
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
                    {l.authType === "api_token" ? (
                      <Badge variant="outline" className="font-mono text-[10px]">
                        Token: {l.tokenName || l.tokenId?.slice(0, 8) || "API"}
                      </Badge>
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
    </div>
  );
}
