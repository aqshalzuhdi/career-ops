"use client";

import { formatDateTimeDisplay } from "@/lib/datetime-format";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Copy, Check, Download, KeyRound, Play, RefreshCw, Shield } from "@/components/icons";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { HttpMethod, OpenApiBodyField, OpenApiOperation, OpenApiParam, OpenApiResponseSpec } from "@/lib/openapi-spec";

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

function responseTone(code: string): "good" | "warn" | "bad" | "info" {
  if (code.startsWith("2")) return "good";
  if (code.startsWith("5")) return "bad";
  if (code.startsWith("4")) return "warn";
  return "info";
}

function buildRequestUrl(
  path: string,
  params: OpenApiParam[] | undefined,
  values: Record<string, string>,
  globalToken: string,
): string {
  let finalPath = path;
  const query = new URLSearchParams();
  for (const p of params || []) {
    const rawDraft = values[p.name];
    const defaultVal = p.schema.default !== undefined ? String(p.schema.default) : "";
    let val = (rawDraft !== undefined ? rawDraft : defaultVal).trim();
    if (p.name === "token" && !val && globalToken.trim()) {
      val = globalToken.trim();
    }
    if (p.in === "path") {
      finalPath = finalPath.replace(`{${p.name}}`, encodeURIComponent(val || p.example || "1"));
    } else if (p.in === "query" && val) {
      query.set(p.name, val);
    }
  }
  const qs = query.toString();
  return qs ? `${finalPath}?${qs}` : finalPath;
}

function hasExplicitToken(
  params: OpenApiParam[] | undefined,
  values: Record<string, string>,
  rawBody: string,
  globalToken: string,
): boolean {
  if (globalToken.trim()) return true;
  if ((values.token || "").trim()) return true;
  if (rawBody.trim()) {
    try {
      const parsed = JSON.parse(rawBody) as Record<string, unknown>;
      if (typeof parsed?.token === "string" && parsed.token.trim()) return true;
    } catch {
    }
  }
  return false;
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
  const [globalToken, setGlobalToken] = useState("");

  const [paramDrafts, setParamDrafts] = useState<Record<string, Record<string, string>>>({});
  const [bodyDrafts, setBodyDrafts] = useState<Record<string, string>>({});
  const [execBusy, setExecBusy] = useState<Record<string, boolean>>({});
  const [execResults, setExecResults] = useState<Record<string, ExecResult>>({});
  const [copiedResp, setCopiedResp] = useState<Record<string, boolean>>({});
  const [selectedRespTab, setSelectedRespTab] = useState<Record<string, string>>({});
  const [copiedExample, setCopiedExample] = useState<Record<string, boolean>>({});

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
    list.sort((a, b) => (a === "Deprecated" ? -1 : b === "Deprecated" ? 1 : 0));
    return ["ALL", ...list];
  }, [spec, endpoints]);

  useEffect(() => {
    if (activeTag !== "ALL" && !tags.includes(activeTag)) {
      setActiveTag("ALL");
    }
  }, [activeTag, tags]);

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
    return Array.from(map.entries()).sort(([a], [b]) =>
      a === "Deprecated" ? -1 : b === "Deprecated" ? 1 : 0,
    );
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
      const targetUrl = buildRequestUrl(item.path, item.op.parameters, paramDrafts[item.key] || {}, globalToken);
      const defaultBody = item.op.requestBody?.content?.["application/json"]?.example
        ? JSON.stringify(item.op.requestBody.content["application/json"].example, null, 2)
        : "";
      const rawBody = bodyDrafts[item.key] ?? defaultBody;
      const useTokenAuth = hasExplicitToken(item.op.parameters, paramDrafts[item.key] || {}, rawBody, globalToken);

      const reqHeaders: Record<string, string> = {};
      for (const param of item.op.parameters || []) {
        if (String(param.in).toLowerCase() === "header") {
          const defaultVal = param.schema?.default !== undefined ? String(param.schema.default) : "";
          const val = (paramDrafts[item.key]?.[param.name] ?? defaultVal).trim();
          if (val) reqHeaders[param.name] = val;
        }
      }
      const hasAuthHeader = Object.keys(reqHeaders).some((k) => k.toLowerCase() === "authorization");

      const init: RequestInit = {
        method: item.method.toUpperCase(),
        credentials: useTokenAuth || hasAuthHeader ? "omit" : "include",
        ...(Object.keys(reqHeaders).length > 0 ? { headers: reqHeaders } : {}),
      };

      if (item.method === "post" || item.method === "put" || item.method === "patch" || (item.method === "delete" && rawBody.trim())) {
        let finalBody = rawBody;
        if (globalToken.trim() && finalBody.trim()) {
          try {
            const parsed = JSON.parse(finalBody) as Record<string, unknown>;
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && !String(parsed.token || "").trim()) {
              parsed.token = globalToken.trim();
              finalBody = JSON.stringify(parsed, null, 2);
            }
          } catch {
          }
        }
        if (finalBody.trim()) {
          init.headers = { ...reqHeaders, "Content-Type": "application/json" };
          init.body = finalBody;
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
            {spec?.info.description || "Dokumentasi interaktif endpoint REST API beserta pengujian langsung dengan API Token atau sesi RBAC aktif."}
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
          <div className="flex w-full min-w-0 flex-1 items-center gap-2 sm:min-w-[260px] rounded-md border border-border bg-bg px-3 py-1.5">
            <KeyRound className="size-3.5 shrink-0 text-faint" />
            <input
              type="text"
              value={globalToken}
              onChange={(e) => setGlobalToken(e.target.value)}
              placeholder='API Token global (cops_tok_...) untuk uji ACL menu API & Token'
              className="w-full bg-transparent font-mono text-xs text-foreground outline-none placeholder:text-faint"
            />
            {globalToken && (
              <button
                type="button"
                onClick={() => setGlobalToken("")}
                className="text-[11px] text-faint hover:text-foreground"
              >
                Reset
              </button>
            )}
          </div>
          <Badge tone={globalToken.trim() ? "good" : "info"}>
            {globalToken.trim() ? "Auth: API Token (cookie diabaikan)" : "Auth: Sesi Aktif (cops_sid)"}
          </Badge>
          {Boolean(spec?.paths?.["/api/tokens"]?.get) && (
            <a
              href="/api-tokens"
              className="rounded border border-border bg-bg px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover"
            >
              Kelola di API & Token
            </a>
          )}
        </div>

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
                    const bodyProps = item.op.requestBody?.content?.["application/json"]?.schema?.properties || {};
                    const bodyPropEntries = Object.entries(bodyProps) as Array<[string, OpenApiBodyField]>;
                    const res = execResults[item.key];
                    const busy = Boolean(execBusy[item.key]);
                    const respEntries = Object.entries(item.op.responses) as Array<[string, OpenApiResponseSpec]>;
                    const activeRespCode = selectedRespTab[item.key] && item.op.responses[selectedRespTab[item.key]]
                      ? selectedRespTab[item.key]
                      : respEntries[0]?.[0] || "200";
                    const activeResp = item.op.responses[activeRespCode];
                    const firstRespContent = activeResp?.content
                      ? activeResp.content["application/json"] || Object.values(activeResp.content)[0]
                      : undefined;
                    const activeRespExample = firstRespContent?.example;
                    const activeRespExampleText = activeRespExample !== undefined
                      ? typeof activeRespExample === "string"
                        ? activeRespExample
                        : JSON.stringify(activeRespExample, null, 2)
                      : "";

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
                          <span
                            className={`font-mono text-xs font-semibold sm:text-sm ${
                              item.op.deprecated ? "text-muted line-through" : "text-foreground"
                            }`}
                          >
                            {item.path}
                          </span>
                          {item.op.deprecated && (
                            <Badge tone="warn" className="text-[10px] uppercase tracking-wider">
                              Deprecated
                            </Badge>
                          )}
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
                            {item.op.deprecated && (
                              <div className="rounded-md border border-warning-border bg-warning-soft/50 px-3 py-2 text-xs text-foreground">
                                <div className="font-semibold text-warning">
                                  Endpoint Deprecated{item.op["x-original-tag"] ? ` (Grup asli: ${item.op["x-original-tag"]})` : ""}
                                </div>
                                <div className="mt-0.5 text-muted">
                                  {item.op["x-deprecation-message"] || "Endpoint ini akan segera dihentikan. Segera lakukan migrasi ke endpoint pengganti."}
                                </div>
                                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
                                  {item.op["x-sunset-at"] && (
                                    <span>
                                      Sunset:{" "}
                                      <strong className="text-foreground">
                                        {formatDateTimeDisplay(item.op["x-sunset-at"], { showTzLabel: true })}
                                      </strong>
                                    </span>
                                  )}
                                  {item.op["x-successor-path"] && (
                                    <span>
                                      Pengganti:{" "}
                                      <code className="rounded bg-surface px-1 py-0.5 font-mono text-foreground">
                                        {item.op["x-successor-path"]}
                                      </code>
                                    </span>
                                  )}
                                </div>
                              </div>
                            )}
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <p className="max-w-3xl text-xs leading-relaxed text-muted">{item.op.description}</p>
                              <div className="flex flex-wrap items-center gap-1.5 rounded border border-border bg-surface px-2.5 py-1.5 text-[11px]">
                                <Shield className="size-3 text-faint" />
                                <span className="text-faint">Token ACL / RBAC:</span>
                                <span className="font-mono font-semibold text-foreground">{perm || "public (tanpa login)"}</span>
                              </div>
                            </div>

                            {item.op.parameters && item.op.parameters.length > 0 && (
                              <div className="flex flex-col gap-2">
                                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-faint">
                                  Header, Query & Path Parameters
                                </h3>
                                <div className="grid gap-2 sm:grid-cols-2">
                                  {item.op.parameters.map((param) => {
                                    const defaultVal = param.schema.default !== undefined ? String(param.schema.default) : "";
                                    const val = paramDrafts[item.key]?.[param.name] ?? defaultVal;
                                    const displayVal = param.name === "token" && !val && globalToken.trim() ? globalToken.trim() : val;
                                    return (
                                      <div key={param.name} className="flex flex-col gap-1 rounded-md border border-border bg-surface p-2.5">
                                        <div className="flex items-center gap-1.5 text-xs">
                                          <span className="font-mono font-semibold text-foreground">{param.name}</span>
                                          <Badge variant="outline">{param.in}</Badge>
                                          <span className="font-mono text-[11px] text-faint">{param.schema.type}</span>
                                          {param.required && <Badge tone="warn">required</Badge>}
                                        </div>
                                        <p className="text-[11px] leading-relaxed text-faint">{param.description}</p>
                                        <Input
                                          type="text"
                                          value={displayVal}
                                          onChange={(e) =>
                                            setParamDrafts((prev) => ({
                                              ...prev,
                                              [item.key]: { ...(prev[item.key] || {}), [param.name]: e.target.value },
                                            }))
                                          }
                                          placeholder={param.name === "token" ? "cops_tok_..." : (param.example || `Nilai ${param.name}`)}
                                          className="mt-1 h-8 font-mono text-xs"
                                        />
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {(item.method === "post" || item.method === "put" || item.method === "patch" || Boolean(item.op.requestBody)) && (
                              <div className="flex flex-col gap-2">
                                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-faint">
                                  Request Body (application/json)
                                </h3>

                                {bodyPropEntries.length > 0 && (
                                  <div className="overflow-hidden rounded-md border border-border bg-surface">
                                    <div className="divide-y divide-border">
                                      {bodyPropEntries.map(([fieldName, meta]) => (
                                        <div key={fieldName} className="flex flex-col gap-1 px-3 py-2 text-xs sm:flex-row sm:items-baseline sm:gap-3">
                                          <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:min-w-[190px] sm:shrink-0">
                                            <span className="font-mono font-semibold text-foreground">{fieldName}</span>
                                            <span className="font-mono text-[11px] text-faint">{meta.type}</span>
                                            {meta.required ? (
                                              <Badge tone="warn">required</Badge>
                                            ) : (
                                              <Badge variant="outline">optional</Badge>
                                            )}
                                          </div>
                                          <p className="text-[11px] leading-relaxed text-muted">{meta.description}</p>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}

                                <textarea
                                  rows={Math.min(12, Math.max(3, (currentBody || "{}").split("\n").length + 1))}
                                  value={currentBody}
                                  onChange={(e) =>
                                    setBodyDrafts((prev) => ({ ...prev, [item.key]: e.target.value }))
                                  }
                                  placeholder='{"token": "", "key": "value"}'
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
                                {item.method.toUpperCase()} {buildRequestUrl(item.path, item.op.parameters, paramDrafts[item.key] || {}, globalToken)}
                              </span>
                            </div>

                            {res && (
                              <div className="flex flex-col gap-2 rounded-md border border-border bg-surface p-3">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-[11px] font-semibold uppercase tracking-wider text-faint">
                                    Live Response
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

                            <div className="flex flex-col gap-2">
                              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-faint">
                                Contoh Response (Sukses & Error)
                              </h3>
                              <div className="flex flex-wrap gap-1.5">
                                {respEntries.map(([code]) => {
                                  const selected = code === activeRespCode;
                                  return (
                                    <button
                                      key={code}
                                      type="button"
                                      onClick={() => setSelectedRespTab((prev) => ({ ...prev, [item.key]: code }))}
                                      className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-xs font-semibold transition-colors ${
                                        selected
                                          ? "border-brand/50 bg-brand-soft text-brand-text"
                                          : "border-border bg-surface text-muted hover:bg-surface-hover hover:text-foreground"
                                      }`}
                                    >
                                      <Badge tone={responseTone(code)}>{code}</Badge>
                                    </button>
                                  );
                                })}
                              </div>

                              {activeResp && (
                                <div className="flex flex-col gap-2 rounded-md border border-border bg-surface p-3">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 text-xs">
                                      <Badge tone={responseTone(activeRespCode)}>HTTP {activeRespCode}</Badge>
                                      <span className="text-muted">{activeResp.description}</span>
                                    </div>
                                    {activeRespExampleText && (
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          await navigator.clipboard.writeText(activeRespExampleText);
                                          setCopiedExample((prev) => ({ ...prev, [item.key]: true }));
                                          setTimeout(() => setCopiedExample((prev) => ({ ...prev, [item.key]: false })), 1500);
                                        }}
                                        className="inline-flex items-center gap-1 rounded border border-border px-2 py-0.5 text-[11px] text-muted hover:bg-surface-hover hover:text-foreground"
                                      >
                                        {copiedExample[item.key] ? <Check className="size-3" /> : <Copy className="size-3" />}
                                        {copiedExample[item.key] ? "Tersalin" : "Copy"}
                                      </button>
                                    )}
                                  </div>
                                  {activeRespExampleText && (
                                    <pre className="max-h-72 overflow-auto rounded border border-border bg-[var(--pre-bg)] p-3 font-mono text-xs text-foreground">
                                      {activeRespExampleText}
                                    </pre>
                                  )}
                                </div>
                              )}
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
