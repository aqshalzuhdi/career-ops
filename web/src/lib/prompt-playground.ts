import { getDateKeyInTimeZone } from "@/lib/datetime-format";
import { resolveEffectiveTimezone } from "@/lib/timezone-settings-store";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { atomicWriteFile } from "@/lib/auth-rbac";
import { careerOpsRoot, readApplications, readReport } from "@/lib/career-ops";
import { extractJobDescriptionSection, isMissingJobDescriptionSection } from "@/lib/report-persist.mjs";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";

export type PlaygroundSlot = "tailored_cv" | "cover_letter";

export interface PlaygroundPolicy {
  allowedSlots: PlaygroundSlot[];
  allowedModels: string[];
  maxTokensCap: number;
  maxTemp: number;
  dailyRunQuota: number;
  allowSystemPromptEdit: boolean;
  requireGuardrails: boolean;
  updatedAt: string;
  updatedBy: string;
}

export interface PlaygroundRunSnapshot {
  ts: string;
  model: string;
  provider: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  costUsd: number;
  latencyMs: number;
  outputText: string;
  compareOutputText?: string;
  compareModel?: string;
  compareTokens?: number;
  compareLatencyMs?: number;
  duplicateTerms: Array<{ term: string; count: number }>;
  estimatedInputTokens: number;
  guardrailBlocked?: boolean;
  guardrailReason?: string | null;
}

export interface PlaygroundProject {
  id: string;
  owner: string;
  title: string;
  slot: PlaygroundSlot;
  basePromptId: string;
  presetId: string;
  systemPrompt: string;
  userTemplate: string;
  modelOverride: string;
  compareModel: string;
  temperature: number;
  maxTokens: number;
  attachedPipelineId: string;
  manualJd: string;
  customCv: string;
  lastRunSnapshot: PlaygroundRunSnapshot | null;
  createdAt: string;
  updatedAt: string;
}

export interface DuplicateTermMatch {
  term: string;
  count: number;
}

export interface DuplicateCheckResult {
  duplicates: DuplicateTermMatch[];
  warningCount: number;
  summary: string;
}

export interface PlaygroundPipelineJob {
  id: string;
  n: string;
  company: string;
  role: string;
  score: string;
  status: string;
  jd: string;
  customizationPlan: string;
  matchWithCv: string;
  cvSnippet: string;
}

export const PLAYGROUND_SLOTS: readonly PlaygroundSlot[] = ["tailored_cv", "cover_letter"];

export const DEFAULT_PLAYGROUND_POLICY: PlaygroundPolicy = {
  allowedSlots: ["tailored_cv", "cover_letter"],
  allowedModels: [],
  maxTokensCap: 4096,
  maxTemp: 1.0,
  dailyRunQuota: 30,
  allowSystemPromptEdit: true,
  requireGuardrails: true,
  updatedAt: new Date(0).toISOString(),
  updatedBy: "system",
};

export function isValidPlaygroundSlot(value: unknown): value is PlaygroundSlot {
  return value === "tailored_cv" || value === "cover_letter";
}

export function estimateTokens(text: string): number {
  const clean = (text || "").trim();
  if (!clean) return 0;
  return Math.max(1, Math.ceil(clean.length / 4));
}

export function interpolatePlaygroundPrompt(
  template: string,
  vars: Record<string, string>,
): string {
  return (template || "").replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    const val = vars[key];
    return typeof val === "string" ? val : "";
  });
}

const STOPWORDS = new Set([
  "with", "from", "that", "this", "have", "will", "your", "into", "more", "than",
  "such", "also", "been", "were", "when", "what", "which", "about", "after", "before",
  "under", "over", "only", "both", "each", "most", "some", "very", "just", "like",
  "make", "made", "using", "used", "work", "team", "role", "years", "year", "strong",
  "experience", "skills", "skill", "ability", "knowledge", "good", "high", "data",
  "yang", "untuk", "dengan", "pada", "dalam", "dari", "atau", "akan", "bisa", "dapat",
  "sebagai", "lebih", "juga", "sudah", "belum", "tidak", "saat", "lain", "serta",
  "seperti", "karena", "namun", "tetapi", "adalah", "harus", "agar", "secara", "dan",
  "add", "include", "highlight", "mention", "update", "show", "tailor", "focus",
  "bullet", "section", "summary", "resume", "letter", "cover", "company", "position",
]);

function normalizeTextForMatch(text: string): string {
  return (text || "").toLowerCase().replace(/[^a-z0-9+#.\-/\s]/g, " ").replace(/\s+/g, " ").trim();
}

export function detectDuplicateRecommendations(outputText: string, cvText: string): DuplicateCheckResult {
  const normCv = normalizeTextForMatch(cvText);
  if (!outputText.trim() || !normCv) {
    return { duplicates: [], warningCount: 0, summary: "Tidak ada CV pembanding untuk deteksi duplikat." };
  }

  // Extract recommendation-style candidate terms: backticked tokens, bullet keywords, or capitalized tech terms
  const candidates = new Map<string, number>();

  const register = (raw: string) => {
    const cleaned = raw.trim().replace(/^[`"'*•\-:\s]+|[`"'*.,;:!?\s]+$/g, "");
    if (cleaned.length < 3 || cleaned.length > 42) return;
    const lower = cleaned.toLowerCase();
    if (STOPWORDS.has(lower)) return;
    if (/^\d+$/.test(lower)) return;
    candidates.set(lower, (candidates.get(lower) || 0) + 1);
  };

  // 1) Backticked terms
  for (const m of outputText.matchAll(/`([^`\n]{2,40})`/g)) {
    register(m[1]);
  }
  // 2) Terms appearing after recommendation verbs or inside bullet lines
  for (const line of outputText.split(/\r?\n/)) {
    if (/^\s*(?:[-*+]|\d+[.)])\s+/.test(line) || /rekomendasi|tambahkan|masukkan|include|add|highlight|emphasize/i.test(line)) {
      const tokens = line.match(/\b[A-Z][A-Za-z0-9+#.\-/]{1,24}\b/g) || [];
      for (const tok of tokens) register(tok);
      // 2-word capitalized phrases like "Next.js App", "Spring Boot", "Google Cloud"
      const phrases = line.match(/\b[A-Z][A-Za-z0-9+#.\-]+\s+[A-Z][A-Za-z0-9+#.\-]+\b/g) || [];
      for (const p of phrases) register(p);
    }
  }

  const duplicates: DuplicateTermMatch[] = [];
  for (const [term, count] of candidates.entries()) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(?:^|[^a-z0-9+#.])${escaped}(?:$|[^a-z0-9+#.])`, "i");
    if (re.test(normCv)) {
      duplicates.push({ term, count });
    }
  }

  duplicates.sort((a, b) => b.count - a.count || a.term.localeCompare(b.term));
  const top = duplicates.slice(0, 20);
  const summary =
    top.length === 0
      ? "Tidak terdeteksi istilah rekomendasi yang sudah ada di CV."
      : `${top.length} istilah dalam output sudah ada di CV aktif. Cek agar tidak duplikat.`;

  return { duplicates: top, warningCount: top.length, summary };
}

const PLACEHOLDER_ONLY_JD_RE = /^(?:\*\*)?posted\s*:\s*not\s+visible\s+in\s+source\.?\s*(?:\*\*)?$/i;

function extractSectionByHeading(markdown: string, pattern: RegExp): string {
  const lines = (markdown || "").split(/\r?\n/);
  let inFence = false;
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^```/.test(lines[i].trim())) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (/^#{1,3}\s+/.test(lines[i]) && pattern.test(lines[i])) {
      start = i + 1;
      break;
    }
  }
  if (start === -1) return "";
  inFence = false;
  let end = lines.length;
  for (let i = start; i < lines.length; i++) {
    if (/^```/.test(lines[i].trim())) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (/^#{1,2}\s+/.test(lines[i])) {
      end = i;
      break;
    }
  }
  return lines.slice(start, end).join("\n").trim();
}

function cleanExtractedJd(raw: string): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";
  if (PLACEHOLDER_ONLY_JD_RE.test(trimmed)) return "";
  if (isMissingJobDescriptionSection(trimmed)) return "";
  return trimmed;
}

export function extractReportSections(reportMd: string): {
  jd: string;
  customizationPlan: string;
  matchWithCv: string;
} {
  const primaryJd = extractJobDescriptionSection(reportMd);
  let jd = cleanExtractedJd(primaryJd?.body || "");
  if (!jd) {
    const fallbackCandidates = [
      extractSectionByHeading(reportMd, /archived\s+job\s+description|job\s*description\s*\(archived/i),
      extractSectionByHeading(reportMd, /full\s+job\s+description/i),
      extractSectionByHeading(reportMd, /role\s+requirements|job\s+posting|posting\s+text/i),
      extractSectionByHeading(reportMd, /^##\s+.*job\s*description/i),
    ];
    for (const candidate of fallbackCandidates) {
      const cleaned = cleanExtractedJd(candidate);
      if (cleaned) {
        jd = cleaned;
        break;
      }
    }
  }
  return {
    jd,
    customizationPlan: extractSectionByHeading(reportMd, /customization\s*plan|e\)\s*customization/i),
    matchWithCv: extractSectionByHeading(reportMd, /match\s*with\s*cv|b\)\s*match/i),
  };
}

function sanitizePolicy(raw: Partial<PlaygroundPolicy> | null | undefined): PlaygroundPolicy {
  const allowedSlots = Array.isArray(raw?.allowedSlots)
    ? raw!.allowedSlots.filter(isValidPlaygroundSlot)
    : DEFAULT_PLAYGROUND_POLICY.allowedSlots;
  const allowedModels = Array.isArray(raw?.allowedModels)
    ? raw!.allowedModels.map((m) => String(m || "").trim()).filter(Boolean)
    : [];
  const maxTokensCap =
    typeof raw?.maxTokensCap === "number" && Number.isFinite(raw.maxTokensCap)
      ? Math.min(Math.max(Math.round(raw.maxTokensCap), 256), 16384)
      : DEFAULT_PLAYGROUND_POLICY.maxTokensCap;
  const maxTemp =
    typeof raw?.maxTemp === "number" && Number.isFinite(raw.maxTemp)
      ? Math.min(Math.max(Number(raw.maxTemp.toFixed(2)), 0), 2)
      : DEFAULT_PLAYGROUND_POLICY.maxTemp;
  const dailyRunQuota =
    typeof raw?.dailyRunQuota === "number" && Number.isFinite(raw.dailyRunQuota)
      ? Math.min(Math.max(Math.round(raw.dailyRunQuota), 0), 1000)
      : DEFAULT_PLAYGROUND_POLICY.dailyRunQuota;

  return {
    allowedSlots: allowedSlots.length > 0 ? allowedSlots : ["tailored_cv", "cover_letter"],
    allowedModels: Array.from(new Set(allowedModels)),
    maxTokensCap,
    maxTemp,
    dailyRunQuota,
    allowSystemPromptEdit: typeof raw?.allowSystemPromptEdit === "boolean" ? raw.allowSystemPromptEdit : true,
    requireGuardrails: typeof raw?.requireGuardrails === "boolean" ? raw.requireGuardrails : true,
    updatedAt: typeof raw?.updatedAt === "string" && raw.updatedAt ? raw.updatedAt : new Date().toISOString(),
    updatedBy: typeof raw?.updatedBy === "string" && raw.updatedBy ? raw.updatedBy : "system",
  };
}

function playgroundDir(): string {
  return path.join(careerOpsRoot(), ".career-ops-web", "playground");
}

function projectsFile(): string {
  return path.join(playgroundDir(), "projects.json");
}

function policyFile(): string {
  return path.join(playgroundDir(), "policy.json");
}

function runsFile(): string {
  return path.join(playgroundDir(), "runs.json");
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
    }
  } catch {
  }
  return fallback;
}

let playgroundSchemaReady = false;

async function ensurePlaygroundSchema(): Promise<void> {
  if (!isMysqlEnabled() || playgroundSchemaReady) return;
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS prompt_playground_projects (
      id VARCHAR(80) NOT NULL PRIMARY KEY,
      owner VARCHAR(120) NOT NULL,
      title VARCHAR(200) NOT NULL,
      slot VARCHAR(40) NOT NULL,
      payload_json LONGTEXT NOT NULL,
      created_at VARCHAR(40) NOT NULL,
      updated_at VARCHAR(40) NOT NULL,
      INDEX idx_pg_owner_updated (owner, updated_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS prompt_playground_policy (
      id VARCHAR(40) NOT NULL PRIMARY KEY,
      policy_json LONGTEXT NOT NULL,
      updated_at VARCHAR(40) NOT NULL,
      updated_by VARCHAR(120) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS prompt_playground_runs (
      id VARCHAR(80) NOT NULL PRIMARY KEY,
      owner VARCHAR(120) NOT NULL,
      project_id VARCHAR(80) NOT NULL,
      slot VARCHAR(40) NOT NULL,
      run_date VARCHAR(16) NOT NULL,
      model VARCHAR(120) NOT NULL,
      total_tokens INT NOT NULL DEFAULT 0,
      latency_ms INT NOT NULL DEFAULT 0,
      created_at VARCHAR(40) NOT NULL,
      INDEX idx_pg_runs_owner_date (owner, run_date)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  playgroundSchemaReady = true;
}

export async function loadPlaygroundPolicy(): Promise<PlaygroundPolicy> {
  if (isMysqlEnabled()) {
    await ensurePlaygroundSchema();
    const pool = getMysqlPool();
    const [rows] = await pool.query(
      "SELECT policy_json FROM prompt_playground_policy WHERE id = 'default' LIMIT 1",
    );
    const row = Array.isArray(rows) ? (rows[0] as { policy_json?: string } | undefined) : undefined;
    if (row?.policy_json) {
      try {
        return sanitizePolicy(JSON.parse(row.policy_json));
      } catch {
        return { ...DEFAULT_PLAYGROUND_POLICY };
      }
    }
    return { ...DEFAULT_PLAYGROUND_POLICY };
  }
  return sanitizePolicy(readJsonFile<Partial<PlaygroundPolicy>>(policyFile(), DEFAULT_PLAYGROUND_POLICY));
}

export async function savePlaygroundPolicy(
  input: Partial<PlaygroundPolicy>,
  updatedBy: string,
): Promise<PlaygroundPolicy> {
  const next = sanitizePolicy({
    ...input,
    updatedAt: new Date().toISOString(),
    updatedBy,
  });
  if (isMysqlEnabled()) {
    await ensurePlaygroundSchema();
    const pool = getMysqlPool();
    await pool.execute(
      `INSERT INTO prompt_playground_policy (id, policy_json, updated_at, updated_by)
       VALUES ('default', ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         policy_json = VALUES(policy_json),
         updated_at = VALUES(updated_at),
         updated_by = VALUES(updated_by)`,
      [JSON.stringify(next), next.updatedAt, next.updatedBy],
    );
    return next;
  }
  atomicWriteFile(policyFile(), JSON.stringify(next, null, 2));
  return next;
}

function normalizeProject(raw: Partial<PlaygroundProject>, owner: string): PlaygroundProject {
  const now = new Date().toISOString();
  return {
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : `pg-${crypto.randomUUID().slice(0, 8)}`,
    owner: typeof raw.owner === "string" && raw.owner.trim() ? raw.owner.trim() : owner,
    title: typeof raw.title === "string" && raw.title.trim() ? raw.title.trim().slice(0, 120) : "Untitled Playground",
    slot: isValidPlaygroundSlot(raw.slot) ? raw.slot : "tailored_cv",
    basePromptId: typeof raw.basePromptId === "string" ? raw.basePromptId : "",
    presetId: typeof raw.presetId === "string" ? raw.presetId : "",
    systemPrompt: typeof raw.systemPrompt === "string" ? raw.systemPrompt : "",
    userTemplate: typeof raw.userTemplate === "string" ? raw.userTemplate : "",
    modelOverride: typeof raw.modelOverride === "string" ? raw.modelOverride.trim() : "",
    compareModel: typeof raw.compareModel === "string" ? raw.compareModel.trim() : "",
    temperature:
      typeof raw.temperature === "number" && Number.isFinite(raw.temperature)
        ? Math.min(Math.max(Number(raw.temperature.toFixed(2)), 0), 2)
        : 0.2,
    maxTokens:
      typeof raw.maxTokens === "number" && Number.isFinite(raw.maxTokens)
        ? Math.min(Math.max(Math.round(raw.maxTokens), 256), 16384)
        : 2048,
    attachedPipelineId: typeof raw.attachedPipelineId === "string" ? raw.attachedPipelineId : "",
    manualJd: typeof raw.manualJd === "string" ? raw.manualJd : "",
    customCv: typeof raw.customCv === "string" ? raw.customCv : "",
    lastRunSnapshot: raw.lastRunSnapshot && typeof raw.lastRunSnapshot === "object" ? raw.lastRunSnapshot : null,
    createdAt: typeof raw.createdAt === "string" && raw.createdAt ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === "string" && raw.updatedAt ? raw.updatedAt : now,
  };
}

export async function listPlaygroundProjects(owner: string, includeAll = false): Promise<PlaygroundProject[]> {
  if (isMysqlEnabled()) {
    await ensurePlaygroundSchema();
    const pool = getMysqlPool();
    const [rows] = includeAll
      ? await pool.query("SELECT payload_json FROM prompt_playground_projects ORDER BY updated_at DESC LIMIT 200")
      : await pool.query(
          "SELECT payload_json FROM prompt_playground_projects WHERE owner = ? ORDER BY updated_at DESC LIMIT 100",
          [owner],
        );
    const list = Array.isArray(rows) ? (rows as Array<{ payload_json?: string }>) : [];
    const out: PlaygroundProject[] = [];
    for (const row of list) {
      if (!row.payload_json) continue;
      try {
        out.push(normalizeProject(JSON.parse(row.payload_json), owner));
      } catch {
      }
    }
    return out;
  }
  const all = readJsonFile<PlaygroundProject[]>(projectsFile(), []);
  const filtered = includeAll ? all : all.filter((p) => p.owner === owner);
  return filtered.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
}

export async function getPlaygroundProject(id: string): Promise<PlaygroundProject | null> {
  if (isMysqlEnabled()) {
    await ensurePlaygroundSchema();
    const pool = getMysqlPool();
    const [rows] = await pool.query(
      "SELECT owner, payload_json FROM prompt_playground_projects WHERE id = ? LIMIT 1",
      [id],
    );
    const row = Array.isArray(rows) ? (rows[0] as { owner?: string; payload_json?: string } | undefined) : undefined;
    if (!row?.payload_json) return null;
    try {
      return normalizeProject(JSON.parse(row.payload_json), row.owner || "");
    } catch {
      return null;
    }
  }
  const all = readJsonFile<PlaygroundProject[]>(projectsFile(), []);
  return all.find((p) => p.id === id) || null;
}

export async function createPlaygroundProject(
  owner: string,
  input: Partial<PlaygroundProject>,
): Promise<PlaygroundProject> {
  const now = new Date().toISOString();
  const project = normalizeProject({ ...input, id: `pg-${crypto.randomUUID().slice(0, 8)}`, owner, createdAt: now, updatedAt: now }, owner);
  if (isMysqlEnabled()) {
    await ensurePlaygroundSchema();
    const pool = getMysqlPool();
    await pool.execute(
      `INSERT INTO prompt_playground_projects (id, owner, title, slot, payload_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [project.id, project.owner, project.title, project.slot, JSON.stringify(project), project.createdAt, project.updatedAt],
    );
    return project;
  }
  const all = readJsonFile<PlaygroundProject[]>(projectsFile(), []);
  all.unshift(project);
  atomicWriteFile(projectsFile(), JSON.stringify(all, null, 2));
  return project;
}

export async function updatePlaygroundProject(
  id: string,
  owner: string,
  patch: Partial<PlaygroundProject>,
): Promise<PlaygroundProject | null> {
  const existing = await getPlaygroundProject(id);
  if (!existing) return null;
  const next = normalizeProject(
    {
      ...existing,
      ...patch,
      id: existing.id,
      owner: existing.owner,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
    },
    owner,
  );
  if (isMysqlEnabled()) {
    await ensurePlaygroundSchema();
    const pool = getMysqlPool();
    await pool.execute(
      `UPDATE prompt_playground_projects
       SET title = ?, slot = ?, payload_json = ?, updated_at = ?
       WHERE id = ?`,
      [next.title, next.slot, JSON.stringify(next), next.updatedAt, next.id],
    );
    return next;
  }
  const all = readJsonFile<PlaygroundProject[]>(projectsFile(), []);
  const idx = all.findIndex((p) => p.id === id);
  if (idx === -1) return null;
  all[idx] = next;
  atomicWriteFile(projectsFile(), JSON.stringify(all, null, 2));
  return next;
}

export async function deletePlaygroundProject(id: string): Promise<boolean> {
  if (isMysqlEnabled()) {
    await ensurePlaygroundSchema();
    const pool = getMysqlPool();
    const [res] = await pool.execute("DELETE FROM prompt_playground_projects WHERE id = ?", [id]);
    const affected = Number((res as { affectedRows?: number } | undefined)?.affectedRows || 0);
    return affected > 0;
  }
  const all = readJsonFile<PlaygroundProject[]>(projectsFile(), []);
  const next = all.filter((p) => p.id !== id);
  if (next.length === all.length) return false;
  atomicWriteFile(projectsFile(), JSON.stringify(next, null, 2));
  return true;
}

export async function countDailyPlaygroundRuns(owner: string): Promise<number> {
  const effectiveTz = await resolveEffectiveTimezone();
  const today = getDateKeyInTimeZone(new Date(), effectiveTz);
  if (isMysqlEnabled()) {
    await ensurePlaygroundSchema();
    const pool = getMysqlPool();
    const [rows] = await pool.query(
      "SELECT COUNT(*) AS cnt FROM prompt_playground_runs WHERE owner = ? AND run_date = ?",
      [owner, today],
    );
    const row = Array.isArray(rows) ? (rows[0] as { cnt?: number } | undefined) : undefined;
    return Number(row?.cnt || 0);
  }
  const all = readJsonFile<Array<{ owner: string; runDate: string }>>(runsFile(), []);
  return all.filter((r) => r.owner === owner && r.runDate === today).length;
}

export async function recordPlaygroundRun(entry: {
  owner: string;
  projectId: string;
  slot: PlaygroundSlot;
  model: string;
  totalTokens: number;
  latencyMs: number;
}): Promise<void> {
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const id = `pgr-${crypto.randomUUID().slice(0, 8)}`;
  if (isMysqlEnabled()) {
    await ensurePlaygroundSchema();
    const pool = getMysqlPool();
    await pool.execute(
      `INSERT INTO prompt_playground_runs (id, owner, project_id, slot, run_date, model, total_tokens, latency_ms, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, entry.owner, entry.projectId, entry.slot, today, entry.model, entry.totalTokens, entry.latencyMs, now],
    );
    return;
  }
  const all = readJsonFile<Array<Record<string, unknown>>>(runsFile(), []);
  all.unshift({ id, ...entry, runDate: today, createdAt: now });
  atomicWriteFile(runsFile(), JSON.stringify(all.slice(0, 500), null, 2));
}

function readBaseCvText(): string {
  const root = careerOpsRoot();
  const candidates = [
    path.join(root, "cv.md"),
    path.join(root, "data", "cv.md"),
    path.join(root, "templates", "cv.md"),
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return fs.readFileSync(p, "utf8");
    } catch {
    }
  }
  return "";
}

export function listPlaygroundPipelineJobs(): PlaygroundPipelineJob[] {
  const apps = readApplications();
  const baseCv = readBaseCvText();
  const slice = apps.slice(0, 50);
  return slice.map((app) => {
    const report = readReport(app.n);
    const sections = report?.content ? extractReportSections(report.content) : { jd: "", customizationPlan: "", matchWithCv: "" };
    return {
      id: app.n,
      n: app.n,
      company: app.company || "Unknown",
      role: app.role || "Unknown Role",
      score: app.score || "-",
      status: app.status || "-",
      jd: sections.jd,
      customizationPlan: sections.customizationPlan,
      matchWithCv: sections.matchWithCv,
      cvSnippet: baseCv,
    };
  });
}
