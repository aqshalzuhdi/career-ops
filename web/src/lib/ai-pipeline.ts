import { z, type ZodType } from "zod";
import { encode as toonEncode } from "@toon-format/toon";
import { H47TokenOptimizer, estimateTokens as h47EstimateTokens } from "@wcalmels/h47-token-optimizer";
import { GuardrailEngine } from "@llm-guardrails/core";

export type PromptSlot =
  | "tailored_cv"
  | "cover_letter"
  | "application_kit"
  | "job_evaluate"
  | "cv_rewrite"
  | "assistant_chat"
  | "explore_discover"
  | "form_answers"
  | "apply_prefill"
  | "cv_ingest"
  | "portal_scan";

export interface PromptSlotInfo {
  id: PromptSlot;
  label: string;
  description: string;
  variables: string[];
  hasLockedOutputContract: boolean;
}

export const PROMPT_SLOTS: PromptSlotInfo[] = [
  {
    id: "tailored_cv",
    label: "Tailored CV",
    description: "Penyesuaian CV ATS berdasarkan CV master dan Job Description.",
    variables: ["{{cv_content}}", "{{profile}}", "{{job_description}}", "{{language}}"],
    hasLockedOutputContract: true,
  },
  {
    id: "cover_letter",
    label: "Cover Letter",
    description: "Pembuatan surat lamaran yang relevan dengan posisi target.",
    variables: ["{{cv_content}}", "{{profile}}", "{{job_description}}", "{{company}}", "{{role}}", "{{language}}"],
    hasLockedOutputContract: false,
  },
  {
    id: "application_kit",
    label: "Application Kit",
    description: "Paket lengkap: skor kecocokan, tailored CV, cover letter, jawaban form, dan outreach.",
    variables: ["{{cv_content}}", "{{profile}}", "{{job_description}}", "{{form_questions}}"],
    hasLockedOutputContract: true,
  },
  {
    id: "job_evaluate",
    label: "Job Evaluation",
    description: "Evaluasi kesesuaian lowongan kerja (A-F) dan strategi lamaran.",
    variables: ["{{cv_content}}", "{{profile}}", "{{job_description}}"],
    hasLockedOutputContract: true,
  },
  {
    id: "cv_rewrite",
    label: "CV Studio Rewrite",
    description: "Penulisan ulang bullet poin pengalaman agar lebih berdampak.",
    variables: ["{{instruction}}", "{{base_bullet}}", "{{tailored_bullet}}", "{{keywords}}"],
    hasLockedOutputContract: false,
  },
  {
    id: "assistant_chat",
    label: "Assistant Console",
    description: "Instruksi asisten karier interaktif di panel chat.",
    variables: ["{{memory}}", "{{setup_state}}", "{{page_context}}"],
    hasLockedOutputContract: false,
  },
  {
    id: "explore_discover",
    label: "Explore & Discover",
    description: "Pencarian dan pemeringkatan lowongan kerja berbasis profil kandidat.",
    variables: ["{{query}}", "{{profile}}", "{{offers_data}}"],
    hasLockedOutputContract: true,
  },
  {
    id: "form_answers",
    label: "Form Answers",
    description: "Penyusunan draf jawaban pertanyaan formulir lamaran berdasarkan CV dan memory.",
    variables: ["{{title}}", "{{fields}}", "{{memory}}"],
    hasLockedOutputContract: true,
  },
  {
    id: "apply_prefill",
    label: "Apply Prefill",
    description: "Pengisian otomatis formulir ATS dari profil, CV, dan memory kandidat.",
    variables: ["{{title}}", "{{fields}}", "{{memory}}", "{{cv_content}}"],
    hasLockedOutputContract: true,
  },
  {
    id: "cv_ingest",
    label: "CV Ingest",
    description: "Konversi dan normalisasi dokumen CV mentah (PDF/DOCX/teks) menjadi cv.md terstruktur.",
    variables: ["{{source}}"],
    hasLockedOutputContract: true,
  },
  {
    id: "portal_scan",
    label: "Portal Scan",
    description: "Penemuan portal karier dan ATS aktif yang sesuai target posisi kandidat.",
    variables: ["{{query}}", "{{profile}}", "{{cv_excerpt}}"],
    hasLockedOutputContract: true,
  },
];

export type HumanizeMode = "off" | "sanitize_only" | "auto_rewrite";

export type AnnotationCategory = "fact" | "keyword" | "tone" | "concise";

export interface PresetSampleAnnotation {
  phrase: string;
  category: AnnotationCategory;
  reason: string;
}

export interface PresetSampleOutput {
  summary: string;
  excerpt: string;
  annotations?: PresetSampleAnnotation[];
  generatedAt?: string;
}

export interface PipelinePreset {
  id: string;
  name: string;
  description: string;
  isDefault?: boolean;
  isSystem?: boolean;
  enableGuardrails: boolean;
  enableToon: boolean;
  enableH47: boolean;
  h47Level: "conservative" | "balanced" | "aggressive";
  h47MaxTokens: number;
  enableZodRetry: boolean;
  maxRetries: number;
  enableGroundingCheck: boolean;
  temperature: number;
  humanizeMode?: HumanizeMode;
  slopThreshold?: number;
  sampleOutput?: PresetSampleOutput;
}

export function getDefaultPipelinePresets(): PipelinePreset[] {
  return [
    {
      id: "balanced-recommended",
      name: "Gacor & Hemat Token (Recommended)",
      description: "Guardrails aktif, data tabular di-encode ke TOON, JD panjang dipadatkan H47 balanced, validasi Zod + cek anti-halusinasi.",
      isDefault: true,
      isSystem: true,
      enableGuardrails: true,
      enableToon: true,
      enableH47: true,
      h47Level: "balanced",
      h47MaxTokens: 1800,
      enableZodRetry: true,
      maxRetries: 2,
      enableGroundingCheck: true,
      temperature: 0.2,
      humanizeMode: "sanitize_only",
      slopThreshold: 25,
      sampleOutput: {
        summary: "Seimbang antara hemat token, kecocokan keyword lowongan, dan akurasi fakta CV.",
        excerpt: "Berpengalaman membangun layanan API pembayaran dengan Go dan Redis, memangkas latensi respons dari 800ms menjadi 180ms untuk 120rb transaksi harian.",
        annotations: [
          { phrase: "Go dan Redis", category: "keyword", reason: "Mengangkat stack utama yang dicari di lowongan kerja." },
          { phrase: "800ms menjadi 180ms", category: "fact", reason: "Mempertahankan metrik terukur asli dari CV tanpa dilebih-lebihkan." },
          { phrase: "120rb transaksi harian", category: "fact", reason: "Menjaga konteks skala sistem agar tetap faktual." },
        ],
      },
    },
    {
      id: "max-token-saver",
      name: "Ultra Hemat Token",
      description: "Kompresi H47 agresif untuk JD & konteks panjang serta serialisasi TOON untuk menekan biaya token seminimal mungkin.",
      isDefault: false,
      isSystem: true,
      enableGuardrails: true,
      enableToon: true,
      enableH47: true,
      h47Level: "aggressive",
      h47MaxTokens: 1000,
      enableZodRetry: true,
      maxRetries: 1,
      enableGroundingCheck: true,
      temperature: 0.1,
      humanizeMode: "sanitize_only",
      slopThreshold: 30,
      sampleOutput: {
        summary: "Super ringkas dan hemat biaya API untuk deskripsi lowongan yang sangat panjang.",
        excerpt: "Backend Engineer (Go, Redis): memangkas latensi API pembayaran 800ms -> 180ms pada skala 120rb transaksi/hari.",
        annotations: [
          { phrase: "Backend Engineer (Go, Redis):", category: "concise", reason: "Memadatkan peran dan skill inti dalam satu baris hemat token." },
          { phrase: "800ms -> 180ms", category: "fact", reason: "Menjaga angka inti dari CV setelah kompresi agresif." },
        ],
      },
    },
    {
      id: "strict-anti-halu",
      name: "Strict Anti-Halusinasi",
      description: "Prioritas akurasi fakta maksimal: temperature 0.1, Guardrails, Zod retry hingga 3x, dan Grounding Verifier ketat tanpa kompresi teks.",
      isDefault: false,
      isSystem: true,
      enableGuardrails: true,
      enableToon: true,
      enableH47: false,
      h47Level: "conservative",
      h47MaxTokens: 3200,
      enableZodRetry: true,
      maxRetries: 3,
      enableGroundingCheck: true,
      temperature: 0.1,
      humanizeMode: "auto_rewrite",
      slopThreshold: 20,
      sampleOutput: {
        summary: "Menjaga 100% fakta asli CV tanpa mengarang alat atau pengalaman baru, bebas klise AI.",
        excerpt: "Pada peran terakhir sebagai Backend Engineer, saya mengelola layanan API pembayaran berbasis Go dan Redis serta menurunkan latensi dari 800ms menjadi 180ms.",
        annotations: [
          { phrase: "Pada peran terakhir sebagai Backend Engineer", category: "fact", reason: "Mengutip jabatan dan ruang lingkup persis sesuai riwayat CV." },
          { phrase: "menurunkan latensi dari 800ms menjadi 180ms", category: "tone", reason: "Menghindari kata klise seperti 'sinergi' atau 'revolusioner', langsung ke fakta." },
        ],
      },
    },
    {
      id: "raw-passthrough",
      name: "Raw Passthrough (Tanpa Optimasi)",
      description: "Mengirim prompt apa adanya tanpa kompresi H47/TOON atau retry tambahan.",
      isDefault: false,
      isSystem: true,
      enableGuardrails: false,
      enableToon: false,
      enableH47: false,
      h47Level: "conservative",
      h47MaxTokens: 4000,
      enableZodRetry: false,
      maxRetries: 0,
      enableGroundingCheck: false,
      temperature: 0.3,
      humanizeMode: "off",
      slopThreshold: 100,
      sampleOutput: {
        summary: "Output mentah langsung dari model AI tanpa penyaringan gaya bahasa atau validasi ulang.",
        excerpt: "Dengan antusiasme tinggi, saya adalah profesional yang berorientasi hasil dengan rekam jejak terbukti dalam menciptakan sinergi pengembangan API Go.",
        annotations: [
          { phrase: "Dengan antusiasme tinggi", category: "tone", reason: "Frasa klise AI muncul apa adanya karena fitur anti-slop dimatikan." },
          { phrase: "rekam jejak terbukti dalam menciptakan sinergi", category: "tone", reason: "Kalimat generik tidak ditulis ulang ke bukti konkret." },
        ],
      },
    },
    {
      id: "human-natural-writer",
      name: "Natural Human Writer",
      description: "Gaya bahasa luwes seperti ditulis langsung oleh manusia, otomatis membersihkan frasa klise AI sambil menjaga fakta CV tetap jujur.",
      isDefault: false,
      isSystem: true,
      enableGuardrails: true,
      enableToon: true,
      enableH47: true,
      h47Level: "conservative",
      h47MaxTokens: 2400,
      enableZodRetry: true,
      maxRetries: 2,
      enableGroundingCheck: true,
      temperature: 0.45,
      humanizeMode: "auto_rewrite",
      slopThreshold: 15,
      sampleOutput: {
        summary: "Kalimat mengalir alami, sopan, langsung ke inti masalah tanpa terdeteksi seperti template robot.",
        excerpt: "Halo tim Engineering, saya melihat kalian sedang fokus menstabilkan layanan pembayaran. Sebelumnya saya memangkas respons API dari 800ms menjadi 180ms dengan Go dan Redis, dan senang bisa berdiskusi lebih lanjut.",
        annotations: [
          { phrase: "saya melihat kalian sedang fokus menstabilkan layanan pembayaran", category: "keyword", reason: "Membuka percakapan langsung dengan kebutuhan spesifik dari JD." },
          { phrase: "memangkas respons API dari 800ms menjadi 180ms", category: "fact", reason: "Membuktikan kemampuan dengan angka nyata alih-alih pujian diri." },
          { phrase: "senang bisa berdiskusi lebih lanjut", category: "tone", reason: "Penutup santai dan sopan khas komunikasi manusia." },
        ],
      },
    },
    {
      id: "executive-deep-context",
      name: "Executive & Senior Deep Context",
      description: "Membaca seluruh JD & CV tanpa pemangkasan H47 agar detail arsitektur, kepemimpinan tim, dan dampak bisnis level senior tetap utuh.",
      isDefault: false,
      isSystem: true,
      enableGuardrails: true,
      enableToon: true,
      enableH47: false,
      h47Level: "conservative",
      h47MaxTokens: 4000,
      enableZodRetry: true,
      maxRetries: 3,
      enableGroundingCheck: true,
      temperature: 0.25,
      humanizeMode: "auto_rewrite",
      slopThreshold: 20,
      sampleOutput: {
        summary: "Menangkap konteks kepemimpinan, skala arsitektur, dan koordinasi lintas divisi secara utuh.",
        excerpt: "Memimpin arsitektur layanan pembayaran berbasis Go dan Redis untuk 120rb transaksi harian, memangkas latensi 77% sekaligus menyelaraskan standar SLA bersama tim Produk dan QA.",
        annotations: [
          { phrase: "Memimpin arsitektur layanan pembayaran", category: "tone", reason: "Menonjolkan kepemimpinan teknis dan tanggung jawab strategis." },
          { phrase: "memangkas latensi 77%", category: "fact", reason: "Menghitung dampak nyata dari perbaikan 800ms ke 180ms." },
          { phrase: "menyelaraskan standar SLA bersama tim Produk dan QA", category: "keyword", reason: "Mempertahankan detail kolaborasi lintas tim dari JD senior." },
        ],
      },
    },
    {
      id: "fast-bulk-scanner",
      name: "Fast Bulk Discovery",
      description: "Mode cepat dan hemat kuota untuk memindai puluhan lowongan sekaligus di Explore atau Portal Scan.",
      isDefault: false,
      isSystem: true,
      enableGuardrails: true,
      enableToon: true,
      enableH47: true,
      h47Level: "aggressive",
      h47MaxTokens: 800,
      enableZodRetry: false,
      maxRetries: 0,
      enableGroundingCheck: false,
      temperature: 0.1,
      humanizeMode: "sanitize_only",
      slopThreshold: 35,
      sampleOutput: {
        summary: "Super cepat untuk menyaring banyak lowongan; fokus pada skor kecocokan dan syarat utama.",
        excerpt: "Skor kecocokan 88/100 (Grade A): cocok di Go, Redis, dan sistem transaksi tinggi; gap kecil di orkestrasi Kubernetes.",
        annotations: [
          { phrase: "Skor kecocokan 88/100 (Grade A)", category: "concise", reason: "Langsung menampilkan ringkasan skor untuk keputusan cepat." },
          { phrase: "Go, Redis, dan sistem transaksi tinggi", category: "keyword", reason: "Hanya mengekstrak kecocokan inti tanpa narasi panjang." },
        ],
      },
    },
    {
      id: "creative-outreach-story",
      name: "Storytelling & Cold Outreach",
      description: "Narasi persuasif dan bervariasi untuk cold email ke hiring manager, pesan referral LinkedIn, atau pitch startup.",
      isDefault: false,
      isSystem: true,
      enableGuardrails: true,
      enableToon: true,
      enableH47: true,
      h47Level: "balanced",
      h47MaxTokens: 2000,
      enableZodRetry: true,
      maxRetries: 2,
      enableGroundingCheck: true,
      temperature: 0.6,
      humanizeMode: "auto_rewrite",
      slopThreshold: 18,
      sampleOutput: {
        summary: "Gaya bercerita yang memikat untuk cold email dan pesan LinkedIn tanpa mengarang fakta.",
        excerpt: "Ketika trafik pembayaran melonjak 3x lipat di tempat saya sebelumnya, bottleneck terbesarnya ada di antrean transaksi. Setelah merombak caching Redis dan worker Go, latensi turun ke 180ms.",
        annotations: [
          { phrase: "bottleneck terbesarnya ada di antrean transaksi", category: "tone", reason: "Membuka dengan cerita masalah nyata agar menarik perhatian pembaca." },
          { phrase: "merombak caching Redis dan worker Go, latensi turun ke 180ms", category: "fact", reason: "Mengikat cerita dengan bukti solusi dan angka riil dari CV." },
        ],
      },
    },
  ];
}

export interface LibraryStatusItem {
  id: string;
  name: string;
  packageName: string;
  role: "anti-hallucination" | "token-saver" | "safety";
  description: string;
  installed: boolean;
}

export function getInstalledLibrariesStatus(): LibraryStatusItem[] {
  return [
    {
      id: "toon",
      name: "TOON Serializer",
      packageName: "@toon-format/toon",
      role: "token-saver",
      description: "Serialisasi JSON terstruktur ke Token-Oriented Object Notation (hemat 30-60% token pada array).",
      installed: typeof toonEncode === "function",
    },
    {
      id: "h47",
      name: "H47 Token Optimizer",
      packageName: "@wcalmels/h47-token-optimizer",
      role: "token-saver",
      description: "Kompresi ekstraktif deterministik di CPU untuk teks/JD panjang tanpa memanggil LLM tambahan.",
      installed: typeof H47TokenOptimizer === "function",
    },
    {
      id: "zod",
      name: "Zod Strict Schema & Auto-Retry",
      packageName: "zod",
      role: "anti-hallucination",
      description: "Validasi skema output JSON dengan feedback loop auto-retry agar struktur dan tipe data akurat.",
      installed: typeof z?.object === "function",
    },
    {
      id: "guardrails",
      name: "LLM Guardrails Engine",
      packageName: "@llm-guardrails/core",
      role: "safety",
      description: "Deteksi prompt injection dan kebocoran secret/PII pada input eksternal sebelum eksekusi AI.",
      installed: typeof GuardrailEngine === "function",
    },
    {
      id: "grounding",
      name: "Grounding Fact Verifier",
      packageName: "built-in",
      role: "anti-hallucination",
      description: "Pemeriksaan silang klaim teknologi, angka, dan entitas hasil AI terhadap CV master & profil.",
      installed: true,
    },
  ];
}

let guardrailSingleton: GuardrailEngine | null = null;
let h47Singleton: H47TokenOptimizer | null = null;

function getGuardrailEngine(): GuardrailEngine {
  if (!guardrailSingleton) {
    guardrailSingleton = new GuardrailEngine({ guards: [{ name: "injection", enabled: true }, { name: "secret", enabled: true }] });
  }
  return guardrailSingleton;
}

function getH47Optimizer(): H47TokenOptimizer {
  if (!h47Singleton) {
    h47Singleton = new H47TokenOptimizer();
  }
  return h47Singleton;
}

export function estimateTokenCount(text: string): number {
  if (!text) return 0;
  try {
    return h47EstimateTokens(text);
  } catch {
    return Math.ceil(text.length / 4);
  }
}

export function stripEmptyFields(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value
      .map(stripEmptyFields)
      .filter((item) => item !== undefined && item !== null && item !== "");
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === null || v === undefined || v === "") continue;
      if (Array.isArray(v) && v.length === 0) continue;
      const cleaned = stripEmptyFields(v);
      if (cleaned !== undefined) out[k] = cleaned;
    }
    return out;
  }
  return value;
}

export function encodeStructuredForPrompt(data: unknown, useToon: boolean): string {
  const cleaned = stripEmptyFields(data);
  if (!useToon) {
    return JSON.stringify(cleaned);
  }
  try {
    return toonEncode(cleaned);
  } catch {
    return JSON.stringify(cleaned);
  }
}

export interface OptimizerSimulationResult {
  optimizedText: string;
  toonPreview: string | null;
  guardrailBlocked: boolean;
  guardrailReason: string | null;
  rawTokens: number;
  optimizedTokens: number;
  savedTokens: number;
  savedPercent: number;
}

export async function runOptimizerDryRun(opts: {
  text: string;
  structuredJson?: string;
  preset: PipelinePreset;
}): Promise<OptimizerSimulationResult> {
  const rawInput = (opts.text || "").trim();
  let optimizedText = rawInput;
  let guardrailBlocked = false;
  let guardrailReason: string | null = null;

  if (opts.preset.enableGuardrails && rawInput) {
    try {
      const guardRes = await getGuardrailEngine().checkInput(rawInput);
      if (guardRes.blocked) {
        guardrailBlocked = true;
        guardrailReason = guardRes.reason || "Input terdeteksi melanggar kebijakan guardrails (injection/secret).";
      }
    } catch {
    }
  }

  let rawTokens = estimateTokenCount(rawInput);
  if (opts.preset.enableH47 && rawInput.length > 400) {
    try {
      const h47Res = await getH47Optimizer().optimize(rawInput, {
        compressionLevel: opts.preset.h47Level,
        maxTokens: opts.preset.h47MaxTokens,
        preserveStructure: true,
        targetAI: "generic",
      });
      if (h47Res?.optimized?.text) {
        optimizedText = h47Res.optimized.text;
      }
    } catch {
    }
  }

  let toonPreview: string | null = null;
  if (opts.structuredJson && opts.structuredJson.trim()) {
    try {
      const parsed = JSON.parse(opts.structuredJson);
      rawTokens += estimateTokenCount(opts.structuredJson);
      toonPreview = encodeStructuredForPrompt(parsed, opts.preset.enableToon);
    } catch {
      toonPreview = null;
    }
  }

  const optimizedTokens =
    estimateTokenCount(optimizedText) + (toonPreview ? estimateTokenCount(toonPreview) : 0);
  const savedTokens = Math.max(0, rawTokens - optimizedTokens);
  const savedPercent = rawTokens > 0 ? Math.round((savedTokens / rawTokens) * 100) : 0;

  return {
    optimizedText,
    toonPreview,
    guardrailBlocked,
    guardrailReason,
    rawTokens,
    optimizedTokens,
    savedTokens,
    savedPercent,
  };
}

export interface GroundingVerificationResult {
  groundedScore: number;
  checkedTerms: number;
  unverifiedTerms: string[];
}

export function verifyGroundingAgainstSource(
  outputText: string,
  sourceCvText: string,
  sourceProfileText = "",
): GroundingVerificationResult {
  const combinedSource = `${sourceCvText}\n${sourceProfileText}`.toLowerCase();
  const matches = outputText.match(/\b[A-Z][A-Za-z0-9.+#/-]{2,}\b/g) || [];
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
  return {
    groundedScore,
    checkedTerms: uniqueTerms.length,
    unverifiedTerms: unverifiedTerms.slice(0, 12),
  };
}

export async function validateWithZodAndRetry<T>(opts: {
  schema: ZodType<T>;
  initialRaw: string;
  retryFn?: (repairPrompt: string) => Promise<string>;
  maxRetries?: number;
}): Promise<{ ok: true; data: T; attempts: number } | { ok: false; error: string; attempts: number }> {
  const maxRetries = Math.max(0, Math.min(3, opts.maxRetries ?? 1));
  let currentRaw = opts.initialRaw;

  for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
    const cleaned = currentRaw.replace(/^```(?:json)?\s*/i, "").replace(/```$/i, "").trim();
    try {
      const parsed = JSON.parse(cleaned);
      const res = opts.schema.safeParse(parsed);
      if (res.success) {
        return { ok: true, data: res.data, attempts: attempt };
      }
      if (attempt > maxRetries || !opts.retryFn) {
        return { ok: false, error: res.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "), attempts: attempt };
      }
      const repairPrompt = `Output JSON sebelumnya belum sesuai skema.\nError validasi: ${res.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}\n\nPerbaiki dan kembalikan HANYA JSON valid tanpa markdown fence.\nOutput sebelumnya:\n${cleaned.slice(0, 4000)}`;
      currentRaw = await opts.retryFn(repairPrompt);
    } catch (err) {
      if (attempt > maxRetries || !opts.retryFn) {
        return { ok: false, error: err instanceof Error ? err.message : "JSON tidak valid", attempts: attempt };
      }
      const repairPrompt = `Output sebelumnya bukan JSON yang valid (${err instanceof Error ? err.message : "parse error"}).\nKembalikan HANYA JSON valid tanpa teks tambahan.\nOutput sebelumnya:\n${cleaned.slice(0, 4000)}`;
      currentRaw = await opts.retryFn(repairPrompt);
    }
  }
  return { ok: false, error: "Validasi gagal.", attempts: maxRetries + 1 };
}


export interface SanitizeResult {
  sanitized: string;
  changes: string[];
}

export interface AiSlopCheckResult {
  slopScore: number;
  status: "clean" | "warn" | "high_slop";
  matchedPhrases: string[];
  emDashCount: number;
  placeholderCount: number;
  sentenceUniformityWarning: boolean;
}

export interface HumanizeResult {
  text: string;
  rewritten: boolean;
  sanitizeChanges: string[];
  slopBefore: AiSlopCheckResult;
  slopAfter: AiSlopCheckResult;
  grounding?: GroundingVerificationResult;
}

const AI_SLOP_PHRASES: string[] = [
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

export function sanitizeAiOutputText(rawText: string): SanitizeResult {
  let text = String(rawText || "");
  const changes: string[] = [];

  if (/[\u200B-\u200D\uFEFF]/.test(text)) {
    text = text.replace(/[\u200B-\u200D\uFEFF]/g, "");
    changes.push("Hapus karakter tak terlihat");
  }

  const preambleRe = /^(?:certainly!|sure,? here(?:'s| is)[^:\n]*[:\n]|here is[^:\n]*[:\n]|tentu,? berikut[^:\n]*[:\n]|berikut adalah[^:\n]*[:\n])\s*/i;
  if (preambleRe.test(text.trimStart())) {
    text = text.trimStart().replace(preambleRe, "");
    changes.push("Hapus pembuka basa-basi AI");
  }

  if (/[\u201C\u201D\u2018\u2019]/.test(text)) {
    text = text.replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'");
    changes.push("Normalisasi tanda kutip AI");
  }

  if (/[\u2014\u2013]/.test(text)) {
    text = text
      .replace(/\s*[\u2014\u2013]\s*/g, ", ")
      .replace(/,(\s*,)+/g, ",");
    changes.push("Ganti em/en dash menjadi tanda baca natural");
  }

  if (/\n{3,}/.test(text)) {
    text = text.replace(/\n{3,}/g, "\n\n");
    changes.push("Rapikan baris kosong berlebih");
  }

  text = text
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .trim();

  return { sanitized: text, changes };
}

export function checkAiSlop(text: string): AiSlopCheckResult {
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
    const stdDev = Math.sqrt(variance);
    if (stdDev < 3.0) {
      sentenceUniformityWarning = true;
    }
  }

  const starterWords = input
    .split(/[.!?]+\s+/)
    .map((s) => s.trim().split(/\s+/)[0]?.toLowerCase().replace(/[^a-z0-9]/g, "") || "")
    .filter(Boolean);
  let repetitiveStarters = false;
  if (starterWords.length >= 3) {
    const counts = new Map<string, number>();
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

  const status: AiSlopCheckResult["status"] =
    slopScore >= 35 ? "high_slop" : slopScore >= 15 ? "warn" : "clean";

  return {
    slopScore,
    status,
    matchedPhrases,
    emDashCount,
    placeholderCount,
    sentenceUniformityWarning,
  };
}

export async function humanizeAiText(opts: {
  text: string;
  preset?: PipelinePreset;
  sourceCvText?: string;
  rewriteFn?: (prompt: string) => Promise<string>;
}): Promise<HumanizeResult> {
  const mode: HumanizeMode = opts.preset?.humanizeMode || "sanitize_only";
  const threshold = typeof opts.preset?.slopThreshold === "number" ? opts.preset.slopThreshold : 25;
  const slopBefore = checkAiSlop(opts.text);

  if (mode === "off") {
    return {
      text: opts.text,
      rewritten: false,
      sanitizeChanges: [],
      slopBefore,
      slopAfter: slopBefore,
    };
  }

  const { sanitized, changes } = sanitizeAiOutputText(opts.text);
  let currentText = sanitized;
  let slopAfter = checkAiSlop(currentText);
  let rewritten = false;

  if (mode === "auto_rewrite" && (slopAfter.slopScore >= threshold || slopAfter.sentenceUniformityWarning) && opts.rewriteFn) {
    const avoidList = slopAfter.matchedPhrases.length > 0
      ? `Hindari kata/frasa klise berikut: ${slopAfter.matchedPhrases.join(", ")}.`
      : "Hindari kata klise AI, kata sambung akademis ('Moreover', 'Furthermore', 'Selain itu'), dan ritme kalimat yang seragam.";
    const rewritePrompt = [
      "Tulis ulang teks berikut agar memiliki ritme alami manusia (high burstiness & low predictability).",
      "Aturan ketat:",
      "- Pertahankan 100% fakta, angka, nama perusahaan, dan pengalaman asli tanpa menambah klaim baru.",
      "- Campurkan panjang kalimat secara kontras: selipkan kalimat pendek tajam (4-8 kata) di antara kalimat penjelas yang lebih panjang (16-24 kata).",
      "- Variasikan pembuka kalimat: dilarang memulai dua kalimat berurutan dengan kata yang sama (misal 'Saya...' atau 'I...' berulang).",
      "- Gunakan nada percakapan profesional yang langsung (boleh memakai kontraksi alami seperti I've/it's untuk teks Inggris).",
      "- Dilarang memakai em dash (—), en dash (–), atau basa-basi pembuka/penutup.",
      `- ${avoidList}`,
      "- Kembalikan HANYA teks hasil penulisan ulang.",
      "",
      "Teks asli:",
      currentText,
    ].join("\n");

    const rewrittenRaw = await opts.rewriteFn(rewritePrompt);
    const secondPass = sanitizeAiOutputText(rewrittenRaw);
    if (secondPass.sanitized.trim()) {
      currentText = secondPass.sanitized;
      slopAfter = checkAiSlop(currentText);
      rewritten = true;
    }
  }

  const grounding = opts.sourceCvText
    ? verifyGroundingAgainstSource(currentText, opts.sourceCvText)
    : undefined;

  return {
    text: currentText,
    rewritten,
    sanitizeChanges: changes,
    slopBefore,
    slopAfter,
    grounding,
  };
}
