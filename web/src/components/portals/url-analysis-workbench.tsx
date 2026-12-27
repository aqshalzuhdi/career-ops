"use client";

import { useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  FlaskConical,
  Globe,
  Layers,
  Loader2,
  ShieldAlert,
  Sparkles,
  X,
} from "@/components/icons";

type CandidateContainer = {
  suggestedSelector: string;
  matchCount: number;
  candidateLinkCount: number;
  sampleText: string;
  confidence: number;
  confidenceLabel?: string;
};

type CandidateField = {
  key: string;
  label: string;
  selector: string;
  dataType: string;
  sampleValues: string[];
  matchCount: number;
  confidence: number;
  suggestedTarget?: string;
};

type ActionCandidate = {
  actionId: string;
  kind: string;
  category: string;
  label: string;
  href?: string;
  sameOrigin?: boolean;
  classification: "safe_navigation" | "safe_disclosure" | "requires_review" | "blocked";
  reason?: string;
  confidence: number;
};

type AnalysisReport = {
  analysisId: string;
  status: string;
  page: {
    requestedUrl: string;
    url: string;
    title: string;
    metaDescription?: string;
    canonicalUrl?: string;
    lang?: string;
    httpStatus: number;
    engine: string;
    renderDurationMs: number;
    pageType: string;
    confidence: number;
    evidence?: string[];
    accessStatus: string;
  };
  candidateContainers: CandidateContainer[];
  candidateFields: CandidateField[];
  actions: ActionCandidate[];
  warnings: string[];
  httpJsonMeta?: {
    request: Record<string, unknown>;
    response_unwrap: Record<string, unknown>;
    segmentCount: number;
    detectedKeys: string[];
  };
};

type PageNode = {
  pageId: string;
  url: string;
  title: string;
  pageType: string;
  confidence: number;
  fromLabel?: string;
  report: AnalysisReport;
};

function formatJsonTemplate(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  const tokenPage = "99999901";
  const tokenSize = "99999902";
  const masked = s
    .replace(/\{\{\s*page\s*\}\}/gi, tokenPage)
    .replace(/\{\{\s*pageSize\s*\}\}/gi, tokenSize);
  const parsed = JSON.parse(masked);
  return JSON.stringify(parsed, null, 2)
    .replace(/99999901/g, "{{page}}")
    .replace(/99999902/g, "{{pageSize}}");
}

export function UrlAnalysisWorkbench({
  initialUrl = "",
  onClose,
  onUseDraft,
}: {
  initialUrl?: string;
  onClose: () => void;
  onUseDraft?: (draft: { url: string; title: string; extraction: Record<string, unknown> }) => void;
}) {
  const [urlInput, setUrlInput] = useState(initialUrl);
  const [engine, setEngine] = useState<"auto" | "http" | "playwright" | "http_json">("auto");
  const [reqMethod, setReqMethod] = useState<"GET" | "POST">("POST");
  const [reqPageSize, setReqPageSize] = useState<number>(20);
  const [reqBodyTemplate, setReqBodyTemplate] = useState<string>("");
  const [reqHeadersText, setReqHeadersText] = useState<string>("");
  const [unwrapRootPath, setUnwrapRootPath] = useState<string>("");
  const [unwrapDelimiter, setUnwrapDelimiter] = useState<string>("");
  const [unwrapSegIndex, setUnwrapSegIndex] = useState<string>("");
  const [unwrapItemsPath, setUnwrapItemsPath] = useState<string>("");
  const [unwrapMaxDepth, setUnwrapMaxDepth] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nodes, setNodes] = useState<PageNode[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [actionFilter, setActionFilter] = useState<"all" | "safe" | "blocked">("all");
  const [selectedContainer, setSelectedContainer] = useState<string>("");
  const [selectedFields, setSelectedFields] = useState<string[]>([]);
  const [draftLoading, setDraftLoading] = useState(false);

  const activeNode = nodes.find((n) => n.pageId === activeId) || nodes[nodes.length - 1] || null;
  const report = activeNode?.report || null;

  async function runAnalyze(targetUrl: string, fromLabel?: string) {
    const clean = targetUrl.trim();
    if (!clean) {
      setError("Masukkan URL halaman karier terlebih dahulu.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/portals/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          startUrl: clean,
          engine,
          ...(engine === "http_json"
            ? {
                request: {
                  method: reqMethod,
                  url: clean,
                  page_size: Math.max(1, Math.min(200, Number(reqPageSize) || 20)),
                  body_template: reqBodyTemplate,
                  headers: (() => {
                    if (!reqHeadersText.trim()) return {};
                    try {
                      const p = JSON.parse(reqHeadersText);
                      return p && typeof p === "object" && !Array.isArray(p) ? p : {};
                    } catch {
                      return {};
                    }
                  })(),
                },
                response_unwrap: {
                  root_path: unwrapRootPath.trim(),
                  split_delimiter: unwrapDelimiter,
                  ...(unwrapSegIndex.trim() !== "" && Number.isInteger(Number(unwrapSegIndex))
                    ? { segment_index: Number(unwrapSegIndex) }
                    : {}),
                  items_path: unwrapItemsPath.trim(),
                  ...(unwrapMaxDepth.trim() !== "" && Number.isFinite(Number(unwrapMaxDepth)) && Number(unwrapMaxDepth) > 0
                    ? { max_depth: Math.floor(Number(unwrapMaxDepth)) }
                    : {}),
                },
              }
            : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const r = data as AnalysisReport;
      const node: PageNode = {
        pageId: r.analysisId,
        url: r.page.url,
        title: r.page.title || r.page.url,
        pageType: r.page.pageType,
        confidence: r.page.confidence,
        fromLabel,
        report: r,
      };
      setNodes((prev) => {
        const exists = prev.find((n) => n.url === node.url);
        if (exists) {
          setActiveId(exists.pageId);
          return prev;
        }
        return [...prev.slice(-9), node];
      });
      setActiveId(node.pageId);
      setSelectedContainer(r.candidateContainers[0]?.suggestedSelector || "");
      setSelectedFields(r.candidateFields.map((f) => f.key));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menganalisis URL.");
    } finally {
      setLoading(false);
    }
  }

  async function handleBuildDraft() {
    if (!report || !onUseDraft) return;
    if (report.page.engine === "http_json" && report.httpJsonMeta) {
      const fieldsMap: Record<string, Record<string, unknown>> = {};
      const chosen = report.candidateFields.filter((f) => selectedFields.includes(f.key));
      for (const f of chosen) {
        fieldsMap[f.key.replace(/[^a-zA-Z0-9_]/g, "_")] = {
          label: f.label,
          selector: f.selector,
          strategy: f.dataType === "html_to_text" ? "html_to_text" : "text",
          type: f.suggestedTarget === "url" ? "url" : "string",
          target: f.suggestedTarget || "custom",
          required: f.suggestedTarget === "title" || f.suggestedTarget === "url",
          transform: f.suggestedTarget === "url" ? ["resolve_url"] : ["trim", "normalize_whitespace"],
        };
      }
      onUseDraft({
        url: report.page.url,
        title: report.page.title,
        extraction: {
          version: 1,
          mode: "schema",
          engine: "http_json",
          request: report.httpJsonMeta.request,
          response_unwrap: report.httpJsonMeta.response_unwrap,
          listing: {
            url: report.page.url,
            item_selector: "",
            sub_item_selector: "",
            fields: fieldsMap,
          },
          detail: { enabled: false, max_pages: 30, fields: {} },
          pagination: { strategy: "none", selector: "", max_pages: 20 },
          limits: { max_records: 200, max_detail_pages: 0, request_delay_ms: 1500, timeout_ms: 25000, concurrency: 1 },
        },
      });
      return;
    }
    setDraftLoading(true);
    setError(null);
    try {
      const navigationEdges = nodes
        .slice(1)
        .map((n, i) => ({
          fromPageId: nodes[i].pageId,
          toPageId: n.pageId,
          actionKind: "link",
          actionLabel: n.fromLabel || "",
        }));
      const res = await fetch("/api/portals/schema-draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          report,
          navigationEdges,
          selectedContainerSelector: selectedContainer || report.candidateContainers[0]?.suggestedSelector,
          selectedFieldKeys: selectedFields.length > 0 ? selectedFields : report.candidateFields.map((f) => f.key),
          engine,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      onUseDraft({
        url: report.page.url,
        title: report.page.title,
        extraction: (data.schema || {}) as Record<string, unknown>,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal membuat schema draft.");
    } finally {
      setDraftLoading(false);
    }
  }

  const filteredActions = (report?.actions || []).filter((a) => {
    if (actionFilter === "safe") return a.classification === "safe_navigation" || a.classification === "safe_disclosure";
    if (actionFilter === "blocked") return a.classification === "blocked";
    return true;
  });

  function badgeClass(cls: string) {
    if (cls === "safe_navigation" || cls === "accessible" || cls === "listing") {
      return "border-success-border bg-success-soft text-success";
    }
    if (cls === "safe_disclosure" || cls === "requires_review" || cls === "landing" || cls === "detail") {
      return "border-warning-border bg-warning-soft text-warning";
    }
    if (cls === "blocked" || cls === "challenge_detected" || cls === "access_denied") {
      return "border-destructive-border bg-destructive-soft text-destructive";
    }
    return "border-border bg-surface-hover text-muted";
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="url-analyzer-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-lg border border-border bg-surface shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2 min-w-0">
            <Globe className="size-4 shrink-0 text-brand-text" />
            <h2 id="url-analyzer-title" className="truncate text-sm font-semibold text-foreground sm:text-base">
              Analyze URL &amp; Interactive Page Explorer
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close analyzer"
            className="rounded-md p-1.5 text-muted hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* URL bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runAnalyze(urlInput);
          }}
          className="flex flex-wrap items-center gap-2 border-b border-border bg-background px-4 py-3 sm:px-5"
        >
          <input
            type="url"
            required
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://example.com/careers"
            aria-label="Start URL to analyze"
            className="min-w-[220px] flex-1 rounded-md border border-border bg-surface px-3 py-1.5 font-mono text-xs text-foreground outline-none focus:border-brand"
          />
          <select
            value={engine}
            onChange={(e) => setEngine(e.target.value as "auto" | "http" | "playwright" | "http_json")}
            aria-label="Extraction engine"
            className="rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-brand"
          >
            <option value="auto">Auto</option>
            <option value="http">HTTP</option>
            <option value="playwright">Playwright</option>
            <option value="http_json">HTTP JSON (GET/POST)</option>
          </select>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-md bg-brand px-3.5 py-1.5 text-xs font-medium text-brand-foreground transition-colors hover:bg-brand-hover disabled:opacity-50"
          >
            {loading ? <Loader2 className="size-3.5 animate-spin" /> : <FlaskConical className="size-3.5" />}
            {loading ? "Analyzing..." : "Analyze URL"}
          </button>
          {engine === "http_json" && (
            <div className="mt-2 w-full space-y-2 rounded-md border border-border bg-surface p-3 text-xs">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
                <select
                  value={reqMethod}
                  onChange={(e) => setReqMethod(e.target.value === "GET" ? "GET" : "POST")}
                  className="rounded-md border border-border bg-background px-2 py-1.5 text-foreground"
                >
                  <option value="POST">POST</option>
                  <option value="GET">GET</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={reqPageSize}
                  onChange={(e) => setReqPageSize(Number(e.target.value) || 20)}
                  placeholder="Page Size"
                  className="rounded-md border border-border bg-background px-2 py-1.5 text-foreground"
                />
                <input
                  type="text"
                  value={unwrapRootPath}
                  onChange={(e) => setUnwrapRootPath(e.target.value)}
                  placeholder="Root Path (e.g. d)"
                  className="rounded-md border border-border bg-background px-2 py-1.5 font-mono text-foreground"
                />
                <input
                  type="text"
                  value={unwrapDelimiter}
                  onChange={(e) => setUnwrapDelimiter(e.target.value)}
                  placeholder="Split Delimiter (e.g. [space2])"
                  className="rounded-md border border-border bg-background px-2 py-1.5 font-mono text-foreground"
                />
                <input
                  type="text"
                  value={unwrapItemsPath}
                  onChange={(e) => setUnwrapItemsPath(e.target.value)}
                  placeholder="Items Path (auto / ListJob)"
                  className="rounded-md border border-border bg-background px-2 py-1.5 font-mono text-foreground"
                />
                <input
                  type="number"
                  min={0}
                  max={12}
                  value={unwrapMaxDepth}
                  onChange={(e) => setUnwrapMaxDepth(e.target.value)}
                  placeholder="Max Depth (Auto)"
                  title="Kosongkan atau 0 untuk baca semua level nested sampai akhir"
                  className="rounded-md border border-border bg-background px-2 py-1.5 font-mono text-foreground"
                />
              </div>
              {reqMethod === "POST" && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-muted">
                      Body JSON Template (<code>{"{{page}}"}</code> &amp; <code>{"{{pageSize}}"}</code>)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          setReqBodyTemplate(formatJsonTemplate(reqBodyTemplate));
                          setError(null);
                        } catch {
                          setError("Body JSON tidak valid — tidak bisa diformat.");
                        }
                      }}
                      className="rounded border border-border bg-background px-2 py-0.5 text-[10px] font-medium text-foreground hover:bg-surface-hover"
                    >
                      Format JSON
                    </button>
                  </div>
                  <textarea
                    rows={6}
                    value={reqBodyTemplate}
                    onChange={(e) => setReqBodyTemplate(e.target.value)}
                    placeholder={'{\n  "advFilter": {\n    "NeedJobList": "Y",\n    "pageNumber": {{page}},\n    "PageSize": {{pageSize}}\n  }\n}'}
                    className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-[11px] text-foreground"
                  />
                </div>
              )}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  type="text"
                  value={unwrapSegIndex}
                  onChange={(e) => setUnwrapSegIndex(e.target.value)}
                  placeholder="Segment Index (blank = auto)"
                  className="rounded-md border border-border bg-background px-2 py-1.5 font-mono text-foreground"
                />
                <textarea
                  rows={1}
                  value={reqHeadersText}
                  onChange={(e) => setReqHeadersText(e.target.value)}
                  placeholder={'Headers JSON (optional, e.g. {"Referer":"..."})'}
                  className="sm:col-span-2 rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-[11px] text-foreground"
                />
              </div>
            </div>
          )}
        </form>

        {error && (
          <div role="alert" className="mx-4 mt-3 flex items-center gap-2 rounded-md border border-destructive-border bg-destructive-soft px-3 py-2 text-xs text-destructive sm:mx-5">
            <AlertCircle className="size-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {!report && !loading ? (
            <div className="rounded-md border border-dashed border-border p-10 text-center text-xs text-muted">
              <Globe className="mx-auto mb-2 size-7 text-faint" />
              <p className="font-medium text-foreground">Analisis halaman sebelum menulis selector</p>
              <p className="mt-1">Masukkan URL halaman karier lalu klik <strong>Analyze URL</strong> untuk melihat metadata, struktur berulang, kandidat field, dan daftar link/button yang aman dieksplorasi.</p>
            </div>
          ) : report ? (
            <div className="grid gap-4 lg:grid-cols-12">
              {/* Left: Page Map */}
              <div className="space-y-2 lg:col-span-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <Layers className="size-3.5 text-brand-text" />
                  Page Map ({nodes.length})
                </div>
                <div className="space-y-1.5">
                  {nodes.map((n, idx) => {
                    const isActive = n.pageId === activeNode?.pageId;
                    return (
                      <button
                        key={n.pageId}
                        type="button"
                        onClick={() => setActiveId(n.pageId)}
                        className={`w-full rounded-md border p-2 text-left text-[11px] transition-colors ${
                          isActive ? "border-brand bg-brand-soft/60" : "border-border bg-background hover:bg-surface-hover"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate font-medium text-foreground">
                            {idx + 1}. {n.title || "Untitled"}
                          </span>
                          <span className={`shrink-0 rounded border px-1 py-0.5 text-[9px] uppercase ${badgeClass(n.pageType)}`}>
                            {n.pageType}
                          </span>
                        </div>
                        {n.fromLabel && (
                          <div className="mt-0.5 truncate text-[10px] text-faint">via: {n.fromLabel}</div>
                        )}
                        <div className="mt-0.5 truncate font-mono text-[10px] text-muted">{n.url}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Center: Structure & Candidates */}
              <div className="space-y-4 lg:col-span-5">
                <div className="rounded-md border border-border bg-background p-3 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">{report.page.title || "(No title)"}</span>
                    <div className="flex items-center gap-1.5">
                      <span className={`rounded border px-1.5 py-0.5 text-[10px] font-medium uppercase ${badgeClass(report.page.pageType)}`}>
                        {report.page.pageType} ({Math.round(report.page.confidence * 100)}%)
                      </span>
                      <span className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${badgeClass(report.page.accessStatus)}`}>
                        {report.page.accessStatus}
                      </span>
                    </div>
                  </div>
                  <div className="truncate font-mono text-[10px] text-faint">{report.page.url}</div>
                  <div className="flex flex-wrap gap-3 text-[11px] text-muted">
                    <span>HTTP {report.page.httpStatus}</span>
                    <span>Engine: {report.page.engine}</span>
                    <span>{report.page.renderDurationMs} ms</span>
                    {report.page.lang && <span>Lang: {report.page.lang}</span>}
                  </div>
                  {report.warnings.length > 0 && (
                    <div className="space-y-1 rounded border border-warning-border bg-warning-soft p-2 text-[11px] text-warning">
                      {report.warnings.map((w, i) => (
                        <div key={i} className="flex items-start gap-1.5">
                          <ShieldAlert className="mt-0.5 size-3 shrink-0" />
                          <span>{w}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Repeated Containers */}
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-foreground">
                    Repeated Content Regions ({report.candidateContainers.length})
                  </h3>
                  {report.candidateContainers.length === 0 ? (
                    <p className="rounded-md border border-dashed border-border p-3 text-[11px] text-muted">
                      Belum ada container berulang terdeteksi di HTML awal. Coba eksplorasi link menuju halaman listing.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {report.candidateContainers.map((c, i) => {
                        const checked = (selectedContainer || report.candidateContainers[0]?.suggestedSelector) === c.suggestedSelector;
                        return (
                        <label key={i} className={`block cursor-pointer rounded-md border p-2.5 text-[11px] transition-colors ${checked ? "border-brand bg-brand-soft/40" : "border-border bg-background hover:bg-surface-hover"}`}>
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex min-w-0 items-center gap-1.5">
                              <input type="radio" name="selected-container" checked={checked} onChange={() => setSelectedContainer(c.suggestedSelector)} className="accent-brand" />
                              <code className="truncate font-mono font-medium text-brand-text">{c.suggestedSelector}</code>
                            </span>
                            <span className="shrink-0 text-muted">
                              {c.matchCount} match · {Math.round(c.confidence * 100)}%
                            </span>
                          </div>
                          {c.sampleText && <p className="mt-1 truncate text-muted">{c.sampleText}</p>}
                        </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Candidate Fields */}
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-foreground">
                    Candidate Fields ({report.candidateFields.length})
                  </h3>
                  {report.candidateFields.length === 0 ? (
                    <p className="rounded-md border border-dashed border-border p-3 text-[11px] text-muted">
                      Belum ada kandidat field terdeteksi.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {report.candidateFields.map((f) => {
                        const checked = selectedFields.includes(f.key);
                        return (
                        <label key={f.key} className={`block cursor-pointer rounded-md border p-2.5 text-[11px] transition-colors ${checked ? "border-brand/60 bg-brand-soft/30" : "border-border bg-background hover:bg-surface-hover"}`}>
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 font-medium text-foreground">
                              <input type="checkbox" checked={checked} onChange={() => setSelectedFields((prev) => checked ? prev.filter((k) => k !== f.key) : [...prev, f.key])} className="accent-brand" />
                              {f.label}
                            </span>
                            <span className="rounded border border-border bg-surface-hover px-1.5 py-0.5 font-mono text-[10px] text-muted">
                              {f.suggestedTarget || "custom"}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate font-mono text-[10px] text-faint">{f.selector}</div>
                          {f.sampleValues[0] && (
                            <div className="mt-1 truncate text-muted">{f.sampleValues[0]}</div>
                          )}
                        </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Right: Action Explorer */}
              <div className="space-y-2 lg:col-span-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-foreground">
                    Detected Actions ({filteredActions.length})
                  </h3>
                  <div className="flex items-center gap-1 rounded border border-border bg-background p-0.5 text-[10px]">
                    {(["all", "safe", "blocked"] as const).map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setActionFilter(k)}
                        className={`rounded px-1.5 py-0.5 capitalize ${
                          actionFilter === k ? "bg-brand text-brand-foreground" : "text-muted hover:text-foreground"
                        }`}
                      >
                        {k}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="max-h-[420px] space-y-1.5 overflow-y-auto pr-1">
                  {filteredActions.length === 0 ? (
                    <p className="rounded-md border border-dashed border-border p-3 text-[11px] text-muted">
                      Tidak ada aksi pada filter ini.
                    </p>
                  ) : (
                    filteredActions.map((a) => {
                      const canExplore = Boolean(a.href) && a.classification !== "blocked";
                      return (
                        <div key={a.actionId} className="rounded-md border border-border bg-background p-2.5 text-[11px]">
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-medium text-foreground">{a.label}</span>
                            <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-medium ${badgeClass(a.classification)}`}>
                              {a.category}
                            </span>
                          </div>
                          {a.href && (
                            <div className="mt-0.5 flex items-center gap-1 truncate font-mono text-[10px] text-faint">
                              <ExternalLink className="size-2.5 shrink-0" />
                              <span className="truncate">{a.href}</span>
                            </div>
                          )}
                          {a.reason && <p className="mt-1 text-[10px] text-muted">{a.reason}</p>}
                          <div className="mt-2 flex items-center justify-between gap-2">
                            <span className="text-[10px] text-faint">{a.classification.replace(/_/g, " ")}</span>
                            {canExplore ? (
                              <button
                                type="button"
                                disabled={loading}
                                onClick={() => {
                                  if (a.href) {
                                    setUrlInput(a.href);
                                    void runAnalyze(a.href, a.label);
                                  }
                                }}
                                className="inline-flex items-center gap-1 rounded border border-brand/30 px-2 py-0.5 text-[10px] font-medium text-brand-text hover:bg-brand-soft disabled:opacity-50"
                              >
                                Explore <ArrowRight className="size-2.5" />
                              </button>
                            ) : (
                              <span className="text-[10px] font-medium text-destructive">Blocked</span>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 sm:px-5">
          <div className="flex items-center gap-1.5 text-[11px] text-muted">
            <CheckCircle2 className="size-3.5 text-success" />
            Read-only analysis (tidak menulis ke Pipeline atau memicu webhook).
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-border px-3 py-1.5 text-xs text-muted hover:bg-surface-hover hover:text-foreground"
            >
              Close
            </button>
            {report && onUseDraft && (
              <button
                type="button"
                disabled={draftLoading}
                onClick={() => void handleBuildDraft()}
                className="inline-flex items-center gap-1.5 rounded-md bg-brand px-3.5 py-1.5 text-xs font-medium text-brand-foreground hover:bg-brand-hover disabled:opacity-50"
              >
                {draftLoading ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
                {draftLoading ? "Generating..." : "Use as Schema Draft"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
