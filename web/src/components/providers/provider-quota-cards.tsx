"use client";

import { AlertTriangle, Clock, Database, Gauge, RefreshCw, ShieldAlert } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export type ProviderQuotaUnit = "USD" | "IDR" | "TOKENS" | "CREDITS";
export type ProviderQuotaStatus = "ok" | "unsupported" | "auth_error" | "error";

export interface ProviderQuotaCardItem {
  providerId: string;
  providerName: string;
  apiFormat: string;
  sourceMode: string;
  status: ProviderQuotaStatus;
  unit: ProviderQuotaUnit;
  total: number | null;
  used: number | null;
  remaining: number | null;
  percentUsed: number | null;
  resetAt: string | null;
  keyFingerprint: string | null;
  fetchedAt: string;
  expiresAt: string;
  cached: boolean;
  errorMessage?: string | null;
  rateLimit?: {
    requestsLimit?: number | null;
    requestsRemaining?: number | null;
    requestsReset?: string | null;
    tokensLimit?: number | null;
    tokensRemaining?: number | null;
    tokensReset?: string | null;
    last429At?: string | null;
  } | null;
}

export interface UsageModelAnomalyInput {
  provider: string;
  model: string;
  totalTokens: number;
  requests: number;
}

interface ProviderQuotaCardsProps {
  quotas: ProviderQuotaCardItem[];
  byModel?: UsageModelAnomalyInput[];
  canRefresh: boolean;
  refreshing: boolean;
  onRefresh: () => void;
}

const HIGH_AVG_TOKENS_PER_REQ = 50_000;
const HIGH_TOTAL_TOKENS_THRESHOLD = 500_000;

function formatQuotaValue(value: number | null, unit: ProviderQuotaUnit): string {
  if (value === null || !Number.isFinite(value)) return "-";
  if (unit === "USD") {
    return `$${value.toLocaleString("en-US", { minimumFractionDigits: value < 1 ? 4 : 2, maximumFractionDigits: value < 1 ? 4 : 2 })}`;
  }
  if (unit === "IDR") {
    return `Rp ${Math.round(value).toLocaleString("id-ID")}`;
  }
  if (unit === "CREDITS") {
    return `${value.toLocaleString("en-US", { maximumFractionDigits: 4 })} cr`;
  }
  return `${Math.round(value).toLocaleString("id-ID")} tok`;
}

function getSourceBadge(sourceMode: string): { label: string; className: string } {
  if (sourceMode === "openrouter_credits" || sourceMode === "openrouter_key" || sourceMode === "custom_endpoint") {
    return {
      label: "Live Quota",
      className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    };
  }
  if (sourceMode === "headers_only") {
    return {
      label: "Rate-Limit Header",
      className: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
    };
  }
  return {
    label: "Ledger Internal",
    className: "border-border bg-background text-muted",
  };
}

function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getCardWarnings(item: ProviderQuotaCardItem): string[] {
  const warnings: string[] = [];
  if (item.status === "auth_error") {
    warnings.push("API Key ditolak atau tidak memiliki izin cek kuota.");
  } else if (item.status === "error" && item.errorMessage) {
    warnings.push(item.errorMessage);
  }
  if (typeof item.percentUsed === "number" && item.percentUsed >= 85) {
    warnings.push(`Kuota hampir habis (${item.percentUsed.toFixed(1)}% terpakai).`);
  }
  if (item.rateLimit?.last429At) {
    warnings.push(`Terdeteksi rate limit (HTTP 429) pada ${formatShortTime(item.rateLimit.last429At)}.`);
  }
  if (
    item.rateLimit?.tokensLimit &&
    item.rateLimit.tokensLimit > 0 &&
    item.rateLimit.tokensRemaining !== null &&
    item.rateLimit.tokensRemaining !== undefined &&
    item.rateLimit.tokensRemaining / item.rateLimit.tokensLimit <= 0.15
  ) {
    const pctLeft = (item.rateLimit.tokensRemaining / item.rateLimit.tokensLimit) * 100;
    warnings.push(`Sisa token rate-limit rendah (${pctLeft.toFixed(1)}%).`);
  }
  return warnings;
}

export function ProviderQuotaCards({
  quotas,
  byModel = [],
  canRefresh,
  refreshing,
  onRefresh,
}: ProviderQuotaCardsProps) {
  const tokenAnomalies = byModel.filter((m) => {
    const avg = m.requests > 0 ? m.totalTokens / m.requests : 0;
    return m.totalTokens >= HIGH_TOTAL_TOKENS_THRESHOLD || avg >= HIGH_AVG_TOKENS_PER_REQ;
  });

  return (
    <div className="mt-5 overflow-hidden rounded-lg border border-border bg-surface">
      <div className="flex flex-col gap-3 border-b border-border bg-background/40 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Gauge className="size-4 text-muted" />
            <h2 className="text-sm font-semibold text-foreground">Kuota Provider AI</h2>
          </div>
          <p className="mt-0.5 text-xs text-faint">
            Status sisa kuota &amp; rate-limit per provider dengan cache TTL MySQL (otomatis diperbarui saat kadaluarsa).
          </p>
        </div>
        {canRefresh && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full justify-center sm:w-auto"
            onClick={onRefresh}
            disabled={refreshing}
          >
            <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} />
            {refreshing ? "Memperbarui..." : "Refresh Kuota"}
          </Button>
        )}
      </div>

      {tokenAnomalies.length > 0 && (
        <div className="border-b border-amber-500/25 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-200">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <div>
              <div className="font-semibold">Peringatan Anomali Pemakaian Token</div>
              <ul className="mt-1 space-y-0.5 text-[11px]">
                {tokenAnomalies.slice(0, 3).map((m) => {
                  const avg = m.requests > 0 ? Math.round(m.totalTokens / m.requests) : 0;
                  return (
                    <li key={`${m.provider}:${m.model}`} className="font-mono">
                      {m.provider} / {m.model}: {m.totalTokens.toLocaleString("id-ID")} token total
                      {m.requests > 0 ? ` (~${avg.toLocaleString("id-ID")} token/req)` : ""}
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </div>
      )}

      {quotas.length === 0 ? (
        <div className="px-4 py-8 text-center text-xs text-muted">
          Belum ada provider AI aktif yang terdaftar untuk akun ini.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 p-3.5 sm:gap-4 sm:p-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {quotas.map((q) => {
            const source = getSourceBadge(q.sourceMode);
            const warnings = getCardWarnings(q);
            const pct = typeof q.percentUsed === "number" ? Math.max(0, Math.min(100, q.percentUsed)) : null;
            const barColor =
              pct !== null && pct >= 85
                ? "bg-red-500"
                : pct !== null && pct >= 65
                  ? "bg-amber-500"
                  : "bg-emerald-500";

            return (
              <div
                key={q.providerId}
                className="relative flex flex-col justify-between gap-3 overflow-hidden rounded-md border border-border bg-background p-3.5 transition-colors hover:border-brand/40"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-foreground">{q.providerName}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-faint">
                      <span>{q.apiFormat}</span>
                      {q.keyFingerprint && (
                        <span className="rounded border border-border bg-surface px-1 py-0.2">
                          key #{q.keyFingerprint}
                        </span>
                      )}
                    </div>
                  </div>
                  <Badge variant="outline" className={`shrink-0 text-[10px] ${source.className}`}>
                    {source.label}
                  </Badge>
                </div>

                <div className="space-y-2">
                  <div className="grid grid-cols-1 gap-2 rounded-md border border-border/70 bg-surface px-3 py-2.5 text-[11px] min-[380px]:grid-cols-3">
                    <div>
                      <div className="text-[10px] text-faint">Sisa</div>
                      <div className="font-mono font-semibold tabular-nums text-foreground">
                        {formatQuotaValue(q.remaining, q.unit)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-faint">Terpakai</div>
                      <div className="font-mono tabular-nums text-muted">
                        {formatQuotaValue(q.used, q.unit)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-faint">Total</div>
                      <div className="font-mono tabular-nums text-muted">
                        {formatQuotaValue(q.total, q.unit)}
                      </div>
                    </div>
                  </div>

                  {pct !== null && (
                    <div>
                      <div className="mb-1 flex items-center justify-between text-[10px] text-faint">
                        <span>Penggunaan</span>
                        <span className="font-mono tabular-nums text-muted">{pct.toFixed(1)}%</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-hover">
                        <div className={`h-full transition-all ${barColor}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  )}

                  {q.rateLimit && (q.rateLimit.requestsLimit || q.rateLimit.tokensLimit) && (
                    <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[10px] text-muted">
                      {q.rateLimit.requestsLimit ? (
                        <span>
                          Req: {q.rateLimit.requestsRemaining ?? "-"}/{q.rateLimit.requestsLimit}
                        </span>
                      ) : null}
                      {q.rateLimit.tokensLimit ? (
                        <span>
                          Tok: {q.rateLimit.tokensRemaining?.toLocaleString("id-ID") ?? "-"}/
                          {q.rateLimit.tokensLimit.toLocaleString("id-ID")}
                        </span>
                      ) : null}
                    </div>
                  )}

                  {warnings.length > 0 && (
                    <div className="space-y-1 rounded border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-200">
                      {warnings.map((w, idx) => (
                        <div key={idx} className="flex items-start gap-1.5">
                          <ShieldAlert className="mt-0.5 size-3 shrink-0" />
                          <span>{w}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2 text-[10px] text-faint">
                  <span className="inline-flex items-center gap-1">
                    <Database className="size-3" />
                    {q.cached ? "Cache TTL" : "Live"}
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                    <Clock className="size-3" />
                    {formatShortTime(q.fetchedAt)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
