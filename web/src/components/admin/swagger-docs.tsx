"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Copy, Check, Download, Play, RefreshCw, Shield } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { HttpMethod, OpenApiOperation, OpenApiParam } from "@/lib/openapi-spec";

type OpenApiSpec = {
  openapi: string;
  info: { title: string; version: string; description?: string };
  servers?: Array<{ url: string; description?: string }>;
  tags?: Array<{ name: string; description?: string }>;
  paths: Record<string, Partial<Record<HttpMethod, OpenApiOperation>>>;
};

type EndpointItem = {
  key: string;
  path: string;
  method: HttpMethod;
  op: OpenApiOperation;
  tag: string;
};

type ExecResult = {
  status: number;
  ok: boolean;
  ms: number;
  body: string;
  headers: string;
};

function methodTone(method: HttpMethod): "info" | "good" | "warn" | "bad" {
  switch (method) {
    case "get":
      return "info";
    case "post":
      return "good";
    case "put":
    case "patch":
      return "warn";
    case "delete":
      return "bad";
  }
}

function buildRequestUrl(path: string, params: OpenApiParam[] | undefined, values: Record<string, string>): string {
  let finalPath = path;
  const query = new URLSearchParams();
  for (const p of params || []) {
    const val = (values[p.name] ?? p.example ?? "").trim();
    if (p.in === "path") {
      finalPath = finalPath.replace(`{${p.name}}`, encodeURIComponent(val || "1"));
    } else if (p.in === "query" && val) {
      query.set(p.name, val);
    }
  }
  const qs = query.toString();
  return qs ? `${finalPath}?${qs}` : finalPath;
}

export function SwaggerDocs() {
  const [spec, setSpec] = useState<OpenApiSpec | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [activeTag, setActiveTag] = useState("ALL");
  const [activeMethod, setActiveMethod] = useState<"ALL" | HttpMethod>("ALL");
  const [openKeys, setOpenKeys] = useState<Record<string, boolean>>({});
  const [copiedSpec, setCopiedSpec] = useState(false);

  const [paramDrafts, setParamDrafts] = useState<Record<string, Record<string, string>>>({});
  const [bodyDrafts, setBodyDrafts] = useState<Record<string, string>>({});
  const [execBusy, setExecBusy] = useState<Record<string, boolean>>({});
  const [execResults, setExecResults] = useState<Record<string, ExecResult>>({});
  const [copiedResp, setCopiedResp] = useState<Record<string, boolean>>({});

  const loadSpec = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await fetch("/api/docs/openapi.json");
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        setError(d.error || `Gagal memuat OpenAPI spec (${r.status})`);
        return;
      }
      const data = (await r.json()) as OpenApiSpec;
      setSpec(data);
    } catch {
      setError("Koneksi gagal saat memuat spesifikasi OpenAPI.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSpec();
  }, [loadSpec]);

  const endpoints = useMemo<EndpointItem[]>(() => {
    if (!spec?.paths) return [];
    const list: EndpointItem[] = [];
    const methods: HttpMethod[] = ["get", "post", "put", "patch", "delete"];
    for (const [path, ops] of Object.entries(spec.paths)) {
      for (const m of methods) {
        const op = ops[m];
        if (!op) continue;
        list.push({
          key: `${m}:${path}`,
          path,
          method: m,
          op,
          tag: op.tags?.[0] || "API",
        });
      }
    }
    return list;
  }, [spec]);

  const tags = useMemo(() => {
    const ordered = (spec?.tags || []).map((t) => t.name);
    const present = new Set(endpoints.map((e) => e.tag));
    const list = ordered.filter((t) => present.has(t));
    for (const t of present) {
      if (!list.includes(t)) list.push(t);
    }
    return ["ALL", ...list];
  }, [spec, endpoints]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return endpoints.filter((e) => {
      if (activeTag !== "ALL" && e.tag !== activeTag) return false;
      if (activeMethod !== "ALL" && e.method !== activeMethod) return false;
      if (!q) return true;
      return (
        e.path.toLowerCase().includes(q) ||
        e.op.summary.toLowerCase().includes(q) ||
        e.op.description.toLowerCase().includes(q) ||
        e.tag.toLowerCase().includes(q) ||
        String(e.op["x-permission"] || "").toLowerCase().includes(q)
      );
    });
  }, [endpoints, activeTag, activeMethod, query]);

  const grouped = useMemo(() => {
    const map = new Map<string, EndpointItem[]>();
    for (const item of filtered) {
      const arr = map.get(item.tag) || [];
      arr.push(item);
      map.set(item.tag, arr);
    }
    return Array.from(map.entries());
  }, [filtered]);

  function toggleKey(key: string) {
    setOpenKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function setAllExpanded(expanded: boolean) {
    const next: Record<string, boolean> = {};
    if (expanded) {
      for (const item of filtered) next[item.key] = true;
    }
    setOpenKeys(next);
  }

  async function copySpecUrl() {
    const url = `${window.location.origin}/api/docs/openapi.json`;
    await navigator.clipboard.writeText(url);
    setCopiedSpec(true);
    setTimeout(() => setCopiedSpec(false), 2000);
  }

  async function executeEndpoint(item: EndpointItem) {
    setExecBusy((prev) => ({ ...prev, [item.key]: true }));
    const started = performance.now();
    try {
      const targetUrl = buildRequestUrl(item.path, item.op.parameters, paramDrafts[item.key] || {});
      const init: RequestInit = {
        method: item.method.toUpperCase(),
        credentials: "include",
      };
      if (item.method === "post" || item.method === "put" || item.method === "patch") {
        const defaultBody = item.op.requestBody?.content?.["application/json"]?.example
          ? JSON.stringify(item.op.requestBody.content["application/json"].example, null, 2)
          : "{}";
        const rawBody = bodyDrafts[item.key] ?? defaultBody;
        if (rawBody.trim()) {
          init.headers = { "Content-Type": "application/json" };
          init.body = rawBody;
        }
      }
      const res = await fetch(targetUrl, init);
      const ms = Math.round(performance.now() - started);
      const contentType = res.headers.get("content-type") || "";
      let formattedBody = "";
      if (contentType.includes("application/json")) {
        const text = await res.text();
        try {
          formattedBody = JSON.stringify(JSON.parse(text), null, 2);
        } catch {
          formattedBody = text;
        }
      } else if (contentType.includes("application/pdf") || contentType.includes("image/")) {
        const blob = await res.blob();
        formattedBody = `Binary response (${contentType}, ${blob.size} bytes)`;
      } else {
        formattedBody = await res.text();
      }
      const headerSummary = [`content-type: ${contentType || "unknown"}`].join("\n");
      setExecResults((prev) => ({
        ...prev,
        [item.key]: {
          status: res.status,
          ok: res.ok,
          ms,
          body: formattedBody || "(empty response)",
          headers: headerSummary,
        },
      }));
    } catch (err) {
      const ms = Math.round(performance.now() - started);
      setExecResults((prev) => ({
        ...prev,
        [item.key]: {
          status: 0,
          ok: false,
          ms,
          body: err instanceof Error ? err.message : "Request failed",
          headers: "",
        },
      }));
    } finally {
      setExecBusy((prev) => ({ ...prev, [item.key]: false }));
    }
  }

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 p-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-foreground">
              {spec?.info.title || "API Documentation"}
            </h1>
            <Badge tone="info">OpenAPI {spec?.openapi || "3.1.0"}</Badge>
            {spec?.info.version && <Badge variant="outline">v{spec.info.version}</Badge>}
            <Badge variant="outline">{endpoints.length} endpoints</Badge>
          </div>
          <p className="mt-1 text-sm text-muted">
            {spec?.info.description || "Dokumentasi interaktif endpoint REST API beserta pengujian langsung dengan sesi RBAC aktif."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={copySpecUrl}>
            {copiedSpec ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {copiedSpec ? "Tersalin" : "Copy Spec URL"}
          </Button>
          <a
            href="/api/docs/openapi.json"
            download="career-ops-openapi.json"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover"
          >
            <Download className="size-3.5" />
            openapi.json
          </a>
          <Button type="button" variant="outline" size="sm" onClick={loadSpec} disabled={loading}>
            <RefreshCw className="size-3.5" />
            Refresh
          </Button>
        </div>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div className="flex flex-col gap-3 rounded-md border border-border bg-surface p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari endpoint, path, tag, atau permission..."
            className="max-w-sm"
          />
          <select
            value={activeMethod}
            onChange={(e) => setActiveMethod(e.target.value as "ALL" | HttpMethod)}
            className="rounded-md border border-border bg-bg px-3 py-2 text-xs font-medium text-foreground"
          >
            <option value="ALL">Semua Method</option>
            <option value="get">GET</option>
            <option value="post">POST</option>
            <option value="put">PUT</option>
            <option value="patch">PATCH</option>
            <option value="delete">DELETE</option>
          </select>
          <span className="text-xs text-muted">{filtered.length} cocok</span>
          <div className="ml-auto flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setAllExpanded(true)}>
              Expand All
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setAllExpanded(false)}>
              Collapse All
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {tags.map((tag) => {
            const active = activeTag === tag;
            return (
              <button
                key={tag}
                type="button"
                onClick={() => setActiveTag(tag)}
                className={`rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? "border-brand/40 bg-brand-soft text-brand-text"
                    : "border-border bg-bg text-muted hover:bg-surface-hover hover:text-foreground"
                }`}
              >
                {tag === "ALL" ? "Semua Tag" : tag}
              </button>
            );
          })}
        </div>
      </div>

      {loading ? (
        <div className="rounded-md border border-border bg-surface p-6 text-sm text-muted">
          Memuat spesifikasi OpenAPI...
        </div>
      ) : grouped.length === 0 ? (
        <div className="rounded-md border border-border bg-surface p-6 text-sm text-muted">
          Tidak ada endpoint yang cocok dengan filter.
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {grouped.map(([tagName, items]) => {
            const tagMeta = spec?.tags?.find((t) => t.name === tagName);
            return (
              <section key={tagName} className="flex flex-col gap-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold uppercase tracking-wider text-foreground">{tagName}</h2>
                    <Badge variant="outline">{items.length}</Badge>
                  </div>
                  {tagMeta?.description && <p className="text-xs text-faint">{tagMeta.description}</p>}
                </div>

                <div className="flex flex-col gap-2">
                  {items.map((item) => {
                    const isOpen = Boolean(openKeys[item.key]);
                    const perm = item.op["x-permission"];
                    const exampleJson = item.op.requestBody?.content?.["application/json"]?.example
                      ? JSON.stringify(item.op.requestBody.content["application/json"].example, null, 2)
                      : "";
                    const currentBody = bodyDrafts[item.key] ?? exampleJson;
                    const res = execResults[item.key];
                    const busy = Boolean(execBusy[item.key]);

                    return (
                      <div key={item.key} className="overflow-hidden rounded-md border border-border bg-surface">
                        <button
                          type="button"
                          onClick={() => toggleKey(item.key)}
                          aria-expanded={isOpen}
                          className="flex w-full flex-wrap items-center gap-2.5 px-4 py-3 text-left transition-colors hover:bg-surface-hover"
                        >
                          <Badge tone={methodTone(item.method)} className="w-16 justify-center font-mono uppercase">
                            {item.method}
                          </Badge>
                          <span className="font-mono text-xs font-semibold text-foreground sm:text-sm">
                            {item.path}
                          </span>
                          <span className="text-xs text-muted">{item.op.summary}</span>
                          <div className="ml-auto flex items-center gap-2">
                            <span className="inline-flex items-center gap-1 rounded border border-border bg-bg px-2 py-0.5 font-mono text-[11px] text-faint">
                              <Shield className="size-3" />
                              {perm || "public"}
                            </span>
                            {isOpen ? (
                              <ChevronDown className="size-4 text-faint" />
                            ) : (
                              <ChevronRight className="size-4 text-faint" />
                            )}
                          </div>
                        </button>

                        {isOpen && (
                          <div className="flex flex-col gap-4 border-t border-border bg-bg/50 p-4">
                            <p className="text-xs leading-relaxed text-muted">{item.op.description}</p>

                            {item.op.parameters && item.op.parameters.length > 0 && (
                              <div className="flex flex-col gap-2">
                                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-faint">
                                  Parameters
                                </h3>
                                <div className="grid gap-2 sm:grid-cols-2">
                                  {item.op.parameters.map((param) => {
                                    const val = paramDrafts[item.key]?.[param.name] ?? param.example ?? "";
                                    return (
                                      <div key={param.name} className="flex flex-col gap-1 rounded-md border border-border bg-surface p-2.5">
                                        <div className="flex items-center gap-1.5 text-xs">
                                          <span className="font-mono font-semibold text-foreground">{param.name}</span>
                                          <Badge variant="outline">{param.in}</Badge>
                                          <span className="font-mono text-[11px] text-faint">{param.schema.type}</span>
                                          {param.required && <Badge tone="warn">required</Badge>}
                                        </div>
                                        <p className="text-[11px] text-faint">{param.description}</p>
                                        <Input
                                          type="text"
                                          value={val}
                                          onChange={(e) =>
                                            setParamDrafts((prev) => ({
                                              ...prev,
                                              [item.key]: { ...(prev[item.key] || {}), [param.name]: e.target.value },
                                            }))
                                          }
                                          placeholder={param.example || `Nilai ${param.name}`}
                                          className="mt-1 h-8 font-mono text-xs"
                                        />
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {(item.method === "post" || item.method === "put" || item.method === "patch") && (
                              <div className="flex flex-col gap-1.5">
                                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-faint">
                                  Request Body (application/json)
                                </h3>
                                <textarea
                                  rows={Math.min(10, Math.max(3, (currentBody || "{}").split("\n").length + 1))}
                                  value={currentBody}
                                  onChange={(e) =>
                                    setBodyDrafts((prev) => ({ ...prev, [item.key]: e.target.value }))
                                  }
                                  placeholder='{"key": "value"}'
                                  className="w-full rounded-md border border-border bg-surface p-3 font-mono text-xs text-foreground outline-none focus:border-brand/50"
                                />
                              </div>
                            )}

                            <div className="flex flex-wrap items-center gap-3">
                              <Button
                                type="button"
                                size="sm"
                                disabled={busy}
                                onClick={() => executeEndpoint(item)}
                              >
                                <Play className="size-3.5" />
                                {busy ? "Menjalankan..." : "Try it out"}
                              </Button>
                              <span className="font-mono text-[11px] text-faint">
                                {item.method.toUpperCase()} {buildRequestUrl(item.path, item.op.parameters, paramDrafts[item.key] || {})}
                              </span>
                            </div>

                            {res && (
                              <div className="flex flex-col gap-2 rounded-md border border-border bg-surface p-3">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-[11px] font-semibold uppercase tracking-wider text-faint">
                                    Response
                                  </span>
                                  <Badge tone={res.status >= 500 || res.status === 0 ? "bad" : res.status >= 400 ? "warn" : "good"}>
                                    HTTP {res.status || "ERR"}
                                  </Badge>
                                  <span className="font-mono text-[11px] text-faint">{res.ms} ms</span>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await navigator.clipboard.writeText(res.body);
                                      setCopiedResp((prev) => ({ ...prev, [item.key]: true }));
                                      setTimeout(() => setCopiedResp((prev) => ({ ...prev, [item.key]: false })), 1500);
                                    }}
                                    className="ml-auto inline-flex items-center gap-1 rounded border border-border px-2 py-0.5 text-[11px] text-muted hover:bg-surface-hover hover:text-foreground"
                                  >
                                    {copiedResp[item.key] ? <Check className="size-3" /> : <Copy className="size-3" />}
                                    {copiedResp[item.key] ? "Tersalin" : "Copy"}
                                  </button>
                                </div>
                                <pre className="max-h-80 overflow-auto rounded border border-border bg-[var(--pre-bg)] p-3 font-mono text-xs text-foreground">
                                  {res.body}
                                </pre>
                              </div>
                            )}

                            <div className="flex flex-col gap-1.5">
                              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-faint">
                                Responses
                              </h3>
                              <div className="flex flex-wrap gap-1.5">
                                {Object.entries(item.op.responses).map(([code, info]) => (
                                  <span
                                    key={code}
                                    className="inline-flex items-center gap-1.5 rounded border border-border bg-surface px-2 py-1 text-[11px]"
                                  >
                                    <span className="font-mono font-semibold text-foreground">{code}</span>
                                    <span className="text-faint">{info.description}</span>
                                  </span>
                                ))}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
