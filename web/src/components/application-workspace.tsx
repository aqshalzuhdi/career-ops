"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileText,
  Loader2,
  RefreshCw,
  Search,
  Target,
  X,
} from "@/components/icons";
import { cn } from "@/lib/cn";
import { selectApplicationKit } from "@/lib/application-kit-selection.mjs";
import { AiModelPicker, readFeatureModelOverride } from "@/components/ai-model-picker";
import { PromptPipelinePicker, readFeaturePipelineOverride } from "@/components/prompt-pipeline-picker";

type Outreach = {
  linkedinRecruiterNote?: string;
  linkedinHiringManagerMessage?: string;
  referralRequestMessage?: string;
  hiringManagerColdEmailSubject?: string;
  hiringManagerColdEmail?: string;
  postApplicationEmailSubject?: string;
  postApplicationEmail?: string;
};

type StarStory = {
  requirement: string;
  storyTitle: string;
  situation: string;
  task: string;
  action: string;
  result: string;
  reflection: string;
};

type RoleSummary = {
  archetype?: string;
  domain?: string;
  function?: string;
  seniority?: string;
  remote?: string;
  teamSize?: string;
  cultureScreen?: string;
  tldr?: string;
};

type CvMatch = {
  requirement: string;
  match: string;
  source: string;
};

type GapDetail = {
  gap: string;
  severity: string;
  mitigation: string;
};

type InterviewIntel = {
  recommendedCaseStudy?: string;
  redFlagQuestion?: string;
  answerStrategy?: string;
};

type Answer = {
  question: string;
  answer: string;
  needsConfirmation?: boolean;
};

type Kit = {
  id: string;
  company: string;
  role: string;
  createdAt: string;
  appliedAt: string | null;
  jobDescription?: string;
  formQuestions?: string;
  fitSummary: string;
  matchScore: number | null;
  gaps: string[];
  answers: Answer[];
  coverLetter: string;
  coverLetterUsed?: string;
  tailoredCvMarkdown: string;
  cvFile: string;
  cvFileUsed?: string;
  outreach?: Outreach;
  starStories?: StarStory[];
  roleSummary?: RoleSummary;
  cvMatches?: CvMatch[];
  gapsDetailed?: GapDetail[];
  interviewIntel?: InterviewIntel;
  keywords?: string[];
  trackerNum?: number;
  reportLink?: string;
  cvPdfFile?: string;
  coverLetterPdfFile?: string;
  pdfError?: string;
  usage?: { provider?: string; model?: string; totalTokens?: number } | null;
  _optimistic?: boolean;
  _pendingAction?: "generating" | "apply" | "pipeline";
};

type HistoryFilter = "all" | "applied" | "pipeline" | "prepared";

const CONFIG_KEY = "career-ops:config";
const PAGE_SIZE = 6;

const LOADING_STEPS = [
  "1/4 Analysing job requirements & extracting keywords...",
  "2/4 Evaluating fit against candidate profile and CV experience...",
  "3/4 Tailoring ATS CV & building STAR+R stories...",
  "4/4 Drafting cover letter & outreach toolkit...",
  "Finalizing application kit & checking formatting...",
];

function extractOptimisticLabel(rawJd: string): { company: string; role: string } {
  const firstLine = rawJd
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  if (!firstLine) {
    return { company: "New application", role: "Generating kit..." };
  }
  const clean = firstLine.replace(/^#+\s*/, "").slice(0, 60);
  return { company: clean, role: "Generating kit..." };
}

function getKitStatus(k: Kit): Exclude<HistoryFilter, "all"> {
  if (k.appliedAt) return "applied";
  if (k.trackerNum) return "pipeline";
  return "prepared";
}

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString();
}

export function ApplicationWorkspace() {
  const [mounted, setMounted] = useState(false);
  const [jd, setJd] = useState("");
  const [questions, setQuestions] = useState("");
  const [kits, setKits] = useState<Kit[]>([]);
  const [loadingKits, setLoadingKits] = useState(true);
  const [kitsLoadError, setKitsLoadError] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, Kit>>({});
  const [kit, setKit] = useState<Kit | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadingStep, setLoadingStep] = useState(0);
  const [completed, setCompleted] = useState(false);
  const [markingApplied, setMarkingApplied] = useState(false);
  const [addingPipeline, setAddingPipeline] = useState(false);
  const [error, setError] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<HistoryFilter>("all");
  const [page, setPage] = useState(1);

  const announce = useCallback((msg: string) => {
    setAnnouncement(msg);
  }, []);

  const loadKits = useCallback(async () => {
    setLoadingKits(true);
    setKitsLoadError(false);
    try {
      const res = await fetch("/api/application-kit");
      if (!res.ok) throw new Error("Failed to load saved kits");
      const d = await res.json();
      setKits((prev) => {
        const incoming: Kit[] = d.kits || [];
        const map = new Map<string, Kit>();
        for (const k of incoming) map.set(k.id, k);
        for (const k of prev) {
          if (k._optimistic || !map.has(k.id)) map.set(k.id, k);
        }
        return Array.from(map.values());
      });
    } catch {
      setKitsLoadError(true);
    } finally {
      setLoadingKits(false);
    }
  }, []);

  useEffect(() => {
    setMounted(true);
    loadKits();
  }, [loadKits]);

  const updateActiveKit = useCallback((updated: Kit) => {
    setKit(updated);
    setDrafts((prev) => ({ ...prev, [updated.id]: updated }));
  }, []);

  const historyCounts = useMemo(() => {
    let applied = 0;
    let pipeline = 0;
    let prepared = 0;
    for (const item of kits) {
      const st = getKitStatus(drafts[item.id] || item);
      if (st === "applied") applied += 1;
      else if (st === "pipeline") pipeline += 1;
      else prepared += 1;
    }
    return { all: kits.length, applied, pipeline, prepared };
  }, [kits, drafts]);

  const filteredKits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return kits.filter((item) => {
      const display = drafts[item.id] || item;
      if (statusFilter !== "all" && getKitStatus(display) !== statusFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        display.company,
        display.role,
        display.fitSummary,
        display.trackerNum ? `#${display.trackerNum}` : "",
        ...(display.keywords || []),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [kits, drafts, searchQuery, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredKits.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const paginatedKits = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredKits.slice(start, start + PAGE_SIZE);
  }, [filteredKits, safePage]);

  const rangeStart = filteredKits.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(safePage * PAGE_SIZE, filteredKits.length);

  if (!mounted) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
        <div className="h-9 w-60 motion-safe:animate-pulse rounded-md bg-surface" />
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <div className="h-72 motion-safe:animate-pulse rounded-md bg-surface" />
          <div className="h-72 motion-safe:animate-pulse rounded-md bg-surface" />
        </div>
      </div>
    );
  }

  async function generate() {
    if (busy || !jd.trim()) return;
    setBusy(true);
    setCompleted(false);
    setError("");
    setLoadingStep(0);
    announce("Generating application kit. Analysing job requirements...");

    const tempId = `optimistic-${Date.now()}`;
    const optimisticMeta = extractOptimisticLabel(jd);
    const optimisticKit: Kit = {
      id: tempId,
      company: optimisticMeta.company,
      role: optimisticMeta.role,
      createdAt: new Date().toISOString(),
      appliedAt: null,
      jobDescription: jd,
      formQuestions: questions,
      fitSummary: "",
      matchScore: null,
      gaps: [],
      answers: [],
      coverLetter: "",
      tailoredCvMarkdown: "",
      cvFile: "",
      _optimistic: true,
      _pendingAction: "generating",
    };

    setKits((old) => [optimisticKit, ...old]);
    setSearchQuery("");
    setStatusFilter("all");
    setPage(1);

    let step = 0;
    const interval = setInterval(() => {
      step = Math.min(LOADING_STEPS.length - 1, step + 1);
      setLoadingStep(step);
      announce(LOADING_STEPS[step]);
    }, 3500);

    let cliId = "";
    try {
      cliId = JSON.parse(localStorage.getItem(CONFIG_KEY) || "{}").cliId || "";
    } catch {}

    try {
      const res = await fetch("/api/application-kit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jobDescription: jd,
          formQuestions: questions,
          cliId: cliId || "direct-api",
          ...readFeatureModelOverride("application-kit"),
          ...readFeaturePipelineOverride("application_kit"),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.kit) {
        setKits((old) => old.filter((k) => k.id !== tempId));
        const errText = data.error || "Could not generate the application kit.";
        setError(errText);
        announce(`Error: ${errText}`);
        return;
      }
      setKit(data.kit);
      setDrafts((prev) => ({ ...prev, [data.kit.id]: data.kit }));
      setKits((old) => [data.kit, ...old.filter((k) => k.id !== tempId && k.id !== data.kit.id)]);
      setCompleted(true);
      announce("Application kit ready!");
      setTimeout(() => setCompleted(false), 4000);
    } catch (err: unknown) {
      setKits((old) => old.filter((k) => k.id !== tempId));
      const errText = err instanceof Error ? err.message : "Generation failed. Please try again.";
      setError(errText);
      announce(`Error: ${errText}`);
    } finally {
      clearInterval(interval);
      setBusy(false);
    }
  }

  async function syncToPipeline(action: "apply" | "pipeline") {
    if (!kit || kit._optimistic || markingApplied || addingPipeline) return;
    const submittedId = kit.id;
    const prevKitSnapshot = kit;
    const prevKitsSnapshot = kits;
    const prevDraftSnapshot = drafts[submittedId];
    const optimisticAppliedAt = action === "apply" ? kit.appliedAt || new Date().toISOString() : kit.appliedAt;

    if (action === "apply") setMarkingApplied(true);
    else setAddingPipeline(true);
    setError("");
    announce(action === "apply" ? "Marking application as applied..." : "Adding application to pipeline...");

    const applyOptimisticPatch = (target: Kit): Kit => ({
      ...target,
      appliedAt: optimisticAppliedAt,
      _pendingAction: action,
    });

    setKit((current) => (current && current.id === submittedId ? applyOptimisticPatch(current) : current));
    setKits((old) => old.map((k) => (k.id === submittedId ? applyOptimisticPatch(k) : k)));
    setDrafts((prev) => {
      const existing = prev[submittedId];
      if (!existing) return prev;
      return { ...prev, [submittedId]: applyOptimisticPatch(existing) };
    });

    const rollback = (errText: string) => {
      setKit((current) => (current && current.id === submittedId ? prevKitSnapshot : current));
      setKits(prevKitsSnapshot);
      setDrafts((prev) => {
        if (!prevDraftSnapshot) {
          const next = { ...prev };
          delete next[submittedId];
          return next;
        }
        return { ...prev, [submittedId]: prevDraftSnapshot };
      });
      setError(errText);
      announce(`Error: ${errText}`);
    };

    try {
      const res = await fetch("/api/application-kit", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: kit.id,
          action,
          jobDescription: jd || kit.jobDescription,
          coverLetter: kit.coverLetter,
          answers: kit.answers,
          cvFile: kit.cvFile,
          outreach: kit.outreach,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.kit) {
        const errText =
          data.error ||
          (action === "apply"
            ? "Could not mark the application as applied."
            : "Could not add application to pipeline.");
        rollback(errText);
        return;
      }

      const mergeConfirmed = (target: Kit): Kit => ({
        ...target,
        appliedAt: data.kit.appliedAt,
        trackerNum: data.kit.trackerNum,
        reportLink: data.kit.reportLink,
        jobDescription: data.kit.jobDescription ?? target.jobDescription,
        _pendingAction: undefined,
      });

      setKits((old) => old.map((k) => (k.id === data.kit.id ? { ...k, ...data.kit, _pendingAction: undefined } : k)));
      setKit((current) => (current && current.id === submittedId ? mergeConfirmed(current) : current));
      setDrafts((prev) => {
        const existing = prev[submittedId];
        if (!existing) return prev;
        return { ...prev, [submittedId]: mergeConfirmed(existing) };
      });

      announce(
        action === "apply"
          ? "Application successfully marked as applied and synchronized with tracker."
          : "Application added to pipeline with full details.",
      );
    } catch {
      const errText =
        action === "apply"
          ? "Could not mark the application as applied."
          : "Could not add application to pipeline.";
      rollback(errText);
    } finally {
      setMarkingApplied(false);
      setAddingPipeline(false);
    }
  }

  async function markApplied() {
    return syncToPipeline("apply");
  }

  function updateAnswer(index: number, answer: string) {
    if (!kit) return;
    const answers = Array.isArray(kit.answers) ? kit.answers : [];
    const updated = { ...kit, answers: answers.map((a, i) => (i === index ? { ...a, answer } : a)) };
    updateActiveKit(updated);
  }

  function selectKit(k: Kit) {
    if (k._optimistic) return;
    const selection = selectApplicationKit({ activeKit: kit, drafts, savedKit: k });
    setDrafts(selection.drafts);
    setKit(selection.kit);
    setJd(selection.kit.jobDescription || "");
    setQuestions(selection.kit.formQuestions || "");
    announce(`Viewing kit for ${selection.kit.company} - ${selection.kit.role}`);
    const kitEl = document.getElementById("application-kit-view");
    if (kitEl) {
      kitEl.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  const filterChips: Array<{ id: HistoryFilter; label: string; count: number }> = [
    { id: "all", label: "All", count: historyCounts.all },
    { id: "applied", label: "Applied", count: historyCounts.applied },
    { id: "pipeline", label: "Pipeline", count: historyCounts.pipeline },
    { id: "prepared", label: "Prepared", count: historyCounts.prepared },
  ];

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 max-sm:pb-24 sm:px-6 sm:py-10">
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      <div className="max-w-2xl">
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-brand-text">one simple workflow</p>
        <h1 className="mt-1.5 font-display text-2xl text-landing sm:mt-2 sm:text-4xl">Prepare an application</h1>
        <p className="mt-1.5 text-sm text-muted">
          Paste the job description and application questions to generate a tailored kit, outreach drafts, and tracker entry.
        </p>
      </div>

      <div className="mt-5 grid gap-3.5 sm:mt-7 sm:gap-4 lg:grid-cols-2">
        <label
          htmlFor="workspace-jd-input"
          className="rounded-md border border-border bg-surface p-3.5 text-sm font-medium sm:p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <span>1. Job description</span>
            {jd.trim() && (
              <span className="font-mono text-[11px] font-normal tabular-nums text-muted">
                {jd.trim().length.toLocaleString()} chars
              </span>
            )}
          </div>
          <textarea
            id="workspace-jd-input"
            aria-label="Job description"
            value={jd}
            onChange={(e) => {
              setJd(e.target.value);
              setCompleted(false);
              setError("");
            }}
            rows={10}
            placeholder="Paste the complete job description..."
            className="mt-2 min-h-[180px] w-full resize-y rounded-md border border-border bg-background/70 p-3 text-base font-normal outline-none focus:border-brand/60 sm:min-h-[260px] sm:text-sm"
          />
        </label>
        <label
          htmlFor="workspace-questions-input"
          className="rounded-md border border-border bg-surface p-3.5 text-sm font-medium sm:p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <span>2. Application questions</span>
            <span className="text-[11px] font-normal text-muted">Optional</span>
          </div>
          <textarea
            id="workspace-questions-input"
            aria-label="Application questions"
            value={questions}
            onChange={(e) => {
              setQuestions(e.target.value);
              setCompleted(false);
              setError("");
            }}
            rows={10}
            placeholder="Paste the form questions and dropdown options..."
            className="mt-2 min-h-[140px] w-full resize-y rounded-md border border-border bg-background/70 p-3 text-base font-normal outline-none focus:border-brand/60 sm:min-h-[260px] sm:text-sm"
          />
        </label>
      </div>

      <div className="mt-4 flex flex-col gap-3 rounded-md border border-border bg-surface p-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:p-3.5">
        <button
          type="button"
          onClick={generate}
          disabled={busy || !jd.trim()}
          className={cn(
            "inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-md px-5 py-2.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto",
            completed ? "bg-success text-white hover:bg-success" : "bg-brand text-brand-foreground hover:bg-brand-200",
          )}
        >
          {busy ? (
            <Loader2 className="size-4 shrink-0 motion-safe:animate-spin" />
          ) : completed ? (
            <Check className="size-4 shrink-0 text-white" />
          ) : (
            <Target className="size-4 shrink-0" />
          )}
          <span className="truncate">
            {busy ? LOADING_STEPS[loadingStep] : completed ? "Application kit ready!" : "Analyze and prepare everything"}
          </span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <AiModelPicker featureKey="application-kit" compact />
          <PromptPipelinePicker slot="application_kit" compact />
        </div>
      </div>

      {busy && (
        <p className="mt-2 text-xs text-muted motion-safe:animate-pulse">
          Processing AI pipeline. Your draft entry is already queued in history below.
        </p>
      )}

      {error && (
        <div
          role="alert"
          aria-live="assertive"
          className="mt-3 rounded-md border border-destructive-border bg-destructive-soft p-3 text-sm text-destructive"
        >
          {error}
        </div>
      )}

      {kit && (
        <div id="application-kit-view">
          <KitView
            kit={kit}
            updateActiveKit={updateActiveKit}
            updateAnswer={updateAnswer}
            markApplied={markApplied}
            markingApplied={markingApplied}
            addToPipeline={() => syncToPipeline("pipeline")}
            addingPipeline={addingPipeline}
            announce={announce}
          />
        </div>
      )}

      {(kits.length > 0 || loadingKits || kitsLoadError) && (
        <section className="mt-10 border-t border-border pt-8 sm:mt-12">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-[0.14em] text-muted tabular-nums">
              Saved applications ({kits.length})
            </h2>
            {kit && (
              <span className="truncate text-xs text-muted">
                Viewing: <strong className="font-medium text-brand-text">{kit.company} · {kit.role}</strong>
              </span>
            )}
          </div>

          <div className="mt-4 flex flex-col gap-3 rounded-md border border-border bg-surface p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Search company, role, keyword, or #tracker..."
                aria-label="Search saved applications"
                className="w-full rounded-md border border-border bg-background/70 py-2 pl-9 pr-8 text-sm outline-none focus:border-brand/60"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setPage(1);
                  }}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer rounded p-1 text-muted hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter applications by status">
              {filterChips.map((chip) => {
                const active = statusFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => {
                      setStatusFilter(chip.id);
                      setPage(1);
                    }}
                    className={cn(
                      "inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors tabular-nums",
                      active
                        ? "border-brand bg-brand/10 text-brand-text"
                        : "border-border bg-background/60 text-muted hover:border-brand/40 hover:text-foreground",
                    )}
                  >
                    <span>{chip.label}</span>
                    <span className="font-mono text-[10px] opacity-80">{chip.count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {loadingKits && (
            <div className="mt-3 flex items-center gap-2 text-xs text-muted">
              <Loader2 className="size-3.5 motion-safe:animate-spin" />
              Loading saved applications...
            </div>
          )}

          {kitsLoadError && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive-border bg-destructive-soft p-3 text-xs text-destructive">
              <span>Could not load saved applications.</span>
              <button
                type="button"
                onClick={loadKits}
                className="inline-flex cursor-pointer items-center gap-1 font-semibold text-destructive underline"
              >
                <RefreshCw className="size-3" /> Retry
              </button>
            </div>
          )}

          {!loadingKits && filteredKits.length === 0 ? (
            <div className="mt-3 rounded-md border border-border bg-surface p-6 text-center text-sm text-muted">
              <p>No saved applications match your current search or filter.</p>
              {(searchQuery || statusFilter !== "all") && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setStatusFilter("all");
                    setPage(1);
                  }}
                  className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:border-brand/40"
                >
                  Reset filters
                </button>
              )}
            </div>
          ) : (
            <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
              {paginatedKits.map((k) => {
                const activeDraft = drafts[k.id];
                const displayKit = activeDraft || k;
                const isSelected = kit?.id === k.id;
                const hasUnsavedEdits = Boolean(activeDraft);
                const isGenerating = Boolean(displayKit._optimistic);
                const isSyncing = Boolean(displayKit._pendingAction && !displayKit._optimistic);
                const dateLabel = displayKit.appliedAt
                  ? `Applied ${formatShortDate(displayKit.appliedAt)}`
                  : `Prepared ${formatShortDate(displayKit.createdAt)}`;

                return (
                  <button
                    key={k.id}
                    type="button"
                    disabled={isGenerating}
                    onClick={() => selectKit(k)}
                    className={cn(
                      "relative min-w-0 rounded-md border p-3.5 text-left transition-colors sm:p-4",
                      isGenerating
                        ? "cursor-wait border-dashed border-brand/50 bg-brand/5"
                        : isSelected
                          ? "cursor-pointer border-brand bg-brand/10 ring-1 ring-brand/40"
                          : "cursor-pointer border-border bg-surface hover:border-brand/40",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div
                          className={cn(
                            "truncate text-sm",
                            isSelected ? "font-semibold text-brand-text" : "font-medium text-foreground",
                          )}
                        >
                          {displayKit.company || "Application"}
                        </div>
                        <div className="mt-0.5 truncate text-xs text-muted">{displayKit.role || "Role"}</div>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                        {isGenerating && (
                          <span className="inline-flex items-center gap-1 rounded border border-brand/30 bg-brand/10 px-1.5 py-0.5 text-[10px] font-medium text-brand-text">
                            <Loader2 className="size-2.5 motion-safe:animate-spin" /> Generating
                          </span>
                        )}
                        {isSyncing && (
                          <span className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-muted">
                            <Loader2 className="size-2.5 motion-safe:animate-spin" /> Syncing
                          </span>
                        )}
                        {hasUnsavedEdits && !isGenerating && (
                          <span className="rounded border border-warning/30 bg-warning-soft px-1.5 py-0.5 text-[10px] font-medium text-warning">
                            Draft
                          </span>
                        )}
                        {isSelected && (
                          <span className="inline-flex items-center gap-1 rounded bg-brand px-1.5 py-0.5 text-[10px] font-semibold text-brand-foreground">
                            <Check className="size-2.5" /> Active
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-2 text-[11px] text-muted">
                      <span className={cn(displayKit.appliedAt && "font-medium text-success")}>
                        {isGenerating ? "Pending AI result..." : dateLabel}
                      </span>
                      <div className="flex items-center gap-2">
                        {displayKit.trackerNum && (
                          <span className="rounded border border-border bg-background/70 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted">
                            #{displayKit.trackerNum}
                          </span>
                        )}
                        {displayKit.matchScore !== null && (
                          <span className="font-mono text-[11px] font-medium tabular-nums text-brand-text">
                            {displayKit.matchScore}/5 Match
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {filteredKits.length > PAGE_SIZE && (
            <div className="mt-4 flex flex-col gap-2.5 border-t border-border/60 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-muted tabular-nums">
                Showing <strong className="font-medium text-foreground">{rangeStart}</strong> to{" "}
                <strong className="font-medium text-foreground">{rangeEnd}</strong> of{" "}
                <strong className="font-medium text-foreground">{filteredKits.length}</strong> applications
              </p>
              <div className="flex items-center justify-between gap-2 sm:justify-end">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={safePage <= 1}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-brand/40 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ChevronLeft className="size-3.5" /> Prev
                </button>
                <span className="font-mono text-xs tabular-nums text-muted">
                  Page {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={safePage >= totalPages}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-brand/40 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Next <ChevronRight className="size-3.5" />
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function slugify(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "document";
}

function KitView({
  kit,
  updateActiveKit,
  updateAnswer,
  markApplied,
  markingApplied,
  addToPipeline,
  addingPipeline,
  announce,
}: {
  kit: Kit;
  updateActiveKit: (k: Kit) => void;
  updateAnswer: (i: number, v: string) => void;
  markApplied: () => void;
  markingApplied: boolean;
  addToPipeline: () => void;
  addingPipeline: boolean;
  announce: (msg: string) => void;
}) {
  const companySlug = slugify(kit.company || "application");
  const roleSlug = slugify(kit.role || "role");
  const outreach = kit.outreach;
  const starStories = kit.starStories || [];
  const roleSummary = kit.roleSummary;
  const cvMatches = kit.cvMatches || [];
  const gapsDetailed = kit.gapsDetailed || [];
  const interviewIntel = kit.interviewIntel;
  const keywords = kit.keywords || [];
  const hasGaps = (kit.gaps && kit.gaps.length > 0) || gapsDetailed.length > 0;
  const showMatrixPanel = cvMatches.length > 0 || hasGaps || keywords.length > 0;

  return (
    <section className="mt-8 space-y-5 border-t border-border pt-7 sm:mt-10 sm:space-y-6 sm:pt-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {kit.matchScore !== null && (
              <span className="rounded border border-brand/40 bg-brand/10 px-2 py-0.5 font-mono text-xs font-medium tabular-nums text-brand-text">
                {kit.matchScore}/5 · {kit.matchScore >= 4 ? "Recommended" : kit.matchScore >= 3 ? "Consider" : "Weak match"}
              </span>
            )}
            {kit.usage?.totalTokens ? (
              <span className="rounded border border-border bg-surface px-2 py-0.5 font-mono text-[11px] tabular-nums text-muted">
                {kit.usage.model || kit.usage.provider || "AI"} · {kit.usage.totalTokens.toLocaleString()} tok
              </span>
            ) : null}
          </div>
          <h2 className="mt-1.5 break-words font-display text-2xl text-landing sm:text-3xl">
            {kit.company} · {kit.role}
          </h2>
          {kit.fitSummary && (
            <div className="mt-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-faint">
                Model-generated fit summary · unverified
              </p>
              <p className="mt-1 text-sm text-muted">{kit.fitSummary}</p>
            </div>
          )}
        </div>
        {kit.appliedAt ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-success/30 bg-success-soft px-3 py-1.5 text-xs font-medium text-success sm:text-sm">
              {kit._pendingAction === "apply" && <Loader2 className="size-3.5 motion-safe:animate-spin" />}
              <Check className="size-3.5" />
              Applied {formatShortDate(kit.appliedAt)} · Tracker &amp; Follow-up Linked
            </span>
            {kit.trackerNum && (
              <a
                href={`/pipeline/${kit.trackerNum}`}
                className="rounded-md border border-brand/40 bg-brand-soft px-3 py-1.5 text-xs font-medium text-brand-text hover:bg-brand-soft/80"
              >
                Open in Pipeline #{kit.trackerNum} →
              </a>
            )}
            <a
              href="/followups"
              className="rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-muted hover:text-foreground"
            >
              Follow-ups →
            </a>
          </div>
        ) : (
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
            {kit.trackerNum ? (
              <a
                href={`/pipeline/${kit.trackerNum}`}
                className="inline-flex items-center justify-center rounded-md border border-brand/40 bg-brand-soft px-3.5 py-2 text-xs font-medium text-brand-text hover:bg-brand-soft/80"
              >
                In Pipeline (#{kit.trackerNum}) · Analyze →
              </a>
            ) : (
              <button
                type="button"
                onClick={addToPipeline}
                disabled={addingPipeline || markingApplied}
                className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-md border border-brand/40 bg-brand-soft px-4 py-2 text-sm font-medium text-brand-text transition-colors hover:bg-brand-soft/80 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
              >
                {addingPipeline && <Loader2 className="size-3.5 motion-safe:animate-spin" />}
                {addingPipeline ? "Adding to pipeline..." : "Add to pipeline"}
              </button>
            )}
            <button
              type="button"
              onClick={markApplied}
              disabled={markingApplied || addingPipeline}
              className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-md bg-success px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-success disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
            >
              {markingApplied && <Loader2 className="size-3.5 motion-safe:animate-spin" />}
              {markingApplied ? "Marking applied..." : "Mark applied now"}
            </button>
          </div>
        )}
      </div>

      {starStories.length > 0 && (
        <Panel title="STAR+R Interview Stories & Strategy">
          <div className="-mx-2 overflow-x-auto px-2">
            <table className="w-full min-w-[680px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border font-semibold uppercase tracking-wider text-muted">
                  <th className="px-2 py-2.5">#</th>
                  <th className="px-2 py-2.5">JD Requirement</th>
                  <th className="px-2 py-2.5">STAR+R Story</th>
                  <th className="px-2 py-2.5">Situation</th>
                  <th className="px-2 py-2.5">Task</th>
                  <th className="px-2 py-2.5">Action</th>
                  <th className="px-2 py-2.5">Result</th>
                  <th className="px-2 py-2.5">Reflection</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {starStories.map((s, idx) => (
                  <tr key={idx} className="hover:bg-background/40">
                    <td className="px-2 py-2 font-mono font-medium tabular-nums text-brand-text">{idx + 1}</td>
                    <td className="px-2 py-2 font-medium text-foreground">{s.requirement}</td>
                    <td className="px-2 py-2 font-medium text-brand-text">{s.storyTitle}</td>
                    <td className="px-2 py-2 text-muted">{s.situation}</td>
                    <td className="px-2 py-2 text-muted">{s.task}</td>
                    <td className="px-2 py-2 text-muted">{s.action}</td>
                    <td className="px-2 py-2 font-medium text-success">{s.result}</td>
                    <td className="px-2 py-2 text-muted">{s.reflection}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {interviewIntel && (
            <div className="mt-5 grid gap-3 border-t border-border/60 pt-4 sm:grid-cols-2">
              <div className="rounded-md border border-brand/20 bg-brand/5 p-3.5 text-xs">
                <span className="font-semibold text-brand-text">Recommended Case Study:</span>
                <p className="mt-1 leading-relaxed text-muted">{interviewIntel.recommendedCaseStudy}</p>
              </div>
              <div className="rounded-md border border-border bg-background/40 p-3.5 text-xs">
                <span className="font-semibold text-warning">Likely Red-Flag Question:</span>
                <p className="mt-0.5 italic text-foreground">&ldquo;{interviewIntel.redFlagQuestion}&rdquo;</p>
                <div className="mt-2 border-t border-border/40 pt-2">
                  <span className="font-semibold text-muted">Answer Strategy:</span>
                  <p className="mt-0.5 leading-relaxed text-muted">{interviewIntel.answerStrategy}</p>
                </div>
              </div>
            </div>
          )}
        </Panel>
      )}

      {roleSummary && (
        <Panel title="Role Summary">
          <div className="-mx-2 overflow-x-auto px-2">
            <table className="w-full min-w-[360px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border font-semibold uppercase tracking-wider text-muted">
                  <th className="w-32 px-2.5 py-2 sm:w-36">Field</th>
                  <th className="px-2.5 py-2">Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {roleSummary.archetype && (
                  <tr><td className="px-2.5 py-2 font-semibold text-muted">Archetype</td><td className="px-2.5 py-2 text-foreground">{roleSummary.archetype}</td></tr>
                )}
                {roleSummary.domain && (
                  <tr><td className="px-2.5 py-2 font-semibold text-muted">Domain</td><td className="px-2.5 py-2 text-foreground">{roleSummary.domain}</td></tr>
                )}
                {roleSummary.function && (
                  <tr><td className="px-2.5 py-2 font-semibold text-muted">Function</td><td className="px-2.5 py-2 text-foreground">{roleSummary.function}</td></tr>
                )}
                {roleSummary.seniority && (
                  <tr><td className="px-2.5 py-2 font-semibold text-muted">Seniority</td><td className="px-2.5 py-2 text-foreground">{roleSummary.seniority}</td></tr>
                )}
                {roleSummary.remote && (
                  <tr><td className="px-2.5 py-2 font-semibold text-muted">Remote / Location</td><td className="px-2.5 py-2 text-foreground">{roleSummary.remote}</td></tr>
                )}
                {roleSummary.cultureScreen && (
                  <tr><td className="px-2.5 py-2 font-semibold text-muted">Culture Screen</td><td className="px-2.5 py-2 text-success">{roleSummary.cultureScreen}</td></tr>
                )}
                {roleSummary.tldr && (
                  <tr><td className="px-2.5 py-2 font-semibold text-muted">TL;DR</td><td className="px-2.5 py-2 leading-relaxed text-foreground">{roleSummary.tldr}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      {showMatrixPanel && (
        <Panel title="Match with CV & Gaps Matrix">
          <div className="space-y-4">
            {cvMatches.length > 0 && (
              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">CV Evidence Match</h4>
                <div className="-mx-2 overflow-x-auto px-2">
                  <table className="w-full min-w-[480px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-border font-semibold uppercase tracking-wider text-muted">
                        <th className="px-2 py-2">JD Requirement</th>
                        <th className="px-2 py-2">CV Match</th>
                        <th className="px-2 py-2">Source</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {cvMatches.map((m, idx) => (
                        <tr key={idx} className="hover:bg-background/40">
                          <td className="px-2 py-2 font-medium text-foreground">{m.requirement}</td>
                          <td className="px-2 py-2 text-muted">{m.match}</td>
                          <td className="px-2 py-2 font-mono text-[11px] text-brand-text">{m.source}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {kit.gaps && kit.gaps.length > 0 && (
              <div className="border-t border-border/60 pt-3">
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-warning">
                  Identified Gaps ({kit.gaps.length})
                </h4>
                <ul className="list-inside list-disc space-y-1 text-xs text-muted">
                  {kit.gaps.map((gap, idx) => (
                    <li key={idx} className="leading-relaxed">
                      <span className="font-medium text-warning">{gap}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {gapsDetailed.length > 0 && (
              <div className="border-t border-border/60 pt-3">
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-warning">
                  Gaps &amp; Strategic Mitigations
                </h4>
                <div className="-mx-2 overflow-x-auto px-2">
                  <table className="w-full min-w-[480px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-border font-semibold uppercase tracking-wider text-muted">
                        <th className="px-2 py-2">Gap</th>
                        <th className="px-2 py-2">Severity</th>
                        <th className="px-2 py-2">Mitigation Strategy</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {gapsDetailed.map((g, idx) => (
                        <tr key={idx} className="hover:bg-background/40">
                          <td className="px-2 py-2 font-medium text-warning">{g.gap}</td>
                          <td className="px-2 py-2 font-mono text-[11px] text-muted">{g.severity}</td>
                          <td className="px-2 py-2 text-muted">{g.mitigation}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {keywords.length > 0 && (
              <div className="border-t border-border/60 pt-3">
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Extracted Keywords</h4>
                <div className="flex flex-wrap gap-1.5">
                  {keywords.map((kw, idx) => (
                    <span key={idx} className="rounded border border-border bg-background/60 px-2 py-0.5 text-xs text-muted">
                      {kw}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </Panel>
      )}

      <Panel title="Form answers">
        {kit.answers?.length ? (
          kit.answers.map((a, i) => (
            <div key={i} className="border-b border-border/60 py-3 last:border-0">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <label htmlFor={`answer-input-${i}`} className="text-sm font-medium">
                  {a.question}
                </label>
                <CopyButton text={a.answer} announce={announce} label={`Answer for ${a.question}`} />
              </div>
              {a.needsConfirmation && <p className="mt-1 text-xs text-warning">Needs your confirmation</p>}
              <textarea
                id={`answer-input-${i}`}
                aria-label={`Answer for question ${i + 1}: ${a.question}`}
                value={a.answer}
                onChange={(e) => updateAnswer(i, e.target.value)}
                rows={Math.min(8, Math.max(2, a.answer.split("\n").length + 1))}
                className="mt-2 w-full rounded-md border border-border bg-background/60 p-3 text-base sm:text-sm"
              />
            </div>
          ))
        ) : (
          <p className="text-xs text-muted">No specific application form questions provided.</p>
        )}
      </Panel>

      <Panel title="Tailored CV / resume">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background/40 px-3 py-2">
          <span className="text-[11px] text-muted">Tailored to {kit.company}</span>
          <span className="font-mono text-[11px] text-faint">Template-rendered ATS PDF</span>
        </div>
        {kit.pdfError && (
          <div className="mb-3 rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-xs text-warning">
            PDF generation warning: {kit.pdfError}
          </div>
        )}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <span className="truncate text-xs text-muted">
            <FileText className="mr-1 inline size-4" />
            {kit.cvPdfFile || kit.cvFileUsed || kit.cvFile}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`/api/cv-pdf?kit=${encodeURIComponent(kit.id)}&kind=cv&download=1`}
              download={`${companySlug}-${roleSlug}-CV.pdf`}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-brand/40 bg-brand-soft px-2.5 py-1.5 text-xs font-medium text-brand-text transition-colors hover:bg-brand/20"
            >
              <FileText className="size-3" />
              Download PDF
            </a>
            <DownloadButton text={kit.tailoredCvMarkdown} filename={`${companySlug}-${roleSlug}-CV.md`} label="Download .md" />
            <CopyButton text={kit.tailoredCvMarkdown} announce={announce} label="Tailored CV Markdown" />
          </div>
        </div>
        <pre className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap rounded-md border border-border/60 bg-background/60 p-3 text-xs">
          {kit.tailoredCvMarkdown}
        </pre>
      </Panel>

      <Panel title="Cover letter">
        <div className="flex flex-wrap items-center justify-start gap-2 sm:justify-end">
          <a
            href={`/api/cv-pdf?kit=${encodeURIComponent(kit.id)}&kind=cover&download=1`}
            download={`${companySlug}-cover-letter.pdf`}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-brand/40 bg-brand-soft px-2.5 py-1.5 text-xs font-medium text-brand-text transition-colors hover:bg-brand/20"
          >
            <FileText className="size-3" />
            Download PDF
          </a>
          <DownloadButton text={kit.coverLetter} filename={`${companySlug}-cover-letter.txt`} label="Download .txt" />
          <CopyButton text={kit.coverLetter} announce={announce} label="Cover letter" />
        </div>
        <label htmlFor="workspace-cover-letter-input" className="sr-only">Cover letter text</label>
        <textarea
          id="workspace-cover-letter-input"
          aria-label="Cover letter"
          value={kit.coverLetter}
          onChange={(e) => updateActiveKit({ ...kit, coverLetter: e.target.value })}
          rows={12}
          className="mt-2.5 w-full rounded-md border border-border bg-background/60 p-3 text-base sm:text-sm"
        />
      </Panel>

      {outreach && (
        <Panel title="Outreach & Networking Toolkit">
          <div className="space-y-5 sm:space-y-6">
            <div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <label
                    htmlFor="outreach-recruiter-note"
                    className="block text-xs font-semibold uppercase tracking-wider text-muted"
                  >
                    LinkedIn Recruiter Note (&lt; 200 chars)
                  </label>
                  <p className="text-xs text-faint">Add this note when sending a connection request to recruiters.</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs tabular-nums text-muted">
                    {(outreach.linkedinRecruiterNote || "").length} / 200
                  </span>
                  <CopyButton text={outreach.linkedinRecruiterNote || ""} announce={announce} label="LinkedIn recruiter note" />
                </div>
              </div>
              <textarea
                id="outreach-recruiter-note"
                aria-label="LinkedIn recruiter connection note"
                value={outreach.linkedinRecruiterNote || ""}
                onChange={(e) =>
                  updateActiveKit({ ...kit, outreach: { ...outreach, linkedinRecruiterNote: e.target.value } })
                }
                rows={3}
                className="mt-2 w-full rounded-md border border-border bg-background/60 p-3 text-base sm:text-xs"
              />
            </div>

            <div className="border-t border-border/60 pt-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <label
                    htmlFor="outreach-hiring-manager-msg"
                    className="block text-xs font-semibold uppercase tracking-wider text-muted"
                  >
                    LinkedIn Hiring Manager InMail / Message
                  </label>
                  <p className="text-xs text-faint">Personalized message to the hiring manager or team lead.</p>
                </div>
                <CopyButton
                  text={outreach.linkedinHiringManagerMessage || ""}
                  announce={announce}
                  label="LinkedIn hiring manager message"
                />
              </div>
              <textarea
                id="outreach-hiring-manager-msg"
                aria-label="LinkedIn hiring manager message"
                value={outreach.linkedinHiringManagerMessage || ""}
                onChange={(e) =>
                  updateActiveKit({ ...kit, outreach: { ...outreach, linkedinHiringManagerMessage: e.target.value } })
                }
                rows={4}
                className="mt-2 w-full rounded-md border border-border bg-background/60 p-3 text-base sm:text-xs"
              />
            </div>

            <div className="border-t border-border/60 pt-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <label
                    htmlFor="outreach-referral-msg"
                    className="block text-xs font-semibold uppercase tracking-wider text-muted"
                  >
                    Peer / Alumni Referral Request
                  </label>
                  <p className="text-xs text-faint">Warm message for asking employees or alumni for an internal referral.</p>
                </div>
                <CopyButton
                  text={outreach.referralRequestMessage || ""}
                  announce={announce}
                  label="Peer referral request message"
                />
              </div>
              <textarea
                id="outreach-referral-msg"
                aria-label="Peer or alumni referral request message"
                value={outreach.referralRequestMessage || ""}
                onChange={(e) =>
                  updateActiveKit({ ...kit, outreach: { ...outreach, referralRequestMessage: e.target.value } })
                }
                rows={4}
                className="mt-2 w-full rounded-md border border-border bg-background/60 p-3 text-base sm:text-xs"
              />
            </div>

            <div className="border-t border-border/60 pt-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-muted">Hiring Manager Direct Email</h4>
                  <p className="text-xs text-faint">Direct email pitch with subject and structured body.</p>
                </div>
                <CopyButton
                  text={`Subject: ${outreach.hiringManagerColdEmailSubject || ""}\n\n${outreach.hiringManagerColdEmail || ""}`}
                  announce={announce}
                  label="Hiring manager direct email and subject"
                />
              </div>
              <div className="mt-2 space-y-2">
                <label htmlFor="outreach-hiring-subject" className="sr-only">Hiring manager email subject</label>
                <input
                  id="outreach-hiring-subject"
                  aria-label="Hiring manager email subject line"
                  type="text"
                  value={outreach.hiringManagerColdEmailSubject || ""}
                  onChange={(e) =>
                    updateActiveKit({ ...kit, outreach: { ...outreach, hiringManagerColdEmailSubject: e.target.value } })
                  }
                  placeholder="Subject line"
                  className="w-full rounded-md border border-border bg-background/60 px-3 py-2 text-base font-medium sm:text-xs"
                />
                <label htmlFor="outreach-hiring-body" className="sr-only">Hiring manager email body</label>
                <textarea
                  id="outreach-hiring-body"
                  aria-label="Hiring manager email body text"
                  value={outreach.hiringManagerColdEmail || ""}
                  onChange={(e) =>
                    updateActiveKit({ ...kit, outreach: { ...outreach, hiringManagerColdEmail: e.target.value } })
                  }
                  rows={8}
                  className="w-full rounded-md border border-border bg-background/60 p-3 text-base sm:text-xs"
                />
              </div>
            </div>

            <div className="border-t border-border/60 pt-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-muted">Post-Application Follow-Up Email</h4>
                  <p className="text-xs text-faint">Send 5-7 days after submitting the application.</p>
                </div>
                <CopyButton
                  text={`Subject: ${outreach.postApplicationEmailSubject || ""}\n\n${outreach.postApplicationEmail || ""}`}
                  announce={announce}
                  label="Post-application follow-up email and subject"
                />
              </div>
              <div className="mt-2 space-y-2">
                <label htmlFor="outreach-followup-subject" className="sr-only">Post-application follow-up email subject</label>
                <input
                  id="outreach-followup-subject"
                  aria-label="Post-application follow-up email subject line"
                  type="text"
                  value={outreach.postApplicationEmailSubject || ""}
                  onChange={(e) =>
                    updateActiveKit({ ...kit, outreach: { ...outreach, postApplicationEmailSubject: e.target.value } })
                  }
                  placeholder="Subject line"
                  className="w-full rounded-md border border-border bg-background/60 px-3 py-2 text-base font-medium sm:text-xs"
                />
                <label htmlFor="outreach-followup-body" className="sr-only">Post-application follow-up email body</label>
                <textarea
                  id="outreach-followup-body"
                  aria-label="Post-application follow-up email body text"
                  value={outreach.postApplicationEmail || ""}
                  onChange={(e) =>
                    updateActiveKit({ ...kit, outreach: { ...outreach, postApplicationEmail: e.target.value } })
                  }
                  rows={7}
                  className="w-full rounded-md border border-border bg-background/60 p-3 text-base sm:text-xs"
                />
              </div>
            </div>
          </div>
        </Panel>
      )}
    </section>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-md border border-border bg-surface p-4 sm:p-5">
      <h3 className="font-semibold">{title}</h3>
      <div className="mt-2.5">{children}</div>
    </div>
  );
}

function CopyButton({
  text,
  announce,
  label = "content",
}: {
  text: string;
  announce?: (msg: string) => void;
  label?: string;
}) {
  const [ok, setOk] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <button
      type="button"
      aria-label={`Copy ${label}`}
      onClick={() => {
        if (!navigator?.clipboard?.writeText) {
          setFailed(true);
          announce?.(`Failed to copy ${label} to clipboard`);
          setTimeout(() => setFailed(false), 1200);
          return;
        }
        navigator.clipboard.writeText(text || "").then(
          () => {
            setFailed(false);
            setOk(true);
            announce?.(`Copied ${label} to clipboard`);
            setTimeout(() => setOk(false), 1200);
          },
          () => {
            setFailed(true);
            announce?.(`Failed to copy ${label} to clipboard`);
            setTimeout(() => setFailed(false), 1200);
          },
        );
      }}
      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-brand-text transition-colors hover:border-brand/50"
    >
      {ok ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
      {failed ? "Copy failed" : ok ? "Copied" : "Copy"}
    </button>
  );
}

function DownloadButton({ text, filename, label = "Download" }: { text: string; filename: string; label?: string }) {
  function handleDownload() {
    const isTxt = filename.endsWith(".txt");
    const mimeType = isTxt ? "text/plain;charset=utf-8" : "text/markdown;charset=utf-8";
    const blob = new Blob([text], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
  return (
    <button
      type="button"
      onClick={handleDownload}
      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-brand-text transition-colors hover:border-brand/50"
      title={`Download ${filename}`}
      aria-label={`Download ${filename}`}
    >
      <Download className="size-3" />
      {label}
    </button>
  );
}
