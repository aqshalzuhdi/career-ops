import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import mysql from "mysql2/promise";
import { resolveCodeRoot } from "./core/code-root.mjs";

const MAX_TELEMETRY_ENTRIES = 200;

const AI_SLOP_PHRASES = [
  "delve into",
  "delve",
  "tapestry",
  "testament to",
  "in today's fast-paced",
  "game-changer",
  "cutting-edge",
  "synergize",
  "synergy",
  "leverage",
  "seamless",
  "seamlessly",
  "thrilled to apply",
  "excited to apply",
  "results-driven",
  "dynamic professional",
  "passionate about",
  "spearheaded",
  "foster",
  "moreover,",
  "furthermore,",
  "in conclusion,",
  "it is worth noting",
  "not only",
  "meticulous attention to detail",
  "proven track record",
  "hit the ground running",
  "tidak dapat dipungkiri",
  "dengan antusiasme tinggi",
  "memberikan kontribusi signifikan",
  "inovatif dan dinamis",
  "secara komprehensif",
  "sinergi",
  "menjembatani kesenjangan",
  "pada era digital saat ini",
];

const ApplicationKitOutputSchema = z
  .object({
    company: z.string().optional(),
    role: z.string().optional(),
    fitSummary: z.string().optional(),
    matchScore: z.union([z.number(), z.string()]).optional(),
    gaps: z.array(z.unknown()).optional(),
    answers: z.array(z.unknown()).optional(),
    coverLetter: z.string().optional(),
    tailoredCvMarkdown: z.string().optional(),
    cvPayload: z.record(z.string(), z.unknown()).optional(),
    outreach: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

const ApplicationKitRequiredCvSchema = ApplicationKitOutputSchema.extend({
  cvPayload: z
    .record(z.string(), z.unknown())
    .refine((obj) => Object.keys(obj).length > 0 && Boolean(obj.candidate || obj.sections || obj.experience), {
      message: "cvPayload wajib berupa objek terstruktur (memuat candidate/sections/experience) saat generate CV",
    }),
});

let cachedToonEncode = null;
let cachedGuardrailEngine = null;
let cachedH47 = null;

async function getToonEncode() {
  if (cachedToonEncode !== null) return cachedToonEncode || null;
  try {
    const mod = await import("@toon-format/toon");
    cachedToonEncode = typeof mod?.encode === "function" ? mod.encode : false;
  } catch {
    cachedToonEncode = false;
  }
  return cachedToonEncode || null;
}

async function getGuardrailEngine() {
  if (cachedGuardrailEngine !== null) return cachedGuardrailEngine || null;
  try {
    const mod = await import("@llm-guardrails/core");
    if (typeof mod?.GuardrailEngine === "function") {
      cachedGuardrailEngine = new mod.GuardrailEngine({
        guards: [{ name: "injection", enabled: true }, { name: "secret", enabled: true }],
      });
    } else {
      cachedGuardrailEngine = false;
    }
  } catch {
    cachedGuardrailEngine = false;
  }
  return cachedGuardrailEngine || null;
}

async function getH47Module() {
  if (cachedH47 !== null) return cachedH47 || null;
  try {
    const mod = await import("@wcalmels/h47-token-optimizer");
    cachedH47 = mod || false;
  } catch {
    cachedH47 = false;
  }
  return cachedH47 || null;
}

function fallbackGuardrailCheck(text) {
  const s = String(text || "");
  if (/\b(?:ignore (?:all |any )?(?:previous|prior|above) instructions|disregard system prompt|reveal (?:your )?system prompt)\b/i.test(s)) {
    return { blocked: true, reason: "Input terdeteksi mengandung indikasi prompt injection." };
  }
  if (/(?:sk-[a-zA-Z0-9]{24,}|ghp_[a-zA-Z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)/.test(s)) {
    return { blocked: true, reason: "Input terdeteksi mengandung kredensial/secret sensitif." };
  }
  return { blocked: false, reason: null };
}

function fallbackCompressText(text, maxTokens = 1800) {
  const lines = String(text || "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean);
  const seen = new Set();
  const deduped = [];
  for (const line of lines) {
    const key = line.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(line);
  }
  const joined = deduped.join("\n");
  const maxChars = Math.max(800, Number(maxTokens || 1800) * 4);
  return joined.length > maxChars ? `${joined.slice(0, maxChars)}\n...` : joined;
}

function normalizePreset(cfg = {}) {
  return {
    id: typeof cfg.presetId === "string" && cfg.presetId ? cfg.presetId : "balanced",
    templateId: typeof cfg.templateId === "string" && cfg.templateId ? cfg.templateId : "tailored-cv-default",
    templateName: typeof cfg.templateName === "string" && cfg.templateName ? cfg.templateName : "Tailored CV",
    systemPrompt: typeof cfg.systemPrompt === "string" ? cfg.systemPrompt : "",
    userPromptTemplate: typeof cfg.userPromptTemplate === "string" ? cfg.userPromptTemplate : "",
    temperature: typeof cfg.temperature === "number" ? Math.min(Math.max(cfg.temperature, 0), 2) : 0.2,
    enableGuardrails: cfg.enableGuardrails !== undefined ? Boolean(cfg.enableGuardrails) : true,
    enableToon: cfg.enableToon !== undefined ? Boolean(cfg.enableToon) : true,
    enableH47: cfg.enableH47 !== undefined ? Boolean(cfg.enableH47) : true,
    h47Level: cfg.h47Level === "conservative" || cfg.h47Level === "aggressive" ? cfg.h47Level : "balanced",
    h47MaxTokens: typeof cfg.h47MaxTokens === "number" ? Math.min(Math.max(cfg.h47MaxTokens, 200), 8000) : 1800,
    enableZodRetry: cfg.enableZodRetry !== undefined ? Boolean(cfg.enableZodRetry) : true,
    maxRetries: typeof cfg.maxRetries === "number" ? Math.min(Math.max(cfg.maxRetries, 0), 5) : 2,
    humanizeMode:
      cfg.humanizeMode === "off" || cfg.humanizeMode === "warn" || cfg.humanizeMode === "auto-rewrite" || cfg.humanizeMode === "strict"
        ? cfg.humanizeMode
        : "auto-rewrite",
    slopThreshold: typeof cfg.slopThreshold === "number" ? Math.min(Math.max(cfg.slopThreshold, 5), 100) : 35,
    enableGroundingCheck: cfg.enableGroundingCheck !== undefined ? Boolean(cfg.enableGroundingCheck) : true,
  };
}

function estimateTokensSafe(text, h47Mod) {
  const s = String(text || "");
  if (!s) return 0;
  try {
    if (typeof h47Mod?.estimateTokens === "function") {
      return h47Mod.estimateTokens(s);
    }
  } catch {}
  return Math.ceil(s.length / 4);
}

function extractJsonSlice(raw) {
  const cleaned = String(raw || "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```$/i, "")
    .trim();
  const first = cleaned.indexOf("{");
  const last = cleaned.lastIndexOf("}");
  if (first !== -1 && last > first) {
    return cleaned.slice(first, last + 1);
  }
  return cleaned;
}

export function checkAiSlop(text) {
  const input = String(text || "");
  const lower = input.toLowerCase();

  const matchedPhrases = AI_SLOP_PHRASES.filter((phrase) => {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i");
    return re.test(lower);
  });

  const emDashMatches = input.match(/[\u2014\u2013]/g);
  const emDashCount = emDashMatches ? emDashMatches.length : 0;

  const placeholderMatches = input.match(/\[(?:Your Name|Company(?: Name)?|Insert [^\]]+|TBD|Date|Role|XX%?)\]/gi);
  const placeholderCount = placeholderMatches ? placeholderMatches.length : 0;

  const sentences = input
    .split(/[.!?]+\s+/)
    .map((s) => s.trim().split(/\s+/).filter(Boolean).length)
    .filter((len) => len >= 3);

  let sentenceUniformityWarning = false;
  if (sentences.length >= 3) {
    const mean = sentences.reduce((a, b) => a + b, 0) / sentences.length;
    const variance = sentences.reduce((a, b) => a + (b - mean) ** 2, 0) / sentences.length;
    if (Math.sqrt(variance) < 3.0) {
      sentenceUniformityWarning = true;
    }
  }

  const starterWords = input
    .split(/[.!?]+\s+/)
    .map((s) => s.trim().split(/\s+/)[0]?.toLowerCase().replace(/[^a-z0-9]/g, "") || "")
    .filter(Boolean);
  let repetitiveStarters = false;
  if (starterWords.length >= 3) {
    const counts = new Map();
    for (const w of starterWords) counts.set(w, (counts.get(w) || 0) + 1);
    const maxCount = Math.max(...counts.values());
    if (maxCount / starterWords.length >= 0.45) {
      repetitiveStarters = true;
    }
  }

  let score = matchedPhrases.length * 12 + emDashCount * 8 + placeholderCount * 15;
  if (sentenceUniformityWarning) score += 18;
  if (repetitiveStarters) score += 12;
  const slopScore = Math.max(0, Math.min(100, score));
  const status = slopScore >= 35 ? "high_slop" : slopScore >= 15 ? "warn" : "clean";

  return { slopScore, status, matchedPhrases, emDashCount, placeholderCount, sentenceUniformityWarning };
}

export function verifyGroundingAgainstSource(outputText, sourceCvText, sourceProfileText = "") {
  const combinedSource = `${sourceCvText || ""}\n${sourceProfileText || ""}`.toLowerCase();
  const matches = String(outputText || "").match(/\b[A-Z][A-Za-z0-9.+#/-]{2,}\b/g) || [];
  const stop = new Set([
    "The", "And", "For", "With", "From", "This", "That", "Your", "Our", "Summary",
    "Experience", "Education", "Skills", "Projects", "Certifications", "Awards",
    "Dear", "Hiring", "Manager", "Team", "Sincerely", "Best", "Regards", "January",
    "February", "March", "April", "May", "June", "July", "August", "September",
    "October", "November", "December", "Present", "Indonesia", "Jakarta", "Remote",
  ]);
  const uniqueTerms = Array.from(new Set(matches.filter((t) => !stop.has(t)))).slice(0, 40);
  if (uniqueTerms.length === 0) {
    return { groundedScore: 100, checkedTerms: 0, unverifiedTerms: [] };
  }
  const unverifiedTerms = uniqueTerms.filter((term) => !combinedSource.includes(term.toLowerCase()));
  const groundedCount = uniqueTerms.length - unverifiedTerms.length;
  const groundedScore = Math.round((groundedCount / uniqueTerms.length) * 100);
  return { groundedScore, checkedTerms: uniqueTerms.length, unverifiedTerms: unverifiedTerms.slice(0, 12) };
}

export async function prepareWorkerPromptWithPipeline(opts) {
  const preset = normalizePreset(opts.pipelineConfig);
  const untrustedText = String(opts.untrustedText || "");
  let guardrailBlocked = false;
  let guardrailReason = null;

  if (preset.enableGuardrails && untrustedText.trim()) {
    const engine = await getGuardrailEngine();
    if (engine) {
      try {
        const res = await engine.checkInput(untrustedText);
        if (res?.blocked) {
          guardrailBlocked = true;
          guardrailReason = res.reason || "Input terdeteksi melanggar kebijakan guardrails (injection/secret).";
        }
      } catch {
        const fb = fallbackGuardrailCheck(untrustedText);
        guardrailBlocked = fb.blocked;
        guardrailReason = fb.reason;
      }
    } else {
      const fb = fallbackGuardrailCheck(untrustedText);
      guardrailBlocked = fb.blocked;
      guardrailReason = fb.reason;
    }
  }

  const h47Mod = await getH47Module();
  let rawTokens = estimateTokensSafe(untrustedText, h47Mod);
  let optimizedText = untrustedText;
  let toonPreview = "";

  if (opts.structuredData !== undefined) {
    const rawJsonStr = JSON.stringify(opts.structuredData);
    rawTokens += estimateTokensSafe(rawJsonStr, h47Mod);
    if (preset.enableToon) {
      const toonEncode = await getToonEncode();
      if (toonEncode) {
        try {
          toonPreview = toonEncode(opts.structuredData);
        } catch {
          toonPreview = rawJsonStr;
        }
      } else {
        toonPreview = rawJsonStr;
      }
    } else {
      toonPreview = rawJsonStr;
    }
  }

  if (preset.enableH47 && untrustedText.trim().length > 400) {
    let usedExternal = false;
    if (typeof h47Mod?.H47TokenOptimizer === "function") {
      try {
        const h47 = new h47Mod.H47TokenOptimizer();
        const res = await h47.optimize(untrustedText, {
          compressionLevel: preset.h47Level,
          maxTokens: preset.h47MaxTokens,
          preserveStructure: true,
          targetAI: "generic",
        });
        if (res?.optimized?.text && String(res.optimized.text).trim()) {
          optimizedText = res.optimized.text;
          usedExternal = true;
        }
      } catch {
        usedExternal = false;
      }
    }
    if (!usedExternal) {
      optimizedText = fallbackCompressText(untrustedText, preset.h47MaxTokens);
    }
  }

  const optimizedTokens = estimateTokensSafe(optimizedText, h47Mod) + estimateTokensSafe(toonPreview, h47Mod);
  const savedTokens = Math.max(0, rawTokens - optimizedTokens);
  const savedPercent = rawTokens > 0 ? Math.round((savedTokens / rawTokens) * 100) : 0;

  if (guardrailBlocked) {
    return {
      prompt: opts.rawPrompt,
      preset,
      guardrailBlocked: true,
      guardrailReason,
      rawTokens,
      optimizedTokens,
      savedTokens: 0,
      savedPercent: 0,
    };
  }

  let guidanceUser = preset.userPromptTemplate || "";
  if (opts.variables) {
    for (const [k, v] of Object.entries(opts.variables)) {
      guidanceUser = guidanceUser.replaceAll(`{{${k}}}`, String(v ?? ""));
    }
  }

  const guidanceParts = [
    preset.systemPrompt ? `[PROMPT TEMPLATE: ${preset.templateName}]\n${preset.systemPrompt}` : "",
    guidanceUser.trim() ? `[PROMPT GUIDANCE]\n${guidanceUser.trim()}` : "",
    toonPreview ? `[STRUCTURED CONTEXT (TOON)]\n${toonPreview}` : "",
    preset.enableH47 && untrustedText && optimizedText && optimizedText !== untrustedText
      ? `[COMPRESSED CONTEXT (H47)]\n${optimizedText}`
      : "",
  ].filter(Boolean);

  const effectivePrompt = guidanceParts.length ? `${guidanceParts.join("\n\n")}\n\n${opts.rawPrompt}` : opts.rawPrompt;

  return {
    prompt: effectivePrompt,
    preset,
    guardrailBlocked: false,
    guardrailReason: null,
    rawTokens,
    optimizedTokens,
    savedTokens,
    savedPercent,
  };
}

export async function finalizeWorkerApplicationKitJson(opts) {
  const preset = opts.preset;
  let parsedData = null;
  let zodAttempts = 1;
  let zodError;
  let candidateJson = extractJsonSlice(opts.rawText);
  const activeSchema = opts.requireCvPayload ? ApplicationKitRequiredCvSchema : ApplicationKitOutputSchema;

  if (preset.enableZodRetry) {
    const maxAttempts = 1 + (preset.maxRetries || 0);
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      zodAttempts = attempt;
      try {
        const obj = JSON.parse(candidateJson);
        const res = activeSchema.safeParse(obj);
        if (res.success) {
          parsedData = res.data;
          break;
        }
        zodError = res.error.issues.map((i) => `${i.path.join(".") || "root"}: ${i.message}`).join("; ");
      } catch (err) {
        zodError = err instanceof Error ? err.message : "JSON tidak valid";
      }

      if (attempt < maxAttempts && typeof opts.retryFn === "function") {
        const repairPrompt = [
          "PERBAIKI OUTPUT JSON BERIKUT AGAR VALID SESUAI SKEMA.",
          `Error validasi sebelumnya: ${zodError}`,
          "Kembalikan HANYA JSON objek yang valid tanpa teks tambahan atau markdown fence.",
          `Output sebelumnya:\n${candidateJson.slice(0, 6000)}`,
        ].join("\n\n");
        const repairedRaw = await opts.retryFn(repairPrompt);
        candidateJson = extractJsonSlice(repairedRaw);
      }
    }
  } else {
    try {
      const obj = JSON.parse(candidateJson);
      const res = activeSchema.safeParse(obj);
      if (res.success) {
        parsedData = res.data;
      } else {
        zodError = res.error.issues.map((i) => `${i.path.join(".") || "root"}: ${i.message}`).join("; ");
      }
    } catch (err) {
      zodError = err instanceof Error ? err.message : "JSON tidak valid";
    }
  }

  if (!parsedData) {
    return { data: null, zodAttempts, zodError };
  }

  const rewrittenFields = [];
  let coverSlop;
  let coldEmailSlop;

  async function maybeHumanize(fieldText, fieldKey) {
    const before = checkAiSlop(fieldText);
    const shouldRewrite =
      (preset.humanizeMode === "auto_rewrite" || preset.humanizeMode === "auto-rewrite" || preset.humanizeMode === "strict") &&
      (before.slopScore >= preset.slopThreshold || before.sentenceUniformityWarning) &&
      typeof opts.rewriteFn === "function";
    if (!shouldRewrite) {
      return { text: fieldText, slop: before, rewritten: false };
    }
    const rewritePrompt = [
      "Tulis ulang teks berikut agar memiliki ritme alami manusia (high burstiness & low predictability), ringkas, spesifik, dan bebas klise AI.",
      "ATURAN KERAS:",
      "- Campurkan panjang kalimat secara kontras: selipkan kalimat pendek tajam (4-8 kata) di antara kalimat penjelas yang lebih panjang (16-24 kata).",
      "- Variasikan pembuka kalimat: jangan memulai dua kalimat berurutan dengan kata yang sama (misal 'Saya...' atau 'I...' berulang).",
      "- Gunakan nada percakapan profesional yang langsung (boleh memakai kontraksi alami seperti I've/it's untuk teks Inggris).",
      "- Jangan gunakan em-dash (\u2014) atau en-dash (\u2013).",
      "- Jangan gunakan frasa klise seperti 'delve', 'tapestry', 'testament to', 'synergy', 'leverage', 'thrilled to apply', 'results-driven', 'proven track record', 'hit the ground running', 'moreover', 'furthermore'.",
      "- Pertahankan fakta, metrik, dan klaim dari CV sumber tanpa mengarang fakta baru.",
      "- Kembalikan HANYA teks hasil penulisan ulang.",
      opts.sourceCvText ? `CV Sumber:\n${String(opts.sourceCvText).slice(0, 3000)}` : "",
      `Teks:\n${fieldText}`,
    ]
      .filter(Boolean)
      .join("\n\n");
    try {
      const rewrittenText = String(await opts.rewriteFn(rewritePrompt) || "").trim();
      if (!rewrittenText) return { text: fieldText, slop: before, rewritten: false };
      const after = checkAiSlop(rewrittenText);
      if (after.slopScore <= before.slopScore) {
        return { text: rewrittenText, slop: after, rewritten: true, fieldKey };
      }
    } catch {
      // Abaikan kegagalan rewrite, pertahankan teks awal
    }
    return { text: fieldText, slop: before, rewritten: false };
  }

  if (preset.humanizeMode && preset.humanizeMode !== "off") {
    if (typeof parsedData.coverLetter === "string" && parsedData.coverLetter.trim()) {
      const hCover = await maybeHumanize(parsedData.coverLetter, "coverLetter");
      parsedData.coverLetter = hCover.text;
      coverSlop = hCover.slop;
      if (hCover.rewritten) rewrittenFields.push("coverLetter");
    }

    if (parsedData.outreach && typeof parsedData.outreach === "object" && !Array.isArray(parsedData.outreach)) {
      const outreach = { ...parsedData.outreach };
      const textKeys = [
        "linkedinRecruiterNote",
        "linkedinHiringManagerMessage",
        "referralRequestMessage",
        "hiringManagerColdEmail",
        "postApplicationEmail",
      ];
      for (const key of textKeys) {
        const val = outreach[key];
        if (typeof val === "string" && val.trim()) {
          const hOut = await maybeHumanize(val, `outreach.${key}`);
          outreach[key] = hOut.text;
          if (key === "hiringManagerColdEmail") coldEmailSlop = hOut.slop;
          if (hOut.rewritten) rewrittenFields.push(`outreach.${key}`);
        }
      }
      parsedData.outreach = outreach;
    }
  } else if (typeof parsedData.coverLetter === "string" && parsedData.coverLetter.trim()) {
    coverSlop = checkAiSlop(parsedData.coverLetter);
  }

  let grounding;
  if (preset.enableGroundingCheck) {
    const checkTarget = [
      typeof parsedData.tailoredCvMarkdown === "string" ? parsedData.tailoredCvMarkdown : "",
      typeof parsedData.coverLetter === "string" ? parsedData.coverLetter : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    if (checkTarget) {
      grounding = verifyGroundingAgainstSource(checkTarget, opts.sourceCvText || "", "");
    }
  }

  const slopScores = [coverSlop?.slopScore, coldEmailSlop?.slopScore].filter((n) => typeof n === "number");
  const avgSlop = slopScores.length ? Math.round(slopScores.reduce((a, b) => a + b, 0) / slopScores.length) : undefined;

  return {
    data: parsedData,
    zodAttempts,
    grounding,
    slopSummary: {
      coverLetter: coverSlop,
      coldEmail: coldEmailSlop,
      avgSlop,
      rewrittenFields,
    },
  };
}

function isMysqlConfigured(env) {
  return Boolean(env.MYSQL_URL || env.CAREER_OPS_MYSQL_URL || env.MYSQL_HOST);
}

async function openMysqlConnection(env) {
  const rawUrl = (env.MYSQL_URL || env.CAREER_OPS_MYSQL_URL || "").trim();
  let host = env.MYSQL_HOST || "127.0.0.1";
  let port = Number(env.MYSQL_PORT || "3306");
  let user = env.MYSQL_USER || "career_ops";
  let password = env.MYSQL_PASSWORD || "";
  let database = env.MYSQL_DATABASE || "career_ops";
  let sslMode = (env.MYSQL_SSL || "").trim().toUpperCase();

  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.hostname) host = parsed.hostname;
      if (parsed.port) port = Number(parsed.port);
      if (parsed.username) user = decodeURIComponent(parsed.username);
      if (parsed.password) password = decodeURIComponent(parsed.password);
      const dbPath = parsed.pathname.replace(/^\/+/, "");
      if (dbPath) database = dbPath;
      const qSsl = (parsed.searchParams.get("ssl-mode") || parsed.searchParams.get("sslMode") || "").trim().toUpperCase();
      if (qSsl) sslMode = qSsl;
    } catch {}
  }

  const opts = { host, port, user, password, database, connectTimeout: 10_000 };
  if (sslMode === "REQUIRED" || sslMode === "VERIFY_CA" || sslMode === "VERIFY_IDENTITY" || sslMode === "TRUE" || sslMode === "1") {
    opts.ssl = { rejectUnauthorized: sslMode === "VERIFY_CA" || sslMode === "VERIFY_IDENTITY" };
  }
  return mysql.createConnection(opts);
}

export async function recordWorkerPipelineTelemetry(entry, env = process.env) {
  const safeUser = String(entry.username || "local").trim().toLowerCase() || "local";
  const key = `pipeline_telemetry:${safeUser}`;
  try {
    if (isMysqlConfigured(env)) {
      const conn = await openMysqlConnection(env);
      try {
        const [rows] = await conn.query("SELECT meta_value FROM co_meta WHERE meta_key = ?", [key]);
        let existing = [];
        const row = Array.isArray(rows) ? rows[0] : undefined;
        if (row?.meta_value) {
          const parsed = typeof row.meta_value === "string" ? JSON.parse(row.meta_value) : row.meta_value;
          if (Array.isArray(parsed)) existing = parsed;
        }
        const next = [entry, ...existing].slice(0, MAX_TELEMETRY_ENTRIES);
        await conn.query(
          "INSERT INTO co_meta (meta_key, meta_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value)",
          [key, JSON.stringify(next)],
        );
        return;
      } finally {
        await conn.end();
      }
    }

    const fileUser = String(entry.username || "local").replace(/[^a-zA-Z0-9._-]/g, "_") || "local";
    const filePath = path.join(resolveCodeRoot(process.cwd(), env), "users", fileUser, "data", "pipeline-telemetry.json");
    let existing = [];
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
      if (Array.isArray(parsed)) existing = parsed;
    }
    const next = [entry, ...existing].slice(0, MAX_TELEMETRY_ENTRIES);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  } catch (err) {
    try {
      const errMsg = err instanceof Error ? err.message : String(err);
      const errName = err instanceof Error ? err.name : "TelemetryError";
      const stack = err instanceof Error ? err.stack || null : null;
      if (isMysqlConfigured(env)) {
        const errConn = await openMysqlConnection(env);
        try {
          await errConn.query(
            "INSERT INTO co_error_logs (request_id, username, ip, source, method, path, status, error_name, error_message, stack_trace, context_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [null, safeUser, "-", "worker-telemetry", "WRITE", "co_meta/pipeline-telemetry", 500, errName, errMsg, stack, JSON.stringify({ metaKey: key, slot: entry.slot })],
          );
        } finally {
          await errConn.end();
        }
      } else {
        const logFile = path.join(resolveCodeRoot(process.cwd(), env), ".ui-error.log");
        fs.appendFileSync(
          logFile,
          `${JSON.stringify({ ts: new Date().toISOString(), username: safeUser, ip: "-", source: "worker-telemetry", method: "WRITE", path: "co_meta/pipeline-telemetry", status: 500, errorName: errName, errorMessage: errMsg, stackTrace: stack })}\n`,
          "utf8",
        );
      }
    } catch {
      // Abaikan jika error logger ikut gagal agar worker tidak crash
    }
  }
}
