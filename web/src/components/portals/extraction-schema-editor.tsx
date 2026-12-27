"use client";

import { useState } from "react";
import { AlertCircle, CheckCircle2, FlaskConical, Info, Loader2, Plus, Trash2, X } from "@/components/icons";

type ExtractionMode = "default" | "schema";
type ExtractionEngine = "auto" | "http" | "playwright" | "http_json";
type FieldStrategy = "text" | "attribute" | "multiple_text" | "multiple_attribute" | "html_to_text" | "regex";
type FieldType = "string" | "number" | "boolean" | "date" | "url" | "array" | "object";
type EditorTab = "general" | "listing" | "detail" | "pagination" | "limits" | "preview";

export interface PortalExtractionField {
  key: string;
  label: string;
  selector: string;
  strategy: FieldStrategy;
  attribute?: string;
  pattern?: string;
  type: FieldType;
  target: string;
  required: boolean;
  default?: string;
  transform: Array<string | Record<string, unknown>>;
}

export interface PortalExtractionTarget {
  id: string;
  name: string;
  careers_url: string;
  provider?: string;
  extraction?: Record<string, unknown>;
}

interface PreviewFieldResult {
  key: string;
  label: string;
  selector: string;
  status: string;
  source?: string;
  matchedCount: number;
  sampleValues: string[];
  error?: string;
}

interface PreviewResponse {
  success: boolean;
  engine: string;
  durationMs: number;
  matchedElements: number;
  fields: PreviewFieldResult[];
  sampleRecords: Array<Record<string, unknown>>;
  detailPreview?: {
    enabled: boolean;
    attempted: number;
    enriched: number;
    errors: Array<{ url: string; message: string }>;
  };
  validation?: { valid: boolean; warnings: string[] };
  error?: string;
}

const TARGET_OPTIONS = [
  "title",
  "url",
  "company",
  "location",
  "locations",
  "description",
  "postedAt",
  "employmentType",
  "workplaceType",
  "department",
  "team",
  "country",
  "custom",
];

function getRegexReplaceStep(transforms: Array<string | Record<string, unknown>>): { pattern: string; replace: string; flags: string } {
  const found = transforms.find(
    (t): t is Record<string, unknown> => Boolean(t && typeof t === "object" && t.op === "regex_replace")
  );
  if (!found) return { pattern: "", replace: "", flags: "gi" };
  return {
    pattern: typeof found.pattern === "string" ? found.pattern : "",
    replace: typeof found.replace === "string" ? found.replace : "",
    flags: typeof found.flags === "string" ? found.flags : "gi",
  };
}

function setRegexReplaceStep(
  transforms: Array<string | Record<string, unknown>>,
  next: { pattern: string; replace: string; flags: string }
): Array<string | Record<string, unknown>> {
  const base = transforms.filter((t) => !(t && typeof t === "object" && t.op === "regex_replace"));
  const cleanPattern = next.pattern.trim();
  if (!cleanPattern) return base;
  return [
    ...base,
    {
      op: "regex_replace",
      pattern: cleanPattern,
      replace: next.replace,
      flags: next.flags.replace(/[^gimsuy]/g, "") || "gi",
    },
  ];
}

function fieldsMapToList(raw: unknown): PortalExtractionField[] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
  return Object.entries(raw as Record<string, Record<string, unknown>>).map(([key, def]) => ({
    key,
    label: String(def?.label || key),
    selector: String(def?.selector || ""),
    strategy: (String(def?.strategy || "text") as FieldStrategy),
    attribute: typeof def?.attribute === "string" ? def.attribute : "",
    pattern: typeof def?.pattern === "string" ? def.pattern : "",
    type: (String(def?.type || "string") as FieldType),
    target: String(def?.target || "custom"),
    required: def?.required === true,
    default: typeof def?.default === "string" ? def.default : "",
    transform: Array.isArray(def?.transform)
      ? def.transform.filter((t) => typeof t === "string" || (t && typeof t === "object"))
      : [],
  }));
}

function listToFieldsMap(list: PortalExtractionField[]): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {};
  for (const f of list) {
    const cleanKey = f.key.trim().replace(/[^a-zA-Z0-9_]/g, "_");
    if (!cleanKey) continue;
    const entry: Record<string, unknown> = {
      label: f.label.trim() || cleanKey,
      selector: f.selector.trim(),
      strategy: f.strategy,
      type: f.type,
      target: f.target,
      required: f.required,
      transform: f.transform,
    };
    if ((f.strategy === "attribute" || f.strategy === "multiple_attribute") && f.attribute) {
      entry.attribute = f.attribute.trim();
    }
    if (f.strategy === "regex" && f.pattern) {
      entry.pattern = f.pattern;
    }
    if (f.default) {
      entry.default = f.default;
    }
    out[cleanKey] = entry;
  }
  return out;
}

function statusPillClass(status: string): string {
  if (status === "matched") return "border-success-border bg-success-soft text-success";
  if (status === "validation_failed") return "border-warning-border bg-warning-soft text-warning";
  if (status === "invalid_selector") return "border-destructive-border bg-destructive-soft text-destructive";
  return "border-info-border bg-info-soft text-info";
}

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

const NATIVE_ATS_IDS = new Set(["greenhouse", "lever", "ashby", "workday", "workable", "smartrecruiters", "breezy", "personio", "recruitee"]);

export function ExtractionSchemaEditor({
  portal,
  onClose,
  onSaved,
}: {
  portal: PortalExtractionTarget;
  onClose: () => void;
  onSaved: (updatedCompanies: unknown[], savedPortalId?: string) => void;
}) {
  const initialExt = portal.extraction && typeof portal.extraction === "object" ? portal.extraction : {};
  const initialListing = (initialExt.listing as Record<string, unknown>) || {};
  const initialDetail = (initialExt.detail as Record<string, unknown>) || {};
  const initialPagination = (initialExt.pagination as Record<string, unknown>) || {};
  const initialLimits = (initialExt.limits as Record<string, unknown>) || {};

  const [tab, setTab] = useState<EditorTab>("general");
  const isNativeAts = NATIVE_ATS_IDS.has(String(portal.provider || "").trim().toLowerCase());
  const [mode, setMode] = useState<ExtractionMode>(!isNativeAts && initialExt.mode === "schema" ? "schema" : "default");
  const initialRequest = (initialExt.request as Record<string, unknown>) || {};
  const initialUnwrap = (initialExt.response_unwrap as Record<string, unknown>) || {};
  const [engine, setEngine] = useState<ExtractionEngine>(
    initialExt.engine === "http" || initialExt.engine === "playwright" || initialExt.engine === "http_json"
      ? initialExt.engine
      : "auto"
  );
  const [reqMethod, setReqMethod] = useState<"GET" | "POST">(
    String(initialRequest.method || "POST").toUpperCase() === "GET" ? "GET" : "POST"
  );
  const [reqUrl, setReqUrl] = useState(String(initialRequest.url || initialListing.url || portal.careers_url || ""));
  const [reqPageSize, setReqPageSize] = useState<number>(Number(initialRequest.page_size) || 20);
  const [reqBodyTemplate, setReqBodyTemplate] = useState(String(initialRequest.body_template || ""));
  const [reqHeadersText, setReqHeadersText] = useState(() =>
    initialRequest.headers && typeof initialRequest.headers === "object" && Object.keys(initialRequest.headers).length > 0
      ? JSON.stringify(initialRequest.headers, null, 2)
      : ""
  );
  const [unwrapRootPath, setUnwrapRootPath] = useState(String(initialUnwrap.root_path || ""));
  const [unwrapDelimiter, setUnwrapDelimiter] = useState(String(initialUnwrap.split_delimiter || ""));
  const [unwrapSegIndex, setUnwrapSegIndex] = useState(
    initialUnwrap.segment_index !== undefined && initialUnwrap.segment_index !== null
      ? String(initialUnwrap.segment_index)
      : ""
  );
  const [unwrapItemsPath, setUnwrapItemsPath] = useState(String(initialUnwrap.items_path || ""));
  const [targetUrl, setTargetUrl] = useState(String(initialListing.url || portal.careers_url || ""));
  const [itemSelector, setItemSelector] = useState(String(initialListing.item_selector || "a[href*='/loker/'], a[href*='/job']"));
  const [subItemSelector, setSubItemSelector] = useState(String(initialListing.sub_item_selector || ""));

  const [listingFields, setListingFields] = useState<PortalExtractionField[]>(() => {
    const existing = fieldsMapToList(initialListing.fields);
    if (existing.length > 0) return existing;
    return [
      {
        key: "title",
        label: "Job Title",
        selector: "",
        strategy: "text",
        type: "string",
        target: "title",
        required: true,
        transform: ["trim", "normalize_whitespace"],
      },
      {
        key: "job_url",
        label: "Job URL",
        selector: "",
        strategy: "attribute",
        attribute: "href",
        type: "url",
        target: "url",
        required: true,
        transform: ["resolve_url"],
      },
    ];
  });

  const [detailEnabled, setDetailEnabled] = useState(initialDetail.enabled === true);
  const [detailMaxPages, setDetailMaxPages] = useState(Number(initialDetail.max_pages) || 30);
  const [detailFields, setDetailFields] = useState<PortalExtractionField[]>(() => fieldsMapToList(initialDetail.fields));

  const [paginationStrategy, setPaginationStrategy] = useState<string>(String(initialPagination.strategy || "none"));
  const [paginationSelector, setPaginationSelector] = useState<string>(String(initialPagination.selector || ""));
  const [paginationParam, setPaginationParam] = useState<string>(String(initialPagination.param || "page"));
  const [paginationPathTemplate, setPaginationPathTemplate] = useState<string>(String(initialPagination.path_template || ""));
  const [paginationMaxPages, setPaginationMaxPages] = useState<number>(Number(initialPagination.max_pages) || 5);

  const [maxRecords, setMaxRecords] = useState<number>(Number(initialLimits.max_records) || 100);
  const [maxDetailLimit, setMaxDetailLimit] = useState<number>(Number(initialLimits.max_detail_pages) || 30);
  const [requestDelayMs, setRequestDelayMs] = useState<number>(Number(initialLimits.request_delay_ms) || 1500);
  const [timeoutMs, setTimeoutMs] = useState<number>(Number(initialLimits.timeout_ms) || 25000);

  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewResult, setPreviewResult] = useState<PreviewResponse | null>(null);
  const [selectedRecordIdx, setSelectedRecordIdx] = useState<number | null>(null);
  const [recordTab, setRecordTab] = useState<"raw" | "normalized" | "custom">("normalized");
  const [activePortalId, setActivePortalId] = useState(portal.id);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [fallbackModalTarget, setFallbackModalTarget] = useState<{
    idx: number;
    setList: React.Dispatch<React.SetStateAction<PortalExtractionField[]>>;
  } | null>(null);
  const [fallbackTokens, setFallbackTokens] = useState<Array<{
    id: string;
    token: string;
    exampleOutput: string;
    description: string;
    kind: "dynamic" | "static";
    selectable: boolean;
  }>>([]);
  const [fallbackSource, setFallbackSource] = useState("");
  const [fallbackLoading, setFallbackLoading] = useState(false);

  async function openFallbackModal(
    idx: number,
    setList: React.Dispatch<React.SetStateAction<PortalExtractionField[]>>
  ) {
    setFallbackModalTarget({ idx, setList });
    if (fallbackTokens.length > 0) return;
    setFallbackLoading(true);
    try {
      const res = await fetch("/api/portals/extraction-fallback-tokens?category=extraction_default", { cache: "no-store" });
      const data = await res.json();
      if (res.ok && data?.success && Array.isArray(data.items)) {
        setFallbackTokens(data.items);
        setFallbackSource(String(data.source || ""));
      }
    } catch {
      // Keep empty list gracefully; modal remains closeable
    } finally {
      setFallbackLoading(false);
    }
  }

  function buildPayload() {
    return {
      version: Number(initialExt.version) || 1,
      mode,
      engine,
      listing: {
        url: targetUrl.trim(),
        item_selector: itemSelector.trim(),
        sub_item_selector: subItemSelector.trim(),
        fields: listToFieldsMap(listingFields),
      },
      detail: {
        enabled: detailEnabled,
        max_pages: detailMaxPages,
        fields: listToFieldsMap(detailFields),
      },
      pagination: {
        strategy: paginationStrategy,
        selector: paginationSelector.trim(),
        param: paginationParam.trim() || "page",
        path_template: paginationPathTemplate.trim(),
        max_pages: paginationMaxPages,
      },
      limits: {
        max_records: maxRecords,
        max_detail_pages: maxDetailLimit,
        request_delay_ms: requestDelayMs,
        timeout_ms: timeoutMs,
        concurrency: 1,
      },
      ...(engine === "http_json"
        ? {
            request: {
              method: reqMethod,
              url: reqUrl.trim() || targetUrl.trim(),
              page_size: Math.max(1, Math.min(200, Number(reqPageSize) || 20)),
              body_template: reqBodyTemplate,
              headers: (() => {
                if (!reqHeadersText.trim()) return {};
                try {
                  const parsed = JSON.parse(reqHeadersText);
                  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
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
            },
          }
        : {}),
    };
  }

  async function handlePreview() {
    setError("");
    setNotice("");
    setPreviewLoading(true);
    setTab("preview");
    try {
      const res = await fetch("/api/portals/extraction-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          portalId: activePortalId,
          companyName: portal.name,
          timeZone: typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined,
          targetUrl: targetUrl.trim(),
          extraction: { ...buildPayload(), mode: "schema" },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setPreviewResult(data as PreviewResponse);
    } catch (err) {
      setPreviewResult(null);
      setError(err instanceof Error ? err.message : "Preview failed");
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleSave() {
    setError("");
    setNotice("");
    setSaving(true);
    try {
      const res = await fetch("/api/portals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_extraction",
          portalId: activePortalId,
          portalName: portal.name,
          careersUrl: portal.careers_url || targetUrl.trim(),
          extraction: buildPayload(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const nextId = typeof data.portalId === "string" && data.portalId.trim() ? data.portalId.trim() : activePortalId;
      if (nextId !== activePortalId) setActivePortalId(nextId);
      setNotice(data.created ? `Created portal and saved extraction schema v${data.version ?? 1}.` : `Saved extraction schema v${data.version ?? 1}.`);
      onSaved(Array.isArray(data.companies) ? data.companies : [], nextId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save extraction schema");
    } finally {
      setSaving(false);
    }
  }

  function renderFieldRows(
    list: PortalExtractionField[],
    setList: React.Dispatch<React.SetStateAction<PortalExtractionField[]>>
  ) {
    return (
      <div className="space-y-3">
        {list.map((field, idx) => (
          <div key={idx} className="space-y-2 rounded-md border border-border bg-background p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-medium text-foreground">
                {field.key || `field_${idx + 1}`}
              </span>
              <button
                type="button"
                aria-label="Remove field"
                onClick={() => setList((prev) => prev.filter((_, i) => i !== idx))}
                className="rounded p-1 text-destructive hover:bg-destructive-soft"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-4">
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-muted">Field Key</label>
                <input
                  type="text"
                  placeholder="Field key"
                  value={field.key}
                  onChange={(e) =>
                    setList((prev) =>
                      prev.map((it, i) => (i === idx ? { ...it, key: e.target.value.replace(/[^a-zA-Z0-9_]/g, "_") } : it))
                    )
                  }
                  className="w-full rounded border border-border bg-surface px-2 py-1.5 font-mono text-foreground"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-muted">Label</label>
                <input
                  type="text"
                  placeholder="Label"
                  value={field.label}
                  onChange={(e) =>
                    setList((prev) => prev.map((it, i) => (i === idx ? { ...it, label: e.target.value } : it)))
                  }
                  className="w-full rounded border border-border bg-surface px-2 py-1.5 text-foreground"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-muted">Target</label>
                <select
                  value={field.target}
                  onChange={(e) =>
                    setList((prev) => prev.map((it, i) => (i === idx ? { ...it, target: e.target.value } : it)))
                  }
                  className="w-full rounded border border-border bg-surface px-2 py-1.5 text-foreground"
                >
                  {TARGET_OPTIONS.map((t) => (
                    <option key={t} value={t}>
                      target: {t}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-muted">Strategy</label>
                <select
                  value={field.strategy}
                  onChange={(e) =>
                    setList((prev) =>
                      prev.map((it, i) => (i === idx ? { ...it, strategy: e.target.value as FieldStrategy } : it))
                    )
                  }
                  className="w-full rounded border border-border bg-surface px-2 py-1.5 text-foreground"
                >
                  <option value="text">text</option>
                  <option value="attribute">attribute</option>
                  <option value="multiple_text">multiple_text</option>
                  <option value="multiple_attribute">multiple_attribute</option>
                  <option value="html_to_text">html_to_text</option>
                  <option value="regex">regex</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
              <div className="space-y-1 md:col-span-2">
                <label className="block text-[11px] font-medium text-muted">Selector / JSON Path</label>
                <input
                  type="text"
                  placeholder="CSS, XPath, atau JSON path (mis. penempatan[].penempatan)"
                  value={field.selector}
                  onChange={(e) =>
                    setList((prev) => prev.map((it, i) => (i === idx ? { ...it, selector: e.target.value } : it)))
                  }
                  className="w-full rounded border border-border bg-surface px-2 py-1.5 font-mono text-foreground"
                />
              </div>
              {(field.strategy === "attribute" || field.strategy === "multiple_attribute") ? (
                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-muted">Attribute</label>
                  <input
                    type="text"
                    placeholder="Attribute (e.g. href)"
                    value={field.attribute || ""}
                    onChange={(e) =>
                      setList((prev) => prev.map((it, i) => (i === idx ? { ...it, attribute: e.target.value } : it)))
                    }
                    className="w-full rounded border border-border bg-surface px-2 py-1.5 font-mono text-foreground"
                  />
                </div>
              ) : (
                <div className="flex items-end pb-1">
                  <label className="flex items-center gap-1.5 text-muted">
                    <input
                      type="checkbox"
                      checked={field.required}
                      onChange={(e) =>
                        setList((prev) => prev.map((it, i) => (i === idx ? { ...it, required: e.target.checked } : it)))
                      }
                      className="h-3.5 w-3.5 accent-brand"
                    />
                    Required
                  </label>
                </div>
              )}
              {field.strategy === "regex" && (
                <div className="space-y-1 md:col-span-3">
                  <label className="block text-[11px] font-medium text-muted">
                    Regex Pattern / Template (mendukung multi-baris &amp; placeholder {"{{field}}"})
                  </label>
                  <textarea
                    rows={4}
                    placeholder={"Contoh template:\n{{job_desc}}\n\nQualifications:\n- Pendidikan: {{penempatan[].pendidikan}}\n- Penempatan: {{penempatan[].penempatan}}\n- Jam Kerja: {{penempatan[].jam_kerja}}"}
                    value={field.pattern || ""}
                    onChange={(e) =>
                      setList((prev) => prev.map((it, i) => (i === idx ? { ...it, pattern: e.target.value } : it)))
                    }
                    className="w-full resize-y rounded border border-border bg-surface px-2.5 py-2 font-mono text-xs leading-relaxed text-foreground"
                  />
                </div>
              )}
            </div>
            <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
              <div className="space-y-1 md:col-span-2">
                <label className="block text-[11px] font-medium text-muted">Default / Fallback Value</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    placeholder="Default / fallback value (opsional, dipakai jika kosong)"
                    value={field.default || ""}
                    onChange={(e) =>
                      setList((prev) => prev.map((it, i) => (i === idx ? { ...it, default: e.target.value } : it)))
                    }
                    className="min-w-0 flex-1 rounded border border-border bg-surface px-2 py-1.5 text-foreground"
                  />
                  <button
                    type="button"
                    title="Lihat daftar format default fallback"
                    aria-label="Lihat daftar format default fallback"
                    onClick={() => void openFallbackModal(idx, setList)}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded border border-border bg-surface text-muted hover:bg-surface-hover hover:text-foreground"
                  >
                    <Info className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <div className="flex items-end pb-1">
                <label className="flex items-center gap-1.5 text-muted">
                  <input
                    type="checkbox"
                    checked={field.transform.includes("normalize_whitespace")}
                    onChange={(e) =>
                      setList((prev) =>
                        prev.map((it, i) => {
                          if (i !== idx) return it;
                          const next = e.target.checked
                            ? it.transform.includes("normalize_whitespace")
                              ? it.transform
                              : [...it.transform, "normalize_whitespace"]
                            : it.transform.filter((t) => t !== "normalize_whitespace");
                          return { ...it, transform: next };
                        })
                      )
                    }
                    className="h-3.5 w-3.5 accent-brand"
                  />
                  Normalize whitespace
                </label>
              </div>
            </div>
            {(() => {
              const rr = getRegexReplaceStep(field.transform);
              return (
                <div className="mt-2 grid grid-cols-1 gap-2 border-t border-border/60 pt-2 sm:grid-cols-2 md:grid-cols-6">
                  <div className="space-y-1 sm:col-span-2 md:col-span-3">
                    <label className="block text-[11px] font-medium text-muted">Regex Replace Pattern</label>
                    <input
                      type="text"
                      placeholder="Opsional, mis. <(?!\/?br\b)[^>]+>"
                      value={rr.pattern}
                      onChange={(e) =>
                        setList((prev) =>
                          prev.map((it, i) =>
                            i === idx
                              ? { ...it, transform: setRegexReplaceStep(it.transform, { ...rr, pattern: e.target.value }) }
                              : it
                          )
                        )
                      }
                      className="w-full rounded border border-border bg-surface px-2 py-1.5 font-mono text-foreground"
                    />
                  </div>
                  <div className="space-y-1 md:col-span-2">
                    <label className="block text-[11px] font-medium text-muted">Replace With</label>
                    <input
                      type="text"
                      placeholder="Kosong = hapus"
                      value={rr.replace}
                      onChange={(e) =>
                        setList((prev) =>
                          prev.map((it, i) =>
                            i === idx
                              ? { ...it, transform: setRegexReplaceStep(it.transform, { ...rr, replace: e.target.value }) }
                              : it
                          )
                        )
                      }
                      className="w-full rounded border border-border bg-surface px-2 py-1.5 font-mono text-foreground"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-muted">Flags</label>
                    <input
                      type="text"
                      placeholder="Flags (gi)"
                      value={rr.flags}
                      onChange={(e) =>
                        setList((prev) =>
                          prev.map((it, i) =>
                            i === idx
                              ? { ...it, transform: setRegexReplaceStep(it.transform, { ...rr, flags: e.target.value }) }
                              : it
                          )
                        )
                      }
                      className="w-full rounded border border-border bg-surface px-2 py-1.5 font-mono text-foreground"
                    />
                  </div>
                </div>
              );
            })()}
          </div>
        ))}
        <button
          type="button"
          onClick={() =>
            setList((prev) => [
              ...prev,
              {
                key: `field_${prev.length + 1}`,
                label: `Field ${prev.length + 1}`,
                selector: "",
                strategy: "text",
                type: "string",
                target: "custom",
                required: false,
                transform: ["trim", "normalize_whitespace"],
              },
            ])
          }
          className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground hover:bg-surface-hover"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Field
        </button>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Configure Extraction"
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-md border border-border bg-surface shadow-lg">
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Configure Extraction: {portal.name}</h2>
            <p className="font-mono text-[11px] text-faint">ID: {activePortalId}</p>
          </div>
          <button
            type="button"
            aria-label="Close extraction editor"
            onClick={onClose}
            className="rounded p-1 text-muted hover:bg-surface-hover"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex flex-wrap gap-1 border-b border-border px-4 py-2">
          {((isNativeAts ? ["general", "limits", "preview"] : ["general", "listing", "detail", "pagination", "limits", "preview"]) as readonly EditorTab[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors motion-reduce:transition-none ${
                tab === t
                  ? "border border-border bg-brand-soft text-brand-text"
                  : "border border-transparent text-muted hover:bg-surface-hover hover:text-foreground"
              }`}
            >
              {t}
            </button>
          ))}
        </nav>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {error && (
            <div className="flex items-center gap-2 rounded border border-destructive-border bg-destructive-soft px-3 py-2 text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="flex items-center gap-2 rounded border border-success-border bg-success-soft px-3 py-2 text-success">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {tab === "general" && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <label htmlFor="ext-mode" className="mb-1 block text-muted">
                    Extraction Mode
                  </label>
                  <select
                    id="ext-mode"
                    value={isNativeAts ? "default" : mode}
                    disabled={isNativeAts}
                    onChange={(e) => setMode(e.target.value as ExtractionMode)}
                    className="w-full rounded-md border border-border bg-background px-3 py-2 text-foreground disabled:opacity-60"
                  >
                    <option value="default">Provider Default</option>
                    {!isNativeAts && <option value="schema">Custom Schema</option>}
                  </select>
                  {isNativeAts && (
                    <p className="mt-1 text-[11px] text-muted">
                      Provider ATS bawaan ({portal.provider}) memakai adapter API resmi, jadi tab schema manual dinonaktifkan.
                    </p>
                  )}
                </div>
                <div>
                  <label htmlFor="ext-engine" className="mb-1 block text-muted">
                    Extraction Engine
                  </label>
                  <select
                    id="ext-engine"
                    value={engine}
                    onChange={(e) => setEngine(e.target.value as ExtractionEngine)}
                    className="w-full rounded-md border border-border bg-background px-3 py-2 text-foreground"
                  >
                    <option value="auto">Auto (HTTP first, Playwright fallback)</option>
                    <option value="http">HTTP only</option>
                    <option value="playwright">Playwright (rendered DOM)</option>
                    <option value="http_json">HTTP JSON API (GET/POST)</option>
                  </select>
                </div>
              </div>
              {engine === "http_json" && (
                <div className="space-y-3 rounded-md border border-border bg-background p-3.5">
                  <div className="text-[12px] font-medium text-foreground">HTTP JSON Request &amp; Response Unwrap</div>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                    <div>
                      <label className="mb-1 block text-muted">Method</label>
                      <select
                        value={reqMethod}
                        onChange={(e) => setReqMethod(e.target.value === "GET" ? "GET" : "POST")}
                        className="w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-foreground"
                      >
                        <option value="POST">POST</option>
                        <option value="GET">GET</option>
                      </select>
                    </div>
                    <div className="md:col-span-2">
                      <label className="mb-1 block text-muted">Endpoint URL</label>
                      <input
                        type="url"
                        value={reqUrl}
                        onChange={(e) => setReqUrl(e.target.value)}
                        placeholder="https://career.indofood.com/default.aspx/OnGetAdvFilter"
                        className="w-full rounded-md border border-border bg-surface px-2.5 py-1.5 font-mono text-foreground"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-muted">Page Size</label>
                      <input
                        type="number"
                        min={1}
                        max={200}
                        value={reqPageSize}
                        onChange={(e) => setReqPageSize(Number(e.target.value) || 20)}
                        className="w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-foreground"
                      />
                    </div>
                  </div>
                  {reqMethod === "POST" && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <label className="block text-muted">Body JSON Template (supports <code>{"{{page}}"}</code> &amp; <code>{"{{pageSize}}"}</code>)</label>
                        <button
                          type="button"
                          onClick={() => {
                            try {
                              setReqBodyTemplate(formatJsonTemplate(reqBodyTemplate));
                              setError("");
                            } catch {
                              setError("Body JSON tidak valid — tidak bisa diformat.");
                            }
                          }}
                          className="rounded border border-border bg-surface px-2 py-0.5 text-[10px] font-medium text-foreground hover:bg-surface-hover"
                        >
                          Format JSON
                        </button>
                      </div>
                      <textarea
                        rows={6}
                        value={reqBodyTemplate}
                        onChange={(e) => setReqBodyTemplate(e.target.value)}
                        placeholder={'{\n  "advFilter": {\n    "NeedJobList": "Y",\n    "pageNumber": {{page}},\n    "PageSize": {{pageSize}}\n  }\n}'}
                        className="w-full rounded-md border border-border bg-surface px-2.5 py-1.5 font-mono text-[11px] text-foreground"
                      />
                    </div>
                  )}
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                    <div>
                      <label className="mb-1 block text-muted">Root Path</label>
                      <input
                        type="text"
                        value={unwrapRootPath}
                        onChange={(e) => setUnwrapRootPath(e.target.value)}
                        placeholder="d"
                        className="w-full rounded-md border border-border bg-surface px-2.5 py-1.5 font-mono text-foreground"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-muted">Split Delimiter</label>
                      <input
                        type="text"
                        value={unwrapDelimiter}
                        onChange={(e) => setUnwrapDelimiter(e.target.value)}
                        placeholder="[space2]"
                        className="w-full rounded-md border border-border bg-surface px-2.5 py-1.5 font-mono text-foreground"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-muted">Segment Index</label>
                      <input
                        type="text"
                        value={unwrapSegIndex}
                        onChange={(e) => setUnwrapSegIndex(e.target.value)}
                        placeholder="auto"
                        className="w-full rounded-md border border-border bg-surface px-2.5 py-1.5 font-mono text-foreground"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-muted">Items Path</label>
                      <input
                        type="text"
                        value={unwrapItemsPath}
                        onChange={(e) => setUnwrapItemsPath(e.target.value)}
                        placeholder="auto / ListJob"
                        className="w-full rounded-md border border-border bg-surface px-2.5 py-1.5 font-mono text-foreground"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-muted">Headers JSON (optional, allowlisted)</label>
                    <textarea
                      rows={2}
                      value={reqHeadersText}
                      onChange={(e) => setReqHeadersText(e.target.value)}
                      placeholder={'{"Referer":"https://career.indofood.com/vacancy.aspx"}'}
                      className="w-full rounded-md border border-border bg-surface px-2.5 py-1.5 font-mono text-[11px] text-foreground"
                    />
                  </div>
                  <p className="text-[11px] text-faint">
                    Pada tab <strong>Listing</strong>, isi kolom <em>Selector</em> dengan JSON dot-path (mis. <code>JobTitle</code>, <code>CityName</code>, <code>JobDesc2</code>). Untuk URL template, pilih strategy <code>regex</code> dan isi pattern seperti <code>https://career.indofood.com/vacancy.aspx?id={"{{JobCode}}"}</code>.
                  </p>
                </div>
              )}
              <div>
                <label htmlFor="ext-url" className="mb-1 block text-muted">
                  Careers / Listing URL
                </label>
                <input
                  id="ext-url"
                  type="url"
                  value={targetUrl}
                  onChange={(e) => setTargetUrl(e.target.value)}
                  className="w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-foreground"
                />
              </div>
              <div>
                <label htmlFor="ext-item-sel" className="mb-1 block text-muted">
                  Listing Item Selector
                </label>
                <input
                  id="ext-item-sel"
                  type="text"
                  value={itemSelector}
                  onChange={(e) => setItemSelector(e.target.value)}
                  placeholder=".job-card"
                  className="w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-foreground"
                />
              </div>
              <div>
                <label htmlFor="ext-sub-item-sel" className="mb-1 block text-muted">
                  Sub-Item Selector (optional, for grouped/accordion cards)
                </label>
                <input
                  id="ext-sub-item-sel"
                  type="text"
                  value={subItemSelector}
                  onChange={(e) => setSubItemSelector(e.target.value)}
                  placeholder="details.account-section-accordion"
                  className="w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-foreground"
                />
              </div>
            </div>
          )}

          {tab === "listing" && (
            <div className="space-y-3">
              <p className="text-muted">
                Map listing container selectors to canonical Career-Ops Job fields (`title` and `url` are required).
              </p>
              {renderFieldRows(listingFields, setListingFields)}
            </div>
          )}

          {tab === "detail" && (
            <div className="space-y-3">
              <label className="flex items-center gap-2 text-foreground">
                <input
                  type="checkbox"
                  checked={detailEnabled}
                  onChange={(e) => setDetailEnabled(e.target.checked)}
                  className="h-4 w-4 accent-brand"
                />
                Enable Detail Page Extraction (bounded)
              </label>
              <div>
                <label htmlFor="ext-detail-max" className="mb-1 block text-muted">
                  Max Detail Pages
                </label>
                <input
                  id="ext-detail-max"
                  type="number"
                  min={1}
                  max={100}
                  value={detailMaxPages}
                  onChange={(e) => setDetailMaxPages(Number(e.target.value) || 30)}
                  className="w-40 rounded-md border border-border bg-background px-3 py-1.5 text-foreground"
                />
              </div>
              {detailEnabled && renderFieldRows(detailFields, setDetailFields)}
            </div>
          )}

          {tab === "pagination" && (
            <div className="space-y-3">
              <div>
                <label htmlFor="ext-pg-strat" className="mb-1 block text-muted">
                  Pagination Strategy
                </label>
                <select
                  id="ext-pg-strat"
                  value={paginationStrategy}
                  onChange={(e) => setPaginationStrategy(e.target.value)}
                  className="w-full rounded-md border border-border bg-background px-3 py-2 text-foreground"
                >
                  <option value="none">None (single page)</option>
                  <option value="next_link">Next Link Selector</option>
                  <option value="next_click">Next Button Click (Playwright / PostBack)</option>
                  <option value="load_more">Load More Button Click (Playwright)</option>
                  <option value="page_parameter">Page Query Parameter (?page=1)</option>
                  <option value="page_path">Page Path Template (/pages/{"{page}"})</option>
                </select>
              </div>
              {(paginationStrategy === "next_link" ||
                paginationStrategy === "next_click" ||
                paginationStrategy === "load_more") && (
                <div>
                  <label htmlFor="ext-pg-sel" className="mb-1 block text-muted">
                    {paginationStrategy === "load_more"
                      ? "Load More Button Selector"
                      : paginationStrategy === "next_click"
                        ? "Next Button Selector (click)"
                        : "Next Page Selector"}
                  </label>
                  <input
                    id="ext-pg-sel"
                    type="text"
                    value={paginationSelector}
                    onChange={(e) => setPaginationSelector(e.target.value)}
                    placeholder={
                      paginationStrategy === "load_more"
                        ? "button.load-more"
                        : paginationStrategy === "next_click"
                          ? "#ctl00_ctl00_BodyArea_BodyArea_btnNext"
                          : "a.next-page"
                    }
                    className="w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-foreground"
                  />
                </div>
              )}
              {paginationStrategy === "page_path" && (
                <div>
                  <label htmlFor="ext-pg-path" className="mb-1 block text-muted">
                    Path Template (optional if URL ends with /1)
                  </label>
                  <input
                    id="ext-pg-path"
                    type="text"
                    value={paginationPathTemplate}
                    onChange={(e) => setPaginationPathTemplate(e.target.value)}
                    placeholder="https://makaryohub.com/tawaran/halaman/{page}"
                    className="w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-foreground"
                  />
                </div>
              )}
              {paginationStrategy === "page_parameter" && (
                <div>
                  <label htmlFor="ext-pg-param" className="mb-1 block text-muted">
                    Query Parameter Name
                  </label>
                  <input
                    id="ext-pg-param"
                    type="text"
                    value={paginationParam}
                    onChange={(e) => setPaginationParam(e.target.value)}
                    placeholder="page"
                    className="w-48 rounded-md border border-border bg-background px-3 py-2 font-mono text-foreground"
                  />
                </div>
              )}
              <div>
                <label htmlFor="ext-pg-max" className="mb-1 block text-muted">
                  Max Pages (1-100)
                </label>
                <input
                  id="ext-pg-max"
                  type="number"
                  min={1}
                  max={100}
                  value={paginationMaxPages}
                  onChange={(e) => setPaginationMaxPages(Number(e.target.value) || 5)}
                  className="w-32 rounded-md border border-border bg-background px-3 py-1.5 text-foreground"
                />
              </div>
            </div>
          )}

          {tab === "limits" && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <label htmlFor="ext-lim-rec" className="mb-1 block text-muted">
                  Max Records
                </label>
                <input
                  id="ext-lim-rec"
                  type="number"
                  min={1}
                  max={500}
                  value={maxRecords}
                  onChange={(e) => setMaxRecords(Number(e.target.value) || 100)}
                  className="w-full rounded-md border border-border bg-background px-3 py-2 text-foreground"
                />
              </div>
              <div>
                <label htmlFor="ext-lim-det" className="mb-1 block text-muted">
                  Max Detail Pages
                </label>
                <input
                  id="ext-lim-det"
                  type="number"
                  min={0}
                  max={100}
                  value={maxDetailLimit}
                  onChange={(e) => setMaxDetailLimit(Number(e.target.value) || 30)}
                  className="w-full rounded-md border border-border bg-background px-3 py-2 text-foreground"
                />
              </div>
              <div>
                <label htmlFor="ext-lim-delay" className="mb-1 block text-muted">
                  Request Delay (ms, min 200)
                </label>
                <input
                  id="ext-lim-delay"
                  type="number"
                  min={200}
                  max={30000}
                  value={requestDelayMs}
                  onChange={(e) => setRequestDelayMs(Number(e.target.value) || 1500)}
                  className="w-full rounded-md border border-border bg-background px-3 py-2 text-foreground"
                />
              </div>
              <div>
                <label htmlFor="ext-lim-to" className="mb-1 block text-muted">
                  Navigation Timeout (ms)
                </label>
                <input
                  id="ext-lim-to"
                  type="number"
                  min={3000}
                  max={60000}
                  value={timeoutMs}
                  onChange={(e) => setTimeoutMs(Number(e.target.value) || 25000)}
                  className="w-full rounded-md border border-border bg-background px-3 py-2 text-foreground"
                />
              </div>
            </div>
          )}

          {tab === "preview" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-muted">
                  {previewResult
                    ? `Engine: ${previewResult.engine} | Matched: ${previewResult.matchedElements}${previewResult.detailPreview?.enabled ? ` | Detail: ${previewResult.detailPreview.enriched}/${previewResult.detailPreview.attempted}` : ""} | ${previewResult.durationMs} ms`
                    : "Run Test Extraction to inspect live selector matches."}
                </div>
                <button
                  type="button"
                  onClick={handlePreview}
                  disabled={previewLoading}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-surface-hover disabled:opacity-50"
                >
                  {previewLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
                  ) : (
                    <FlaskConical className="h-3.5 w-3.5" />
                  )}
                  Run Test
                </button>
              </div>
              {previewResult && (
                <>
                  {previewResult.detailPreview && previewResult.detailPreview.errors.length > 0 && (
                    <div className="rounded border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-800 dark:text-amber-200">
                      <div className="font-medium">
                        Detail fetch errors ({previewResult.detailPreview.errors.length}):
                      </div>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4 font-mono">
                        {previewResult.detailPreview.errors.map((e, i) => (
                          <li key={i} className="break-all">
                            {e.url}: {e.message}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                    {previewResult.fields.map((f) => (
                      <div key={`${f.source || "listing"}:${f.key}`} className="rounded border border-border bg-background p-2.5">
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-foreground">{f.label}</span>
                          <span className={`rounded border px-1.5 py-0.5 text-[10px] ${statusPillClass(f.status)}`}>
                            {f.status}
                          </span>
                        </div>
                        <div className="mt-1 font-mono text-[10px] text-faint">{f.selector || "(container)"}</div>
                        {Array.isArray(f.sampleValues) && f.sampleValues.length > 0 && (
                          <div className="mt-1 truncate text-[11px] text-muted">{f.sampleValues[0]}</div>
                        )}
                      </div>
                    ))}
                  </div>
                  {previewResult.sampleRecords.length > 0 && (
                    <div className="overflow-x-auto rounded border border-border">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-border bg-surface-hover text-faint">
                          <tr>
                            <th className="px-3 py-2 font-medium">Title</th>
                            <th className="px-3 py-2 font-medium">Company</th>
                            <th className="px-3 py-2 font-medium">URL</th>
                            <th className="px-3 py-2 font-medium">Location</th>
                            <th className="px-3 py-2 font-medium">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {previewResult.sampleRecords.map((rec, idx) => {
                            const valid = Boolean(rec.title && rec.url);
                            const selected = selectedRecordIdx === idx;
                            return (
                              <tr
                                key={idx}
                                onClick={() => { setSelectedRecordIdx(selected ? null : idx); setRecordTab("normalized"); }}
                                className={`cursor-pointer transition-colors hover:bg-surface-hover ${selected ? "bg-brand-soft/60" : ""}`}
                              >
                                <td className="px-3 py-2 font-medium text-foreground">{String(rec.title || "-")}</td>
                                <td className="px-3 py-2 text-muted">{String(rec.company || "-")}</td>
                                <td className="max-w-[220px] truncate px-3 py-2 font-mono text-[11px] text-muted">
                                  {String(rec.url || "-")}
                                </td>
                                <td className="px-3 py-2 text-muted">{String(rec.location || "-")}</td>
                                <td className="px-3 py-2">
                                  <span className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-medium ${valid ? "border-success-border bg-success-soft text-success" : "border-destructive-border bg-destructive-soft text-destructive"}`}>
                                    {valid ? "Valid" : "Invalid"}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {selectedRecordIdx !== null && previewResult.sampleRecords[selectedRecordIdx] && (() => {
                    const rec = previewResult.sampleRecords[selectedRecordIdx] as Record<string, unknown>;
                    const stdKeys = new Set(["title", "url", "company", "location", "locations", "description", "postedAt", "employmentType", "workplaceType", "country"]);
                    const normalized: Record<string, unknown> = {};
                    const custom: Record<string, unknown> = {};
                    for (const [k, v] of Object.entries(rec)) {
                      if (k === "raw" || k === "custom" || k === "normalized") continue;
                      if (stdKeys.has(k)) normalized[k] = v;
                      else custom[k] = v;
                    }
                    const rawObj = (rec.raw && typeof rec.raw === "object" ? rec.raw : rec) as Record<string, unknown>;
                    const customObj = (rec.custom && typeof rec.custom === "object" ? rec.custom : custom) as Record<string, unknown>;
                    const normObj = (rec.normalized && typeof rec.normalized === "object" ? rec.normalized : normalized) as Record<string, unknown>;
                    const shown = recordTab === "raw" ? rawObj : recordTab === "custom" ? customObj : normObj;
                    return (
                      <div className="rounded-md border border-border bg-background p-3 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-foreground">
                            Record #{selectedRecordIdx + 1}: {String(rec.title || "Untitled")}
                          </span>
                          <div className="flex items-center gap-1 rounded-md border border-border bg-surface p-0.5 text-[11px]">
                            <button type="button" onClick={() => setRecordTab("raw")} className={`rounded px-2 py-1 ${recordTab === "raw" ? "bg-brand text-brand-foreground" : "text-muted hover:text-foreground"}`}>Raw Extraction</button>
                            <button type="button" onClick={() => setRecordTab("normalized")} className={`rounded px-2 py-1 ${recordTab === "normalized" ? "bg-brand text-brand-foreground" : "text-muted hover:text-foreground"}`}>Normalized Job</button>
                            <button type="button" onClick={() => setRecordTab("custom")} className={`rounded px-2 py-1 ${recordTab === "custom" ? "bg-brand text-brand-foreground" : "text-muted hover:text-foreground"}`}>Custom Fields</button>
                          </div>
                        </div>
                        <pre className="max-h-56 overflow-auto rounded border border-border bg-surface p-2.5 font-mono text-[11px] text-foreground">
                          {Object.keys(shown).length > 0 ? JSON.stringify(shown, null, 2) : "(empty)"}
                        </pre>
                      </div>
                    );
                  })()}
                </>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border px-5 py-3">
          <button
            type="button"
            onClick={handlePreview}
            disabled={previewLoading}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-surface-hover disabled:opacity-50"
          >
            <FlaskConical className="h-3.5 w-3.5" />
            Test Extraction
          </button>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-border px-3 py-1.5 text-xs text-muted hover:bg-surface-hover hover:text-foreground"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-md bg-brand px-4 py-1.5 text-xs font-medium text-brand-foreground hover:bg-brand-hover disabled:opacity-50"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />}
              Save Schema
            </button>
          </div>
        </div>
      </div>
      {fallbackModalTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setFallbackModalTarget(null)}
        >
          <div
            className="w-full max-w-2xl rounded-md border border-border bg-surface p-4 shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5">
              <div>
                <h3 className="text-sm font-medium text-foreground">Daftar Format Default Fallback</h3>
                <p className="text-[11px] text-muted">
                  Pilih format token dinamis untuk langsung diisi ke kolom default{fallbackSource ? ` (SOT: ${fallbackSource})` : ""}.
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup modal"
                onClick={() => setFallbackModalTarget(null)}
                className="rounded p-1 text-muted hover:bg-surface-hover hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 max-h-[60vh] overflow-auto rounded border border-border">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-surface-hover text-faint">
                  <tr>
                    <th className="px-3 py-2 font-medium">Ketik di kolom Default</th>
                    <th className="px-3 py-2 font-medium">Hasil contoh</th>
                    <th className="px-3 py-2 text-right font-medium">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {fallbackLoading ? (
                    <tr>
                      <td colSpan={3} className="px-3 py-5 text-center text-muted">
                        Memuat daftar fallback...
                      </td>
                    </tr>
                  ) : fallbackTokens.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-3 py-5 text-center text-muted">
                        Belum ada data master fallback token.
                      </td>
                    </tr>
                  ) : (
                    fallbackTokens.map((item) => {
                      const canSelect = item.kind === "dynamic" && item.selectable;
                      return (
                        <tr key={item.id} className="hover:bg-surface-hover">
                          <td className="px-3 py-2 font-mono text-foreground">{item.token}</td>
                          <td className="px-3 py-2 text-muted">{item.exampleOutput}</td>
                          <td className="px-3 py-2 text-right">
                            {canSelect ? (
                              <button
                                type="button"
                                onClick={() => {
                                  fallbackModalTarget.setList((prev) =>
                                    prev.map((it, i) =>
                                      i === fallbackModalTarget.idx ? { ...it, default: item.token } : it
                                    )
                                  );
                                  setFallbackModalTarget(null);
                                }}
                                className="rounded border border-border bg-foreground px-2.5 py-0.5 text-[11px] font-medium text-background hover:opacity-90"
                              >
                                Gunakan
                              </button>
                            ) : (
                              <span className="text-[11px] text-faint">didukung teks biasa</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <p className="mt-2.5 text-[11px] text-faint">
              Token yang didukung: YYYY, YY, MMMM, MMM, MM, M, DD, D, HH, H, mm, m, ss, s. Tambah/ubah token di menu Administrator → Fallback Tokens.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
