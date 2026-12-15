"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  DEFAULT_FILTERS,
  ATS_LABEL,
  filtersToParams,
  aiToParams,
  isBroadSearch,
  parseExplorePatch,
  type AtsSource,
  type DiscoverySource,
  type EmployerScanOutcome,
  type DiscoveredOffer,
  type ExploreFilters,
  type ExploreMode,
  type ScanEvent,
} from "@/lib/explore";
import { CHINA_PRESET, EMPLOYER_LABEL, employerRequest } from "@/lib/employer-preset.mjs";
import { makeAiStreamParser, type AiTraceChunk } from "@/lib/explore-ai";
import { MAX_OFFER_LIMIT } from "@/lib/whats-new.mjs";
import { isAbortError, isScannerMissing } from "@/lib/explore-error.mjs";
import { readFeatureModelOverride } from "@/components/ai-model-picker";
import { readFeaturePipelineOverride } from "@/components/prompt-pipeline-picker";
import { postNdjsonXhr } from "@/lib/post-ndjson-xhr.mjs";
import { settledExploreUrl } from "@/lib/explore-url.mjs";
import { createRunOwner } from "@/lib/explore-run.mjs";
import { intlLocale, type T, type Vars } from "@/lib/i18n";

export type ExploreMsg =
  | { kind: "t"; key: string; vars?: Vars; formatCount?: boolean }
  | { kind: "n"; count: number; one: string; other: string }
  | { kind: "raw"; text: string };

function msg(key: string, vars?: Vars, formatCount?: boolean): ExploreMsg {
  return { kind: "t", key, vars, formatCount };
}

function msgN(count: number, one: string, other: string): ExploreMsg {
  return { kind: "n", count, one, other };
}

function rawMsg(text: string): ExploreMsg | null {
  return text ? { kind: "raw", text } : null;
}

export function renderExploreMsg(t: T, m: ExploreMsg | null | undefined): string {
  if (!m) return "";
  if (m.kind === "raw") return m.text;
  if (m.kind === "n") return t.n(m.count, m.one, m.other);
  const vars =
    m.formatCount && typeof m.vars?.n === "number"
      ? { ...m.vars, n: m.vars.n.toLocaleString(intlLocale(t.locale)) }
      : m.vars;
  return t(m.key, vars);
}

function isExploreMsg(v: unknown): v is ExploreMsg {
  if (!v || typeof v !== "object") return false;
  const kind = (v as { kind?: unknown }).kind;
  return kind === "t" || kind === "n" || kind === "raw";
}

export type Phase =
  | "idle"
  | "casting"
  | "scanning"
  | "revealing"
  | "results"
  | "empty-current"
  | "empty-loose"
  | "failed"
  | "degraded"
  | "hunting"
  | "blocked";
export type AiCost = {
  searches: number;
  candidates: number;
  fetches: number;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  costUsd?: number | null;
  costIdr?: number | null;
  exchangeRateIdr?: number;
  provider?: string;
  model?: string;
  priced?: boolean;
};
export type SourceState = {
  state: "queued" | "active" | "swept" | "noisy";
  companies?: number;
  done?: number;
  total?: number;
  matches?: number;
  unreachable?: number;
};

type ExploreCtx = {
  filters: ExploreFilters;
  setFilters: (f: ExploreFilters) => void;
  
  initFilters: (f: ExploreFilters) => void;
  phase: Phase;
  running: boolean;
  offers: DiscoveredOffer[];
  sources: Partial<Record<DiscoverySource, SourceState>>;
  matchCount: number;
  companiesScanned: number;
  companiesAvailable: number;
  capHit: boolean;
  droppedNoDate: number;
  status: ExploreMsg | null;
  employerOutcome: EmployerScanOutcome | null;
  partial: boolean;
  error: ExploreMsg | null;
  
  scannerMissing: boolean;
  profileMissing: boolean;
  portalsMissing: boolean;
  added: Set<string>;
  adding: Set<string>;
  discover: () => Promise<void>;
  
  loadFresh: () => Promise<void>;
  addToPipeline: (offers: DiscoveredOffer[]) => Promise<number>;
  applyPatch: (raw: Record<string, unknown>, opts?: { merge?: boolean; run?: boolean }) => void;
  reset: () => void;

  mode: ExploreMode;
  setMode: (m: ExploreMode) => void;
  aiIntent: string;
  setAiIntent: (s: string) => void;
  discoverAI: (autoPersonalize?: boolean) => Promise<void>;
  aiTrace: AiTraceChunk[];
  aiCost: AiCost;
};

const Ctx = createContext<ExploreCtx | null>(null);
export function useExplore(): ExploreCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useExplore must be used within <ExploreProvider>");
  return c;
}

const RESULTS_KEY = "career-ops:explore-results";
const RESULTS_TTL_MS = 30 * 60 * 1000;
function sortOffersNewestFirst(list: DiscoveredOffer[]): DiscoveredOffer[] {
  return [...list].sort((a, b) => {
    const da = a.postedAt ? Date.parse(`${a.postedAt.slice(0, 10)}T00:00:00Z`) : 0;
    const db = b.postedAt ? Date.parse(`${b.postedAt.slice(0, 10)}T00:00:00Z`) : 0;
    const va = Number.isFinite(da) ? da : 0;
    const vb = Number.isFinite(db) ? db : 0;
    return vb - va;
  });
}
type ResultSnapshot = {
  savedAt?: number;
  v: number;
  mode: ExploreMode;
  phase: Phase;
  offers: DiscoveredOffer[];
  matchCount: number;
  companiesScanned: number;
  companiesAvailable: number;
  capHit: boolean;
  droppedNoDate: number;
  sources: Partial<Record<DiscoverySource, SourceState>>;
  partial: boolean;
  status: ExploreMsg | string | null;
  error: ExploreMsg | string | null;
  scannerMissing: boolean;
  added: string[];
  aiTrace: AiTraceChunk[];
  aiCost: AiCost;
  aiIntent: string;
};

function writeSearchUrl(qs: string) {
  if (typeof window === "undefined") return;
  const url = settledExploreUrl(window.location.pathname, qs);
  if (url) window.history.replaceState(null, "", url);
}

export function ExploreProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [employerOutcome, setEmployerOutcome] = useState<EmployerScanOutcome | null>(null);
  const [filters, setFiltersState] = useState<ExploreFilters>({ ...DEFAULT_FILTERS, ats: [...DEFAULT_FILTERS.ats] });
  const touched = useRef(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [offers, setOffers] = useState<DiscoveredOffer[]>([]);
  const [sources, setSources] = useState<Partial<Record<DiscoverySource, SourceState>>>({});
  const [matchCount, setMatchCount] = useState(0);
  const [companiesScanned, setCompaniesScanned] = useState(0);

  const [companiesAvailable, setCompaniesAvailable] = useState(0);
  const [capHit, setCapHit] = useState(false);
  const [droppedNoDate, setDroppedNoDate] = useState(0);
  const [status, setStatus] = useState<ExploreMsg | null>(null);
  const [partial, setPartial] = useState(false);
  const [error, setError] = useState<ExploreMsg | null>(null);
  const [scannerMissing, setScannerMissing] = useState(false);
  const [profileMissing, setProfileMissing] = useState(false);
  const [portalsMissing, setPortalsMissing] = useState(false);
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState<Set<string>>(new Set());
  const [mode, setModeState] = useState<ExploreMode>("scan");
  const [aiIntent, setAiIntent] = useState("");
  const [aiTrace, setAiTrace] = useState<AiTraceChunk[]>([]);
  const [aiCost, setAiCost] = useState<AiCost>({ searches: 0, candidates: 0, fetches: 0 });
  const runningRef = useRef(false);
  const runs = useRef(createRunOwner());
  const aiIntentRef = useRef(aiIntent);
  aiIntentRef.current = aiIntent;
  const filtersRef = useRef(filters);
  filtersRef.current = filters;

  const setFilters = useCallback((f: ExploreFilters) => {
    touched.current = true;
    filtersRef.current = f;
    setFiltersState(f);
  }, []);
  const initFilters = useCallback((f: ExploreFilters) => {
    if (touched.current) return;
    filtersRef.current = f;
    setFiltersState(f);
  }, []);

  const discover = useCallback(async () => {
    if (runningRef.current) return;
    const f = filtersRef.current;
    if (f.preset === CHINA_PRESET && !f.employers?.length) return;
    const employer = f.preset === CHINA_PRESET;
    try { sessionStorage.removeItem(RESULTS_KEY); } catch {  }
    const run = runs.current.start();
    runningRef.current = true;
    setPhase("casting");
    setEmployerOutcome(null);
    setOffers([]);
    setMatchCount(0);
    setCompaniesScanned(0);
    setCompaniesAvailable(0);
    setCapHit(false);
    setDroppedNoDate(0);
    setPartial(false);
    setError(null);
    setScannerMissing(false);
    setProfileMissing(false);
    setPortalsMissing(false);
    setStatus(msg("Casting the net across the ATS network…"));
    const init: Partial<Record<DiscoverySource, SourceState>> = {};
    for (const a of employer ? f.employers ?? [] : f.ats) init[a] = { state: "queued" };
    setSources(init);

    const acc: DiscoveredOffer[] = [];
    let sawError: ExploreMsg | null = null;
    let sawErrorText = "";
    let aborted = false;
    let sawScannerMissing = false;
    let sawProfileMissing = false;
    let sawPortalsMissing = false;
    let companiesScannedAcc = 0;
    let capHitAcc = false;
    let datasetIssueAcc = false;
    let employerResult: EmployerScanOutcome | null = null;
    let droppedNoDateAcc = 0;
    const handleEvent = (raw: object) => {
      if (!runs.current.owns(run)) return;
      const ev = raw as ScanEvent;
      switch (ev.kind) {
        case "atsStart":
          setPhase("scanning");
          setStatus(msg("Walking {ats} - {n} companies", { ats: ATS_LABEL[ev.ats as AtsSource] ?? ev.ats, n: ev.companies }, true));
          setSources((s) => ({ ...s, [ev.ats]: { ...s[ev.ats as AtsSource], state: "active", companies: ev.companies } }));
          break;
        case "progress":
          setMatchCount((m) => Math.max(m, ev.matches));
          setSources((s) => ({ ...s, [ev.ats]: { ...s[ev.ats as AtsSource], state: "active", done: ev.scanned, total: ev.total } }));
          break;
        case "atsDone":
          setSources((s) => ({ ...s, [ev.ats]: { ...s[ev.ats as AtsSource], state: ev.unreachable > 0 ? "noisy" : "swept", unreachable: ev.unreachable } }));
          break;
        case "offer":
          acc.push(ev.offer);
          setOffers((o) => [...o, ev.offer]);
          setMatchCount((m) => Math.max(m, acc.length));
          break;
        case "done":
          if (Array.isArray(ev.offers)) {
            for (const o of ev.offers) {
              if (!o?.url || acc.some((a) => a.url === o.url)) continue;
              acc.push(o);
            }
            setOffers(sortOffersNewestFirst(acc));
          }
          break;
        case "summary": {
          if (ev.employerOutcome) { employerResult = ev.employerOutcome; setEmployerOutcome(ev.employerOutcome); }
          companiesScannedAcc = ev.companiesScanned;
          setCompaniesScanned(ev.companiesScanned);
          if (typeof ev.companiesAvailable === "number") setCompaniesAvailable(ev.companiesAvailable);
          if (ev.capHit) {
            capHitAcc = true;
            setCapHit(true);
          }
          const datasetIssue =
            (ev.datasetStatus ? Object.values(ev.datasetStatus).some((s) => s !== "ok") : false) ||
            (ev.incomplete?.length ?? 0) > 0;
          if (datasetIssue) datasetIssueAcc = true;
          if (typeof ev.postingsDroppedNoDate === "number" && ev.postingsDroppedNoDate > 0) {
            droppedNoDateAcc = ev.postingsDroppedNoDate;
            setDroppedNoDate(ev.postingsDroppedNoDate);
          }
          if (ev.unreachable > 0 || datasetIssue) setPartial(true);
          break;
        }
        case "error":
          sawErrorText = ev.message;
          sawError = rawMsg(ev.message);
          break;
        default:
          break;
      }
    };

    try {

      const { status: httpStatus, errorBody } = await postNdjsonXhr("/api/explore", employer ? employerRequest(f) : f, handleEvent);
      if (httpStatus >= 400) {
        sawScannerMissing = isScannerMissing(errorBody);
        const bodyMsg =
          errorBody && typeof errorBody === "object" && "error" in errorBody ? errorBody.error : null;
        if (typeof bodyMsg === "string" && bodyMsg) {
          sawErrorText = bodyMsg;
          sawError = rawMsg(bodyMsg);
        } else {
          sawError = sawScannerMissing
            ? msg("The scanner isn't available.")
            : msg("Discovery failed ({status}).", { status: httpStatus });
        }
      }
    } catch (e) {
      aborted = isAbortError(e);
      if (aborted) {
        sawError = msg("Discover was interrupted before it finished. Run it again.");
      } else if (e instanceof Error) {
        sawErrorText = e.message;
        sawError = rawMsg(e.message);
      } else {
        sawError = msg("stream error");
      }
    }

    if (!runs.current.owns(run)) return;
    writeSearchUrl(filtersToParams(f));

    if (employer) {
      runningRef.current = false;

      const outcome: EmployerScanOutcome = employerResult ?? { state: acc.length ? "partial" : "failed", message: `Incomplete scan - ${(f.employers ?? []).map(id => EMPLOYER_LABEL[id]).join(", ")}: ${sawErrorText || "source stream ended before completion"}.` };
      setEmployerOutcome(outcome);
      setStatus(null);
      setPartial(outcome.state !== "complete");
      setMatchCount(acc.length);
      setError(null);
      setPhase(acc.length ? "results" : outcome.state === "failed" ? "failed" : outcome.state === "partial" ? "degraded" : "empty-loose");
      return;
    }

    setSources((s) => {
      const next = { ...s };
      for (const k of Object.keys(next) as AtsSource[]) if (next[k]?.state === "active" || next[k]?.state === "queued") next[k] = { ...next[k]!, state: "swept" };
      return next;
    });

    runningRef.current = false;
    if (acc.length > 0) {

      if (sawError) {
        setPartial(true);
        setError(sawError);
      }
      setMatchCount(acc.length);
      setPhase("revealing");
      setStatus(msgN(acc.length, "{n} fresh role found - free.", "{n} fresh roles found - free."));
      window.setTimeout(() => {
        if (runs.current.owns(run)) setPhase("results");
      }, 850);
    } else if (sawError) {
      setError(sawError);
      setScannerMissing(sawScannerMissing);
      setProfileMissing(sawProfileMissing);
      setPhase("failed");
    } else if (capHitAcc || datasetIssueAcc || droppedNoDateAcc > 0 || companiesScannedAcc === 0) {

      setPhase("degraded");
    } else {
      setPhase(isBroadSearch(f) ? "empty-current" : "empty-loose");
    }
  }, []);

  const loadFresh = useCallback(async () => {
    if (runningRef.current) return;
    const run = runs.current.start();
    runningRef.current = true;
    setPhase("casting");
    setStatus(msg("Loading fresh matches…"));
    setEmployerOutcome(null);
    setOffers([]);
    setMatchCount(0);
    setCompaniesScanned(0);
    setCompaniesAvailable(0);
    setCapHit(false);
    setDroppedNoDate(0);
    setPartial(false);
    setSources({});
    setError(null);
    setPortalsMissing(false);
    try { sessionStorage.removeItem(RESULTS_KEY); } catch {  }
    try {

      const r = await fetch(`/api/whats-new?limit=${MAX_OFFER_LIMIT}`, { cache: "no-store" });
      if (!runs.current.owns(run)) return;
      if (!r.ok) {
        setError(msg("Couldn't load fresh matches ({status}).", { status: r.status }));
        setPhase("failed");
        return;
      }
      const d = await r.json().catch(() => null);
      if (!runs.current.owns(run)) return;
      if (!d || !Array.isArray(d.offers)) {
        setError(msg("Couldn't load fresh matches - unexpected response."));
        setPhase("failed");
        return;
      }
      const list: DiscoveredOffer[] = sortOffersNewestFirst(d.offers);
      setOffers(list);
      const count = Number(d.count);
      setMatchCount(Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : list.length);
      setPhase(list.length > 0 ? "results" : "empty-current");
    } catch (e) {
      if (!runs.current.owns(run)) return;
      setError(e instanceof Error ? rawMsg(e.message) : msg("Couldn't load fresh matches."));
      setPhase("failed");
    } finally {
      if (runs.current.owns(run)) runningRef.current = false;
    }
  }, []);

  const addToPipeline = useCallback(async (list: DiscoveredOffer[]) => {
    const fresh = list.filter((o) => !added.has(o.url));
    if (fresh.length === 0) return 0;
    setAdding((s) => new Set([...s, ...fresh.map((o) => o.url)]));
    try {
      const r = await fetch("/api/explore/add", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ offers: fresh }),
      });
      const d = (await r.json()) as { added?: number; error?: string };
      if (d.error || !r.ok) {
        setError(d.error ? rawMsg(d.error) : msg("Couldn't add roles to Inbox ({status}).", { status: r.status }));
        return 0;
      }
      if (!d.added || d.added <= 0) {
        setError(msg("Role is already in your Inbox or scan history."));
        return 0;
      }
      setError(null);
      if (d.added && d.added > 0) {
        setAdded((s) => new Set([...s, ...fresh.map((o) => o.url)]));

        router.refresh();
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("co-job-done", { detail: { kind: "explore-add" } }));
        }
      }
      return d.added ?? 0;
    } catch {
      return 0;
    } finally {
      setAdding((s) => {
        const next = new Set(s);
        for (const o of fresh) next.delete(o.url);
        return next;
      });
    }
  }, [added, router]);

  const applyPatch = useCallback((raw: Record<string, unknown>, opts?: { merge?: boolean; run?: boolean }) => {
    const next = parseExplorePatch(raw, filtersRef.current, opts?.merge ?? false);
    setFilters(next);
    filtersRef.current = next;
    if (opts?.run) void discover();
  }, [discover]);

  const reset = useCallback(() => {
    runs.current.invalidate();
    runningRef.current = false;
    setPhase("idle");
    setEmployerOutcome(null);
    setOffers([]);
    setSources({});
    setMatchCount(0);
    setCompaniesScanned(0);
    setStatus(null);
    setPartial(false);
    setError(null);
    setScannerMissing(false);
    setProfileMissing(false);
    setPortalsMissing(false);
    setAiTrace([]);
    setAiCost({ searches: 0, candidates: 0, fetches: 0 });
    try {
      sessionStorage.removeItem(RESULTS_KEY);
    } catch {
      
    }
  }, []);

  const discoverAI = useCallback(async (autoPersonalize = true) => {
    if (runningRef.current) return;
    const intent = aiIntentRef.current.trim();
    if (!intent && !autoPersonalize) return;
    let cliId: string | null = null;
    try {
      cliId = JSON.parse(localStorage.getItem("career-ops:config") || "{}").cliId || null;
    } catch {
      cliId = null;
    }
    if (!cliId) {
      try {
        const res = await fetch("/api/assistant", { cache: "no-store" });
        if (res.ok) {
          const info = (await res.json()) as { cliId?: string | null; hasApiKey?: boolean };
          if (info?.cliId) cliId = info.cliId;
          else if (info?.hasApiKey) cliId = "direct-api";
        }
      } catch {
      }
    }
    if (!cliId) {
      setPhase("blocked");
      return;
    }
    try { sessionStorage.removeItem(RESULTS_KEY); } catch {  }
    const run = runs.current.start();
    runningRef.current = true;
    setPhase("casting");
    setEmployerOutcome(null);
    setOffers([]);
    setMatchCount(0);
    setAiTrace([]);
    setAiCost({ searches: 0, candidates: 0, fetches: 0 });
    setError(null);
    setScannerMissing(false);
    setProfileMissing(false);
    setPortalsMissing(false);
    setStatus(msg("Casting across the open web…"));

    const parser = makeAiStreamParser();

    const acc: DiscoveredOffer[] = [];
    let sawError: ExploreMsg | null = null;
    let aborted = false;
    let sawScannerMissing = false;
    let sawProfileMissing = false;
    let sawPortalsMissing = false;
    const handle = (chunks: AiTraceChunk[]) => {
      if (!runs.current.owns(run)) return;
      for (const ch of chunks) {
        if (ch.kind === "offer") {
          acc.push(ch.offer);
          setOffers((o) => [...o, ch.offer]);
          setMatchCount(acc.length);
          setAiCost((c) => ({ ...c, candidates: acc.length }));
          setPhase("hunting");
        } else {
          setAiTrace((t) => [...t, ch]);
          if (ch.kind === "narration") {
            const s = (ch.text.match(/\bsearch(ing|ed)?\b/gi) || []).length;
            const f = (ch.text.match(/\bfetch(ing|ed)?\b/gi) || []).length;
            if (s || f) setAiCost((c) => ({ ...c, searches: c.searches + s, fetches: c.fetches + f }));
            setPhase((p) => (p === "casting" ? "hunting" : p));
          }
        }
      }
    };

    try {
      const r = await fetch("/api/explore/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: intent, autoPersonalize, cliId, ...readFeatureModelOverride("explore-ai"), ...readFeaturePipelineOverride("explore_discover") }),
      });
      if (r.status === 404) {
        if (!runs.current.owns(run)) return;
        writeSearchUrl(aiToParams(intent || "personalized"));
        runningRef.current = false;
        setPhase("blocked");
        return;
      }

      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        sawScannerMissing = isScannerMissing(d);
        sawProfileMissing = d?.code === "PROFILE_MISSING";
        sawPortalsMissing = d?.code === "PORTALS_MISSING";
        sawError = d.error
          ? rawMsg(String(d.error))
          : sawScannerMissing
            ? msg("AI search isn't available.")
            : msg("AI search failed ({status}).", { status: r.status });
      } else if (!r.body) {
        sawError = msg("No response stream.");
      } else {
        const reader = r.body.getReader();
        const dec = new TextDecoder();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          handle(parser.feed(dec.decode(value, { stream: true })));
        }
        handle(parser.flush());
      }
    } catch (e) {
      aborted = isAbortError(e);
      if (!aborted) sawError = e instanceof Error ? rawMsg(e.message) : msg("stream error");
    }

    if (!runs.current.owns(run)) return;
    writeSearchUrl(aiToParams(intent || "personalized"));
    runningRef.current = false;
    if (acc.length > 0) {
      setMatchCount(acc.length);
      setPhase("revealing");
      setStatus(msgN(acc.length, "{n} candidate found.", "{n} candidates found."));
      window.setTimeout(() => {
        if (runs.current.owns(run)) setPhase("results");
      }, 850);
    } else if (aborted) {
      setPhase("idle");
      setStatus(null);
    } else if (sawError) {
      setError(sawError);
      setScannerMissing(sawScannerMissing);
      setProfileMissing(sawProfileMissing);
      setPortalsMissing(sawPortalsMissing);
      setPhase("failed");
    } else {
      setPhase("empty-loose");
    }
  }, []);

  const setMode = useCallback((m: ExploreMode) => {
    runs.current.invalidate();
    runningRef.current = false;

    setPhase((p) => {
      if (p === "revealing") return "results";
      if (p === "casting" || p === "scanning" || p === "hunting") return "idle";
      return p;
    });
    setModeState(m);
  }, []);

  useEffect(() => {
    if (runningRef.current) return;
    let snap: ResultSnapshot | null = null;
    try {
      snap = JSON.parse(sessionStorage.getItem(RESULTS_KEY) || "null") as ResultSnapshot | null;
    } catch {
      snap = null;
    }
    if (!snap || snap.v !== 1 || !Array.isArray(snap.offers)) return;
    if (!snap.savedAt || Date.now() - snap.savedAt > RESULTS_TTL_MS) {
      try { sessionStorage.removeItem(RESULTS_KEY); } catch {  }
      return;
    }

    if ("employerOutcome" in snap && snap.employerOutcome) {
      try { sessionStorage.removeItem(RESULTS_KEY); } catch {  }
      return;
    }
    setModeState(snap.mode === "ai" ? "ai" : "scan");
    setEmployerOutcome(null);
    setOffers(snap.offers);
    setMatchCount(typeof snap.matchCount === "number" ? snap.matchCount : snap.offers.length);
    setCompaniesScanned(snap.companiesScanned ?? 0);
    setCompaniesAvailable(snap.companiesAvailable ?? 0);
    setCapHit(!!snap.capHit);
    setDroppedNoDate(snap.droppedNoDate ?? 0);
    setSources(snap.sources ?? {});
    setPartial(!!snap.partial);
    setStatus(isExploreMsg(snap.status) ? snap.status : typeof snap.status === "string" ? rawMsg(snap.status) : null);
    setError(isExploreMsg(snap.error) ? snap.error : typeof snap.error === "string" ? rawMsg(snap.error) : null);
    setScannerMissing(!!snap.scannerMissing);
    setAdded(new Set(Array.isArray(snap.added) ? snap.added : []));
    setAiTrace(Array.isArray(snap.aiTrace) ? snap.aiTrace : []);
    setAiCost(snap.aiCost ?? { searches: 0, candidates: 0, fetches: 0 });
    if (typeof snap.aiIntent === "string") setAiIntent(snap.aiIntent);

    const RUNNING = new Set<Phase>(["casting", "scanning", "revealing", "hunting"]);
    setPhase(RUNNING.has(snap.phase) ? (snap.offers.length ? "results" : "idle") : snap.phase);
  }, []);

  useEffect(() => {
    const SETTLED = new Set<Phase>(["results", "empty-current", "empty-loose", "failed", "degraded", "blocked"]);
    if (!SETTLED.has(phase)) return;

    if (employerOutcome) {
      try { sessionStorage.removeItem(RESULTS_KEY); } catch {  }
      return;
    }
    try {
      const snap: ResultSnapshot = {
        v: 1, savedAt: Date.now(), mode, phase, offers, matchCount, companiesScanned, companiesAvailable, capHit, droppedNoDate, sources,
        partial, status, error, scannerMissing, added: [...added], aiTrace, aiCost, aiIntent,
      };
      sessionStorage.setItem(RESULTS_KEY, JSON.stringify(snap));
    } catch {
      
    }
  }, [phase, mode, offers, matchCount, companiesScanned, companiesAvailable, capHit, droppedNoDate, sources, partial, status, employerOutcome, error, scannerMissing, added, aiTrace, aiCost, aiIntent]);

  const value = useMemo(
    () => ({
      filters, setFilters, initFilters, phase,
      running: phase === "casting" || phase === "scanning" || phase === "revealing" || phase === "hunting",
      offers, sources, matchCount, companiesScanned, companiesAvailable, capHit, droppedNoDate, status, employerOutcome, partial, error, scannerMissing, profileMissing, portalsMissing, added, adding,
      discover, loadFresh, addToPipeline, applyPatch, reset,
      mode, setMode, aiIntent, setAiIntent, discoverAI, aiTrace, aiCost,
    }),
    [filters, setFilters, initFilters, phase, offers, sources, matchCount, companiesScanned, companiesAvailable, capHit, droppedNoDate, status, employerOutcome, partial, error, scannerMissing, profileMissing, portalsMissing, added, adding, discover, loadFresh, addToPipeline, applyPatch, reset, mode, setMode, aiIntent, discoverAI, aiTrace, aiCost],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
