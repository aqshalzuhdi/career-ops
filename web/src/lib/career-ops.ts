import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as yaml from "js-yaml";
import { atomicWrite } from "@/lib/core/safe-write";
import { resolveDataRoot } from "@/lib/core/data-root.mjs";
import { getProfilePath } from "@/lib/core/profile-path.mjs";
import { portalsConfigPath as resolvePortalsPath } from "@/lib/portals-config.mjs";
import { readTrackerFile, resolveTrackerPath, trackerLinkDirs } from "@/lib/core/tracker-files.mjs";
import { cachedFileValue } from "@/lib/stat-file-cache.mjs";
import { resolveCodeRoot, resolveRootScript } from "@/lib/core/code-root.mjs";
import { resolveEvalModeFiles } from "@/lib/core/eval-mode-files.mjs";
import { classifyTracker, parseApplications } from "@/lib/tracker-table.mjs";
import { awaitingAge, agesByUrl } from "@/lib/home/awaiting-age.mjs";
import { parseStatusLog } from "@/lib/pipeline-sankey.mjs";
import { appliedDatesByRow } from "@/lib/application-dates.mjs";

import { parseInbox, splitLines } from "@/lib/pipeline-table.mjs";
import { reconcileInbox } from "@/lib/inbox-pending.mjs";
import { profileAuthorizedRegions, profileTargetSeniority } from "@/lib/profile-keywords.mjs";
import type { Seniority } from "@/lib/inbox";

import { isReservedReportFile } from "@/lib/report-files.mjs";
import { applyPostingUrl, firstMarkdownLinkTarget, postingHref, resolvePostingUrl, soleMarkdownLinkTarget } from "@/lib/posting-url.mjs";
import { COMMUTE_FILE, parseCommuteTsv, type CommuteIndex } from "@/lib/pipeline-commute.mjs";
import { resolvePdfIndexPath } from "@/lib/core/pdf-index";

import { pdfIndexEntriesByReport, readyReportNumbers } from "@/lib/apply/cv-selection.mjs";

import { NOTES_START, NOTES_END, profilePath as profileMemoryPath, readProfileMemory } from "@/lib/profile-memory.mjs";
import { normalizeMemoryFact } from "@/lib/memory-fact.mjs";
import { getActiveUserContext } from "@/lib/user-context";

export function careerOpsRoot(): string {
  const userCtx = getActiveUserContext();
  if (userCtx?.dataDir) return userCtx.dataDir;

  const coreRoot = resolveCodeRoot(process.cwd(), process.env);
  return resolveDataRoot(
    coreRoot,
    (p) => {
      try {
        return fs.readFileSync(p, "utf8");
      } catch {
        return null;
      }
    },
    process.env,
    path.resolve,
    path.join,
    { homedir: os.homedir, realpath: fs.realpathSync, platform: process.platform },
  );
}

export function rootScript(nameNoExt: string): string {

  return resolveRootScript(resolveCodeRoot(process.cwd(), process.env), nameNoExt);
}

export function trackerCanDelete(): boolean {
  try {
    const src = fs.readFileSync(rootScript("tracker"), "utf8");
    return src.includes("delete") && src.includes("--num");
  } catch {
    return false;
  }
}

function read(rel: string): string | null {
  try {
    return fs.readFileSync(path.join(careerOpsRoot(), rel), "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

export type InboxFit = { score: number; reason: string };
export type InboxJob = { url: string; company: string; role: string; location?: string; compensation?: string; done: boolean; postedAt?: string; rankStamp?: string; fit?: InboxFit | null };

export function readInbox(applications: Pick<Application, "url">[] = readApplications()): InboxJob[] {
  const file = path.join(careerOpsRoot(), "data", "pipeline.md");

  const jobs = cachedFileValue(file, "inbox", (text) => parseInbox(text));
  if (!jobs) return [];

  return reconcileInbox(jobs.map((job) => ({ ...job })), applications);
}

export function readScanDates(): Map<string, string> {
  const file = path.join(careerOpsRoot(), "data", "scan-history.tsv");

  const dates = cachedFileValue(file, "scan-dates", (tsv) => {
    const parsed = new Map<string, string>();
    const lines = splitLines(tsv);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line || (i === 0 && line.startsWith("url\t"))) continue;
      const tab = line.indexOf("\t");
      if (tab < 1) continue;
      const url = line.slice(0, tab);
      const firstSeen = line.slice(tab + 1).split("\t")[0]?.trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(firstSeen) && !parsed.has(url)) parsed.set(url, firstSeen);
    }
    return parsed;
  });

  return dates ? new Map(dates) : new Map();
}

export function readScanHistoryLines(): string[] | null {
  const file = path.join(careerOpsRoot(), "data", "scan-history.tsv");
  return cachedFileValue(file, "scan-lines", (text) => text.split("\n"));
}

export function readCommuteIndex(): CommuteIndex | null {
  return cachedFileValue(path.join(careerOpsRoot(), COMMUTE_FILE), "commute", parseCommuteTsv);
}

type CloseDateModule = {
  closeDatesByUrl: (text: string) => Map<string, string>;
  closeDateForUrl: (index: Map<string, string>, url: string) => string;
};

let closeDateModule: CloseDateModule | null = null;

async function loadCloseDateModule(): Promise<CloseDateModule | null> {
  if (closeDateModule) return closeDateModule;
  const file = path.join(
     resolveCodeRoot(process.cwd(), process.env),
    "lib",
    "posting-close.mjs",
  );
  try {
    const mod = (await import(/* webpackIgnore: true */ pathToFileURL(file).href)) as Partial<CloseDateModule>;
    if (typeof mod.closeDatesByUrl !== "function" || typeof mod.closeDateForUrl !== "function") return null;
    closeDateModule = mod as CloseDateModule;
    return closeDateModule;
  } catch {
    return null;
  }
}

export async function withCloseDates(applications: Application[]): Promise<Application[]> {
  const mod = await loadCloseDateModule();
  if (!mod) return applications;

  const file = path.join(careerOpsRoot(), "data", "scan-history.tsv");
  const index = cachedFileValue(file, "close-dates", (text) => (text ? mod.closeDatesByUrl(text) : null));
  if (!index) return applications;
  return applications.map((app) => {
    const href = postingHref(app.url);
    if (!href) return app;
    const day = mod.closeDateForUrl(index, href);
    return day ? { ...app, closesAt: day } : app;
  });
}

type AppliedDateModule = {
  statusLogAppliedDates: (text: string) => Map<number, string>;
  resolveAppliedDate: (app: Application, statusLogDate: string | null) => { appliedDate: string | null; appDateSource: string };
};

let appliedDateModule: AppliedDateModule | null = null;

async function loadAppliedDateModule(): Promise<AppliedDateModule | null> {
  if (appliedDateModule) return appliedDateModule;
  const file = path.join(
     resolveCodeRoot(process.cwd(), process.env),
    "followup-cadence.mjs",
  );
  try {
    const mod = (await import(/* webpackIgnore: true */ pathToFileURL(file).href)) as Partial<AppliedDateModule>;
    if (typeof mod.statusLogAppliedDates !== "function" || typeof mod.resolveAppliedDate !== "function") return null;
    appliedDateModule = mod as AppliedDateModule;
    return appliedDateModule;
  } catch {
    return null;
  }
}

export async function withAppliedDates(applications: Application[]): Promise<Application[]> {
  const mod = await loadAppliedDateModule();
  if (!mod) return applications;
  const dates = appliedDatesByRow(applications, readApplicationStatusLog(), mod);
  return applications.map((app) => ({ ...app, appliedDate: dates.get(app.n) ?? "" }));
}

type PostingFactsModule = {
  postingFactsIndex: (scanHistory: string, livenessLog: string) => Map<string, unknown>;
  postingFactsForUrl: (index: Map<string, unknown>, url: string) => unknown;
};

let postingFactsModule: PostingFactsModule | null = null;

async function loadPostingFactsModule(): Promise<PostingFactsModule | null> {
  if (postingFactsModule) return postingFactsModule;
  const file = path.join(
     resolveCodeRoot(process.cwd(), process.env),
    "lib",
    "posting-facts.mjs",
  );
  try {
    const mod = (await import(/* webpackIgnore: true */ pathToFileURL(file).href)) as Partial<PostingFactsModule>;
    if (typeof mod.postingFactsIndex !== "function" || typeof mod.postingFactsForUrl !== "function") return null;
    postingFactsModule = mod as PostingFactsModule;
    return postingFactsModule;
  } catch {
    return null;
  }
}

function postingFacts(mod: PostingFactsModule): Map<string, unknown> {
  const data = path.join(careerOpsRoot(), "data");
  const liveness = path.join(data, "liveness-checks.tsv");
  const index = cachedFileValue(
    path.join(data, "scan-history.tsv"),
    "posting-facts",
    (text) => mod.postingFactsIndex(text, read("data/liveness-checks.tsv") ?? ""),
    [liveness],
  );
  return index ?? mod.postingFactsIndex("", read("data/liveness-checks.tsv") ?? "");
}

export async function withPostingDates(
  applications: Application[],
  fallbackUrl: (app: Application) => string = () => "",
): Promise<Application[]> {
  const mod = await loadPostingFactsModule();
  if (!mod) return applications;
  try {
    fs.statSync(path.join(careerOpsRoot(), "data", "scan-history.tsv"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return applications;
    throw error;
  }
  const index = postingFacts(mod);
  return applications.map((app) => {
    const href = resolvePostingUrl(app.url, app.applyLink) || applyPostingUrl(fallbackUrl(app), "", "");
    const facts = href ? (mod.postingFactsForUrl(index, href) as { postedAt?: string; repostedAt?: string } | null) : null;
    if (!facts) return app;
    return { ...app, postedAt: facts.postedAt || undefined, repostedAt: facts.repostedAt || undefined };
  });
}

export type AwaitingAge = ReturnType<typeof awaitingAge>;

export async function readAwaitingAges(
  applications: Application[],
  today: string,
  fallbackUrl: (app: Application) => string = () => "",
): Promise<Record<string, AwaitingAge>> {
  const mod = await loadPostingFactsModule();
  const index = mod ? postingFacts(mod) : null;
  const ages: Record<string, AwaitingAge> = {};
  for (const app of applications) {
    const href = postingHref(app.url) || fallbackUrl(app);
    const facts = mod && index && href ? mod.postingFactsForUrl(index, href) : null;
    ages[app.n] = awaitingAge(facts as Parameters<typeof awaitingAge>[0], today, app.closesAt ?? "");
  }
  return ages;
}

export async function readInboxAges(urls: string[], today: string): Promise<Record<string, AwaitingAge>> {
  const mod = await loadPostingFactsModule();
  const index = mod ? postingFacts(mod) : null;
  return agesByUrl(
    urls,
    (url) => (mod && index ? (mod.postingFactsForUrl(index, url) as Parameters<typeof awaitingAge>[0]) : null),
    today,
  );
}

export type Application = {
  n: string;
  
  date: string;
  
  appliedDate?: string;
  company: string;
  
  via: string;
  role: string;
  
  location: string;
  score: string;
  status: string;
  pdf: string;
  report: string;
  
  applyLink: string;
  
  followUp: string;
  notes: string;
  
  url: string;
  
  closesAt?: string;
  
  postedAt?: string;
  
  repostedAt?: string;
};

export function readApplications(): Application[] {
  const root = careerOpsRoot();
  const file = resolveTrackerPath(root);
  const codeRoot = resolveCodeRoot(process.cwd(), process.env);

  const aliasFiles = [...new Set([
    path.resolve(root, "tracker-aliases.json"),
    path.resolve(codeRoot, "tracker-aliases.json"),
  ])];
  const rows = cachedFileValue(file, "applications", (md) =>
    parseApplications(md, root, codeRoot) as Application[],
    aliasFiles,
  );

  return rows ? rows.map((row) => ({ ...row })) : [];
}

export type TrackerShape = "missing" | "empty" | "malformed" | "rows";

export function readTrackerShape(): TrackerShape {
  const md = readTrackerFile(careerOpsRoot());
  return classifyTracker(md, careerOpsRoot(), resolveCodeRoot(process.cwd(), process.env));
}

export type StatusLogRow = {
  num: number;
  date: string;
  from: string;
  to: string;
  source: string;
  note: string;
};

export function readStatusLog(): StatusLogRow[] {
  return parseStatusLog(readApplicationStatusLog() ?? "");
}

export function readApplicationStatusLog(): string | null {
  return readTrackerFile(careerOpsRoot(), "status-log.tsv");
}

function pdfIndexTarget(n: string): number | null {
  const trimmed = n.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  return Number.parseInt(trimmed, 10);
}

export async function pdfReadyForReport(n: string): Promise<boolean> {
  return (await pdfPathForReport(n)) !== null;
}

export type PdfPathForReportResult =
  | { status: "found"; path: string; html: string | null }
  | { status: "not-found" }
  | { status: "invalid" }
  | { status: "rejected"; html: string | null };

export async function pdfPathStatusForReport(n: string, kind: "cv" | "cover" = "cv"): Promise<PdfPathForReportResult> {
  const target = pdfIndexTarget(n);
  if (target === null) return { status: "invalid" };
  const entries = await indexedPdfEntries(kind);
  if (!entries) return { status: "not-found" };
  const entry = entries.get(target);
  if (!entry) return { status: "not-found" };
  const root = careerOpsRoot();
  const outputDir = path.resolve(root, "output");

  const html = entry.html ? containedOutputFile(root, outputDir, entry.html) : null;
  if (!entry.path) return { status: "rejected", html };
  const abs = containedOutputFile(root, outputDir, entry.path);
  if (!abs) return { status: "rejected", html };
  return { status: "found", path: abs, html };
}

export async function pdfReadyReportNumbers(reports: ReadonlySet<number>): Promise<Set<number>> {
  if (reports.size === 0) return new Set();
  const entries = await indexedPdfEntries("cv");
  if (!entries) return new Set();
  const root = careerOpsRoot();
  const outputDir = path.resolve(root, "output");
  return readyReportNumbers(entries, reports, (rel: string) => containedOutputFile(root, outputDir, rel) !== null);
}

async function indexedPdfEntries(kind: "cv" | "cover"): Promise<Map<number, { path: string | null; html: string | null }> | null> {
  const indexPath = await resolvePdfIndexPath();
  if (!indexPath) return null;
  try {
    return cachedFileValue(indexPath, `pdf-index-${kind}`, (tsv) => pdfIndexEntriesByReport(tsv, kind));
  } catch {
    return null;
  }
}

function containedOutputFile(root: string, outputDir: string, rel: string): string | null {
  const abs = path.resolve(root, rel);
  if (!abs.startsWith(outputDir + path.sep)) return null;
  return isRegularContainedFile(abs, outputDir) ? abs : null;
}

export async function pdfPathForReport(n: string): Promise<string | null> {
  const result = await pdfPathStatusForReport(n);
  return result.status === "found" ? result.path : null;
}

export type LifecyclePhase = "first-run" | "in-between" | "established";

export function portalsConfigPath(root = careerOpsRoot(), env: NodeJS.ProcessEnv = process.env): string {
  return resolvePortalsPath(root, env);
}

export function doctorState(snapshot?: Pick<PipelineSummary, "applications" | "inbox">): {
  phase: LifecyclePhase;
  onboardingNeeded: boolean;
  missing: string[];
  hasCv: boolean;
  hasData: boolean;
} {
  const root = careerOpsRoot();

  const prereqs = [
    ["cv.md", "cv.md"],
    ["config/profile.yml", "config/profile.yml"],
    ["modes/_profile.md", "modes/_profile.md"],
    ["portals.yml", "portals.yml"],
  ];
  const missing: string[] = [];
  let emptyYaml = false;
  for (const [rel, label] of prereqs) {
    let file: string;
    try {
      if (rel === "portals.yml") file = portalsConfigPath(root);
      else if (rel === "config/profile.yml") file = getProfilePath(root);
      else file = path.join(root, rel);
    } catch {
      missing.push(label);
      continue;
    }
    if (!fs.existsSync(file)) {
      missing.push(label);
      continue;
    }
    if (rel === "config/profile.yml" || rel === "portals.yml") {
      try {

        const source = fs.readFileSync(file, "utf8");
        const hasContent = source.split("\n").some((line) => {
          const trimmed = line.trim();
          return trimmed !== "" && !trimmed.startsWith("#");
        });
        const value = hasContent ? yaml.load(source) : null;
        emptyYaml ||= value == null || (Object.prototype.toString.call(value) === "[object Object]" && Object.keys(value as object).length === 0);
      } catch {

      }
    }
  }
  const hasCv = !missing.includes("cv.md");

  const hasData = (snapshot?.applications ?? readApplications()).length > 0 ||
    (snapshot?.inbox ?? readInbox()).some((j) => !j.done);
  const onboardingNeeded = missing.length > 0 || emptyYaml;
  const phase: LifecyclePhase = !hasCv && !hasData ? "first-run" : onboardingNeeded ? "in-between" : "established";
  return { phase, onboardingNeeded, missing, hasCv, hasData };
}

export type PipelineSummary = {
  root: string;
  rootExists: boolean;
  inbox: InboxJob[];
  applications: Application[];
};

export function pipelineSummary(): PipelineSummary {
  const root = careerOpsRoot();
  const scanDates = readScanDates();
  const applications = readApplications();
  return {
    root,
    rootExists: fs.existsSync(root),

    inbox: readInbox(applications).map((j) => ({ ...j, postedAt: j.postedAt ?? scanDates.get(j.url) })),
    applications,
  };
}

export type ReportData = { content: string; file: string };

export function findReportFile(n: string): string | null {
  const target = reportNumber(n);
  if (target === null) return null;
  const root = careerOpsRoot();
  const app = readApplications().find((a) => parseInt(a.n, 10) === target);
  return resolveReportFile(target, app?.report, root, () => listReportFiles(root));
}

export function requestReportReader(): (app: Pick<Application, "n" | "report">) => ReportData | null {
  const root = careerOpsRoot();
  let files: string[] | null | undefined;
  const listReports = () => (files === undefined ? (files = listReportFiles(root)) : files);
  return (app) => {
    const target = reportNumber(app.n);
    return target === null ? null : readReportFile(resolveReportFile(target, app.report, root, listReports));
  };
}

function reportNumber(n: string): number | null {
  return /^\d+$/.test(n) ? Number(n) : null;
}

function listReportFiles(root: string): string[] | null {
  try {
    return fs.readdirSync(path.join(root, "reports"));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

function resolveReportFile(
  target: number,
  report: string | undefined,
  root: string,
  listReports: () => string[] | null,
): string | null {
  const linked = linkedReportFile({ report }, root);
  if (linked) return linked;
  const match = listReports()?.find(
    (f) => f.endsWith(".md") && !isReservedReportFile(f) && parseInt(f, 10) === target,
  );
  if (!match) return null;
  const p = path.join(root, "reports", match);
  return containedRealpath(p, root) ? p : null;
}

function linkedReportPaths(
  app: { report?: string } | undefined,
  root: string,
  readTarget: (cell: string | undefined) => string | null = firstMarkdownLinkTarget,
): string[] {
  const linked = readTarget(app?.report);
  if (!linked) return [];
  const paths = [...trackerLinkDirs(root), root].map((dir) => path.resolve(dir, linked));
  return [...new Set(paths)].filter((p) => p.endsWith(".md") && !isReservedReportFile(p));
}

function linkedReportFile(app: { report?: string } | undefined, root: string): string | null {

  return linkedReportPaths(app, root).find((p) => containedRealpath(p, root)) ?? null;
}

export function readLinkedReport(app: { report?: string }): string | null {
  const root = careerOpsRoot();
  for (const file of linkedReportPaths(app, root, soleMarkdownLinkTarget)) {
    try {

      if (!fs.realpathSync(file).startsWith(fs.realpathSync(root) + path.sep)) continue;

      return fs.readFileSync(/* turbopackIgnore: true */ file, "utf8");
    } catch (err) {

      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === "ENOENT" || code === "ENOTDIR") continue;

      throw new Error(
        `report ${path.relative(root, file)} could not be read: ${(err as Error)?.message ?? "unknown error"}`,
        { cause: err },
      );
    }
  }

  return null;
}

function containedRealpath(p: string, root: string): boolean {
  try {
    return fs.realpathSync(p).startsWith(fs.realpathSync(root) + path.sep);
  } catch {
    return false;
  }
}

export function isRegularContainedFile(p: string, root: string): boolean {
  try {
    return fs.statSync(p).isFile() && containedRealpath(p, root);
  } catch {
    return false;
  }
}

export function readReport(n: string): ReportData | null {
  return readReportFile(findReportFile(n));
}

function readReportFile(file: string | null): ReportData | null {
  if (!file) return null;
  try {

    return {
      content: fs.readFileSync(/* turbopackIgnore: true */ file, "utf8"),
      file: path.basename(file),
    };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    return null;
  }
}

export function findApplication(n: string): Application | null {
  if (!/^\d+$/.test(n)) return null;
  const target = Number(n);
  return readApplications().find((a) => parseInt(a.n, 10) === target) ?? null;
}

export function profilePath(): string {
  return profileMemoryPath(careerOpsRoot());
}

export function readMemory(): string {
  return readProfileMemory(careerOpsRoot());
}

export function rememberFact(fact: string): "ok" | "deduped" | "error" {
  const f = normalizeMemoryFact(fact);
  if (!f) return "deduped";
  const p = profilePath();
  try {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    let md = "";
    try {
      md = fs.readFileSync(p, "utf8");
    } catch (err) {

      if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") return "error";
    }
    const i = md.indexOf(NOTES_START);
    const j = md.indexOf(NOTES_END);
    if (i !== -1 && j !== -1 && j > i) {
      if (md.slice(i, j).includes(f)) return "deduped";
      atomicWrite(p, md.slice(0, j) + `- ${f}\n` + md.slice(j));
      return "ok";
    }
    if (md.includes(f)) return "deduped";
    const section = `\n\n## Notes from the web assistant\n${NOTES_START}\n- ${f}\n${NOTES_END}\n`;
    const base = md.trim() ? md.replace(/\n*$/, "\n") : "# Profile customization\n";
    atomicWrite(p, base + section);
    return "ok";
  } catch {
    return "error";
  }
}

export type LanguageConfig = {
  
  output: string;
  
  modesDir: string;
  
  modesDirs: string[];
  
  evalModeFile: string;
};

export function readLanguageConfig(): LanguageConfig {

  const root = careerOpsRoot();
  const codeRoot = resolveCodeRoot(process.cwd(), process.env);
  let modesDir: unknown;
  let output = "en";
  try {
    const parsed = yaml.load(fs.readFileSync(getProfilePath(root), "utf8"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const language = (parsed as Record<string, unknown>).language;
      if (language && typeof language === "object" && !Array.isArray(language)) {
        const l = language as Record<string, unknown>;
        if (typeof l.output === "string" && l.output.trim()) output = l.output.trim();
        modesDir = l.modes_dir;
      }
    }
  } catch {
    
  }
  const { markets, evalModeFile, warnings } = resolveEvalModeFiles(codeRoot, modesDir);

  for (const warning of warnings) console.warn(`readLanguageConfig: language.${warning}`);
  return { output, modesDir: markets[0], modesDirs: markets, evalModeFile };
}

export type TriageProfile = {
  
  authorizedRegions: string[];
  
  targetSeniority: Seniority | null;
};

export function readTriageProfile(): TriageProfile {
  try {
    const parsed = yaml.load(fs.readFileSync(getProfilePath(careerOpsRoot()), "utf8"));
    return {
      authorizedRegions: profileAuthorizedRegions(parsed),
      targetSeniority: profileTargetSeniority(parsed),
    };
  } catch {
    return { authorizedRegions: [], targetSeniority: null };
  }
}

export function userChildEnv(baseEnv: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const userCtx = getActiveUserContext();
  if (!userCtx) return baseEnv;
  return {
    ...baseEnv,
    ...userCtx.env,
    CAREER_OPS_DATA_DIR: userCtx.dataDir,
    CAREER_OPS_ROOT: userCtx.dataDir,
  };
}
