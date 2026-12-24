import { hasPermission, mapRouteToPermission, type AuthenticatedUser } from "@/lib/auth-rbac";
import { ENDPOINT_DOCS } from "@/lib/openapi-responses";
import webPkg from "../../package.json";

export type HttpMethod = "get" | "post" | "put" | "patch" | "delete";

export type OpenApiParam = {
  name: string;
  in: "query" | "path";
  required?: boolean;
  description: string;
  example?: string;
  schema: { type: string; default?: string | number | boolean };
};

export type OpenApiBodyField = {
  type: string;
  required?: boolean;
  description: string;
  example?: unknown;
};

export type OpenApiResponseSpec = {
  description: string;
  content?: Record<string, { example: unknown }>;
};

export type OpenApiOperation = {
  tags: string[];
  summary: string;
  description: string;
  operationId: string;
  parameters?: OpenApiParam[];
  requestBody?: {
    required?: boolean;
    content: {
      "application/json": {
        schema: {
          type: "object";
          required?: string[];
          properties: Record<string, OpenApiBodyField>;
        };
        example?: unknown;
      };
    };
  };
  responses: Record<string, OpenApiResponseSpec>;
  "x-permission"?: string | null;
  deprecated?: boolean;
  "x-original-tag"?: string;
  "x-deprecation-message"?: string;
  "x-sunset-at"?: string;
  "x-successor-path"?: string;
  "x-endpoint-enabled"?: boolean;
  "x-allow-token-access"?: boolean;
  "x-show-in-docs"?: boolean;
  "x-sunset-passed"?: boolean;
};

type EndpointSeed = {
  path: string;
  method: HttpMethod;
  tag: string;
  summary: string;
  description: string;
  parameters?: OpenApiParam[];
  exampleBody?: Record<string, unknown>;
  bodyFields?: Record<string, OpenApiBodyField>;
  responses?: Record<string, OpenApiResponseSpec>;
  publicEndpoint?: boolean;
  permission?: string | null;
  deprecated?: boolean;
};

const ENDPOINTS: EndpointSeed[] = [
  {
    path: "/api/v2/application-kit",
    method: "post",
    tag: "Public API",
    permission: "api.application_kit.execute",
    summary: "All-in stateless Application Kit v2 (per-module prompt, tone, and PDF base64)",
    description: "Versi terbaru Application Kit orchestrator. Mendukung override language eksplisit per modul pada cvIngest, tailoredCv, coverLetter, jobEvaluation, formAnswers, applyPrefill, dan cvStudioRewrite (semuanya fallback ke language global, lalu 'en'). Khusus tailoredCv dan coverLetter mendukung template (isi \"default\" atau kosongkan untuk otomatis memakai template aktif milik user pembuat token sesuai entitas masing-masing), format kertas (a4/letter), presetId, promptId, generatePdf, dan tone. Jika generatePdf=true, response/callback mengembalikan PDF base64 beserta templateUsed pada results.tailoredCv.pdf dan results.coverLetter.pdf. Jika mode sinkronus (async: false) tidak tersedia pada layanan ini, endpoint mengembalikan HTTP 422.",
    exampleBody: {
      token: "",
      referenceCv: "JVBERi0xLjQKJ...",
      jobDescription: "Senior Backend Engineer with Node.js, TypeScript, MySQL...",
      language: "en",
      tone: "formal professional",
      tailoredCv: {
        generatePdf: true,
        template: "default",
        format: "a4",
        presetId: "balanced-recommended",
        promptId: "",
        language: "en",
        tone: "technical direct",
      },
      coverLetter: {
        generatePdf: true,
        template: "default",
        format: "a4",
        presetId: "balanced-recommended",
        promptId: "",
        language: "id",
        tone: "warm and concise",
      },
      cvIngest: { language: "en" },
      jobEvaluation: { language: "id" },
      formAnswers: { language: "id" },
      applyPrefill: { language: "en" },
      cvStudioRewrite: { language: "en" },
      formQuestions: ["Years of Node.js experience?", "Expected monthly salary?"],
      company: "",
      role: "",
      include: {
        cvIngest: true,
        tailoredCv: true,
        coverLetter: true,
        jobEvaluation: true,
        formAnswers: true,
        applyPrefill: false,
        cvStudioRewrite: false,
      },
      async: true,
      callbackUrl: "https://example.com/webhook/application-kit",
      callbackToken: "optional-callback-secret",
      requestId: "req-kit-v2-001",
    },
    bodyFields: {
      referenceCv: { type: "string", required: true, description: "File CV asli dalam format base64 (PDF, DOCX, atau teks UTF-8/Markdown).", example: "JVBERi0xLjQKJ..." },
      jobDescription: { type: "string", required: true, description: "Teks lengkap deskripsi pekerjaan target.", example: "Senior Backend Engineer..." },
      language: { type: "string", required: false, description: "Bahasa output global (default/fallback: 'en').", example: "en" },
      tone: { type: "string", required: false, description: "Gaya bahasa global opsional. Contoh: 'formal professional', 'warm and concise', 'executive strategic', 'technical direct', 'enthusiastic startup-friendly'.", example: "formal professional" },
      tailoredCv: { type: "object", required: false, description: "Opsi opsional khusus Tailored CV: { generatePdf?, template?, format? ('a4'|'letter'), presetId?, promptId?, language?, tone? }. Isi template: 'default' (atau kosongkan) untuk otomatis memakai template CV aktif milik user pembuat token.", example: { generatePdf: true, template: "default", format: "a4", tone: "technical direct", language: "en" } },
      coverLetter: { type: "object", required: false, description: "Opsi opsional khusus Cover Letter: { generatePdf?, template?, format? ('a4'|'letter'), presetId?, promptId?, language?, tone? }. Isi template: 'default' (atau kosongkan) untuk otomatis memakai template Cover Letter aktif milik user pembuat token.", example: { generatePdf: true, template: "default", format: "a4", tone: "warm and concise", language: "id" } },
      cvIngest: { type: "object", required: false, description: "Opsi opsional khusus modul cvIngest: { language? }. Fallback ke language global lalu 'en'.", example: { language: "en" } },
      jobEvaluation: { type: "object", required: false, description: "Opsi opsional khusus modul jobEvaluation: { language? }. Fallback ke language global lalu 'en'.", example: { language: "id" } },
      formAnswers: { type: "object", required: false, description: "Opsi opsional khusus modul formAnswers: { language? }. Fallback ke language global lalu 'en'.", example: { language: "id" } },
      applyPrefill: { type: "object", required: false, description: "Opsi opsional khusus modul applyPrefill: { language? }. Fallback ke language global lalu 'en'.", example: { language: "en" } },
      cvStudioRewrite: { type: "object", required: false, description: "Opsi opsional khusus modul cvStudioRewrite: { language? }. Fallback ke language global lalu 'en'.", example: { language: "en" } },
      formQuestions: { type: "array", required: false, description: "Daftar pertanyaan form lamaran untuk modul formAnswers (array string atau teks dipisah baris baru).", example: ["Years of experience?"] },
      fields: { type: "array", required: false, description: "Daftar field formulir untuk modul applyPrefill (wajib jika include.applyPrefill=true).", example: [] },
      bullet: { type: "string", required: false, description: "Bullet CV asli untuk modul cvStudioRewrite (wajib jika include.cvStudioRewrite=true).", example: "" },
      instruction: { type: "string", required: false, description: "Instruksi penulisan ulang untuk modul cvStudioRewrite.", example: "" },
      company: { type: "string", required: false, description: "Nama perusahaan target opsional (override deteksi otomatis dari JD).", example: "" },
      role: { type: "string", required: false, description: "Nama posisi/role target opsional (override deteksi otomatis dari JD).", example: "" },
      aiProvider: { type: "string", required: false, description: "Override provider AI opsional.", example: "gemini" },
      model: { type: "string", required: false, description: "Override model AI publik aktif atau model pribadi user.", example: "gemini-2.5-flash" },
      presetId: { type: "string", required: false, description: "Override Pipeline Preset ID global opsional (fallback jika tailoredCv/coverLetter tidak mengisi presetId).", example: "balanced-recommended" },
      promptId: { type: "string", required: false, description: "Override Prompt Template ID global opsional (fallback jika tailoredCv/coverLetter tidak mengisi promptId).", example: "" },
      include: { type: "object", required: false, description: "Kontrol modul yang digenerate.", example: { cvIngest: true, tailoredCv: true, coverLetter: true, jobEvaluation: true, formAnswers: true, applyPrefill: false, cvStudioRewrite: false } },
      async: { type: "boolean", required: false, description: "Mode asinkron (202 queued). Jika mode sinkronus (async: false) tidak tersedia, pengiriman async: false akan ditolak dengan HTTP 422.", example: true },
      callbackUrl: { type: "string", required: false, description: "URL webhook POST untuk menerima hasil async (termasuk PDF base64).", example: "https://example.com/webhook/application-kit" },
      callbackToken: { type: "string", required: false, description: "Secret token opsional yang dikirim balik pada header/body callback.", example: "optional-callback-secret" },
      requestId: { type: "string", required: false, description: "ID korelasi request opsional.", example: "req-kit-v2-001" },
    },
  },
  {
    path: "/api/v1/application-kit",
    method: "post",
    tag: "Public API",
    deprecated: true,
    permission: "api.application_kit.execute",
    summary: "All-in stateless Application Kit orchestrator (results envelope)",
    description: "Endpoint orchestrator stateless Public API v1 yang menerima referenceCv (base64 PDF/.docx/teks UTF-8) dan jobDescription lalu menjalankan modul sesuai flag include (default: cvIngest, tailoredCv, coverLetter, jobEvaluation, formAnswers = true; applyPrefill, cvStudioRewrite = false). Tidak pernah membaca/menimpa cv.md akun. Mengembalikan envelope terkelompok results dengan partial-success warnings serta mendukung async + callbackUrl.",
    exampleBody: {
      token: "",
      referenceCv: "JVBERi0xLjQKJ...",
      jobDescription: "Senior Backend Engineer with Node.js, TypeScript, MySQL...",
      formQuestions: ["Years of Node.js experience?", "Expected salary?"],
      language: "id",
      aiProvider: "gemini",
      model: "gemini-2.5-flash",
      presetId: "balanced-recommended",
      promptId: "",
      include: {
        cvIngest: true,
        tailoredCv: true,
        coverLetter: true,
        jobEvaluation: true,
        formAnswers: true,
        applyPrefill: false,
        cvStudioRewrite: false,
      },
      async: false,
      callbackUrl: "https://example.com/webhook/application-kit",
      callbackToken: "optional-callback-secret",
      requestId: "req-kit-001",
    },
    bodyFields: {
      referenceCv: { type: "string", required: true, description: "File CV asli dalam format base64 (PDF, DOCX, atau teks UTF-8/Markdown).", example: "JVBERi0xLjQKJ..." },
      jobDescription: { type: "string", required: true, description: "Teks lengkap deskripsi pekerjaan target.", example: "Senior Backend Engineer..." },
      formQuestions: { type: "array", required: false, description: "Daftar pertanyaan form lamaran (array string atau teks baris baru).", example: ["Years of experience?"] },
      fields: { type: "array", required: false, description: "Daftar field formulir untuk applyPrefill (wajib jika include.applyPrefill=true).", example: [] },
      bullet: { type: "string", required: false, description: "Bullet CV asli untuk cvStudioRewrite (wajib jika include.cvStudioRewrite=true).", example: "" },
      instruction: { type: "string", required: false, description: "Instruksi rewrite untuk cvStudioRewrite.", example: "" },
      include: { type: "object", required: false, description: "Kontrol modul yang digenerate (default true: cvIngest, tailoredCv, coverLetter, jobEvaluation, formAnswers; default false: applyPrefill, cvStudioRewrite).", example: { cvIngest: true, tailoredCv: true, coverLetter: true, jobEvaluation: true, formAnswers: true, applyPrefill: false, cvStudioRewrite: false } },
      language: { type: "string", required: false, description: "Bahasa output (id / en).", example: "id" },
      aiProvider: { type: "string", required: false, description: "Override provider AI.", example: "gemini" },
      model: { type: "string", required: false, description: "Override model AI publik aktif atau model pribadi user.", example: "gemini-2.5-flash" },
      presetId: { type: "string", required: false, description: "Override Pipeline Preset ID.", example: "balanced-recommended" },
      promptId: { type: "string", required: false, description: "Override Prompt Template ID.", example: "" },
      async: { type: "boolean", required: false, description: "Mode asinkron (202 queued) via MySQL co_job_queue atau in-memory worker.", example: false },
      callbackUrl: { type: "string", required: false, description: "URL webhook POST http/https untuk menerima hasil selesai/gagal.", example: "https://example.com/webhook" },
      callbackToken: { type: "string", required: false, description: "Token rahasia callback opsional.", example: "optional-secret" },
      requestId: { type: "string", required: false, description: "ID pelacakan unik (default UUID).", example: "req-kit-001" },
    },
  },
  {
    path: "/api/v1/cv-ingest",
    method: "post",
    tag: "Public API",
    permission: "api.cv_ingest.execute",
    summary: "Stateless CV Ingest (normalize base64 CV to structured Markdown & seed)",
    description: "Mengonversi referenceCv (base64 PDF/.docx/teks UTF-8) menjadi Markdown terstruktur kanonik dan metadata seed secara stateless (tidak menulis cv.md akun). Mendukung async dan callbackUrl.",
    exampleBody: { token: "", referenceCv: "JVBERi0xLjQKJ...", language: "en", async: false, callbackUrl: "", presetId: "balanced-recommended", promptId: "" },
  },
  {
    path: "/api/v1/cover-letter",
    method: "post",
    tag: "Public API",
    permission: "api.cover_letter.execute",
    summary: "Generate tailored Cover Letter & Outreach (stateless)",
    description: "Menghasilkan cover letter dan paket pesan outreach (LinkedIn, referral, cold email, follow-up) dari referenceCv dan jobDescription secara stateless. Jika generatePdf=true, mengembalikan objek pdf base64 beserta templateUsed; isi template: \"default\" (atau kosongkan) untuk otomatis memakai template CV aktif milik user pembuat token. Mendukung async dan callbackUrl (usage & callbackToken dikirim saat webhook selesai).",
    exampleBody: { token: "", referenceCv: "JVBERi0xLjQKJ...", jobDescription: "Senior Backend Engineer...", company: "Acme", role: "Backend Engineer", language: "en", generatePdf: true, format: "a4", template: "default", async: false, callbackUrl: "", callbackToken: "optional-callback-secret" },
  },
  {
    path: "/api/v1/job-evaluation",
    method: "post",
    tag: "Public API",
    permission: "api.job_evaluation.execute",
    summary: "Evaluate CV fit score against Job Description (stateless)",
    description: "Mengevaluasi kecocokan referenceCv terhadap jobDescription (matchScore, fitSummary, strengths, gaps, recommendation) secara stateless. Mendukung async dan callbackUrl.",
    exampleBody: { token: "", referenceCv: "JVBERi0xLjQKJ...", jobDescription: "Senior Backend Engineer...", language: "en", async: false, callbackUrl: "" },
  },
  {
    path: "/api/v1/form-answers",
    method: "post",
    tag: "Public API",
    permission: "api.form_answers.execute",
    summary: "Generate grounded answers for application form questions (stateless)",
    description: "Menjawab daftar pertanyaan formulir lamaran berdasarkan fakta di referenceCv dan jobDescription secara stateless. Mendukung async dan callbackUrl.",
    exampleBody: { token: "", referenceCv: "JVBERi0xLjQKJ...", jobDescription: "Senior Backend Engineer...", formQuestions: ["Years of experience?"], language: "en", async: false, callbackUrl: "" },
  },
  {
    path: "/api/v1/cv-studio-rewrite",
    method: "post",
    tag: "Public API",
    permission: "api.cv_studio_rewrite.execute",
    summary: "Rewrite a CV bullet based on manual user instruction (stateless)",
    description: "Menulis ulang satu bullet CV berdasarkan instruksi manual user tanpa mengarang fakta atau metrik. referenceCv dan jobDescription bersifat opsional sebagai konteks tambahan.",
    exampleBody: { token: "", bullet: "Built backend APIs in Node.js", instruction: "Make it concise and ATS-friendly", language: "en", async: false, callbackUrl: "" },
  },
  {
    path: "/api/v1/apply-prefill",
    method: "post",
    tag: "Public API",
    permission: "api.apply_prefill.execute",
    summary: "Map CV facts to application form fields (stateless)",
    description: "Memetakan fakta dari referenceCv ke daftar field formulir lamaran yang dikirim pemanggil, serta melaporkan unmatchedFields yang tidak punya dukungan fakta di CV.",
    exampleBody: { token: "", referenceCv: "JVBERi0xLjQKJ...", fields: [{ name: "full_name", label: "Full Name" }, { name: "linkedin", label: "LinkedIn URL" }], async: false, callbackUrl: "" },
  },
  {
    path: "/api/v1/assistant",
    method: "post",
    tag: "Public API",
    permission: "api.assistant.execute",
    summary: "Stateless Career Assistant prompt endpoint",
    description: "Menjalankan percakapan singkat Assistant Console secara stateless dengan konteks opsional referenceCv dan history.",
    exampleBody: { token: "", message: "Review ringkas kekuatan CV ini untuk role Backend Lead.", history: [], language: "id", async: false, callbackUrl: "" },
  },
  {
    path: "/api/v1/explore",
    method: "post",
    tag: "Public API",
    permission: "api.explore.execute",
    summary: "Stateless AI Explore & Discover role recommendations",
    description: "Memberikan rekomendasi role target, kata kunci, dan search query pencarian kerja berdasarkan query dan opsional referenceCv.",
    exampleBody: { token: "", query: "Remote Senior Node.js / TypeScript Backend Engineer", location: "Remote", language: "en", async: false, callbackUrl: "" },
  },
  {
    path: "/api/v1/portal-scan",
    method: "post",
    tag: "Public API",
    permission: "api.portal_scan.execute",
    summary: "Stateless Portal Scan filtering & matching",
    description: "Menganalisis dan memfilter daftar portal/lowongan yang dikirim pemanggil terhadap target keywords dan lokasi secara stateless.",
    exampleBody: { token: "", keywords: ["Backend Engineer", "TypeScript"], location: "Remote", sources: [], async: false, callbackUrl: "" },
  },
  {
    path: "/api/v1/jobs/{id}",
    method: "get",
    tag: "Public API",
    permission: "api.jobs.read",
    summary: "Poll async Public API v1 job status",
    description: "Membaca status antrean/hasil job async Public API v1 berdasarkan requestId, jobId, atau queueId (terisolasi per akun pemilik token).",
    parameters: [
      { name: "id", in: "path", required: true, description: "requestId, jobId, atau queueId dari response 202 queued", example: "req-kit-001", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/providers/test-quota",
    method: "post",
    tag: "AI & Setup",
    permission: "setup.providers.test_quota",
    summary: "Test personal AI provider quota / rate-limit header",
    description: "Menguji koneksi dan konfigurasi endpoint kuota provider AI pribadi user.",
    exampleBody: { providerId: "custom-openai" },
  },
  {
    path: "/api/admin/providers/test-quota",
    method: "post",
    tag: "Administrator",
    permission: "admin.settings.test_quota",
    summary: "Test public AI provider quota / rate-limit header (Admin)",
    description: "Menguji koneksi dan konfigurasi endpoint kuota provider AI publik oleh administrator.",
    exampleBody: { providerId: "gemini" },
  },
  {
    path: "/api/v2/tailored-cv",
    method: "post",
    tag: "Public API",
    permission: "api.tailored_cv.execute",
    summary: "Generate Tailored CV only (v2, stateless, token-efficient)",
    description: "Pengganti resmi POST /api/v1/tailored-cv yang fokus khusus menghasilkan Tailored CV dari referenceCv (base64 PDF/.docx/teks UTF-8) dan jobDescription tanpa cover letter, outreach, evaluasi, atau jawaban form. Jika generatePdf=true, mengembalikan objek pdf base64 beserta templateUsed; isi template: \"default\" (atau kosongkan) untuk otomatis memakai template CV aktif milik user pembuat token. 100% stateless dan mendukung async + callbackUrl (usage & callbackToken dikirim saat webhook selesai).",
    exampleBody: {
      token: "",
      referenceCv: "JVBERi0xLjQKJ...",
      jobDescription: "Senior Backend Engineer with Node.js, TypeScript, MySQL...",
      language: "en",
      generatePdf: true,
      format: "a4",
      template: "default",
      maxPages: 2,
      aiProvider: "gemini",
      model: "gemini-2.5-flash",
      presetId: "balanced-recommended",
      promptId: "master-tailored-cv-ats",
      async: false,
      callbackUrl: "https://example.com/webhook/tailored-cv-v2",
      callbackToken: "optional-callback-secret",
      requestId: "req-cv-v2-001",
    },
  },
  {
    path: "/api/v1/tailored-cv",
    method: "post",
    tag: "Public API",
    deprecated: true,
    summary: "[DEPRECATED] Generate Tailored CV & legacy application kit bundle",
    description: "Menerima CV referensi dalam format base64 (PDF, .docx, atau teks UTF-8/Markdown) dan target job description, lalu menghasilkan application kit lengkap (CV PDF base64, cover letter PDF base64, outreach, jawaban form, matchScore, gaps, dan tailoredCvMarkdown). Mendukung mode sinkron (200) maupun asinkron via callbackUrl (202).",
    exampleBody: {
      token: "",
      referenceCv: "JVBERi0xLjQKJ...",
      jobDescription: "Senior Backend Engineer with Node.js, TypeScript, MySQL...",
      formQuestions: "1. Years of Node.js experience?\n2. Expected salary?",
      language: "en",
      template: "standard",
      maxPages: 2,
      aiProvider: "gemini",
      model: "gemini-2.5-flash",
      callbackUrl: "https://example.com/webhook/tailored-cv",
      callbackToken: "optional-callback-secret",
      requestId: "req-001",
      presetId: "balanced-recommended",
      promptId: "master-tailored-cv-ats",
      async: false,
    },
    bodyFields: {
      token: { type: "string", required: false, description: "API token (cops_tok_...) dari menu API & Token dengan izin api.tailored_cv.execute. Wajib jika tidak mengirim ?token= di query atau Header Authorization: Bearer.", example: "" },
      referenceCv: { type: "string", required: true, description: "File CV asli dalam format base64 (PDF, DOCX, atau teks/Markdown UTF-8; file executable ditolak).", example: "JVBERi0xLjQKJ..." },
      jobDescription: { type: "string", required: true, description: "Teks lengkap deskripsi pekerjaan target yang akan dijadikan acuan tailoring CV.", example: "Senior Backend Engineer..." },
      formQuestions: { type: "string", required: false, description: "Daftar pertanyaan formulir lamaran (opsional) untuk dijawab otomatis berdasarkan CV referensi.", example: "1. Years of experience?" },
      language: { type: "string", required: false, description: "Bahasa output CV dan cover letter (misalnya en atau id). Default mengikuti bahasa jobDescription.", example: "en" },
      template: { type: "string", required: false, description: "Nama template CV opsional untuk override settingan default di /templates (mendukung template bawaan maupun custom dari U3).", example: "standard" },
      maxPages: { type: "integer", required: false, description: "Batas maksimal halaman PDF CV (1-20). Jika dikosongkan, mengikuti cv.max_pages di config/profile.yml (default 2).", example: 2 },
      aiProvider: { type: "string", required: false, description: "Override provider AI (misalnya gemini, openai, anthropic) yang aktif untuk akun/model.", example: "gemini" },
      model: { type: "string", required: false, description: "Nama model AI yang harus berupa model publik aktif atau custom model milik user pemilik token.", example: "gemini-2.5-flash" },
      callbackUrl: { type: "string", required: false, description: "URL webhook http:// atau https:// untuk menerima hasil JSON secara POST.", example: "https://example.com/webhook/tailored-cv" },
      callbackToken: { type: "string", required: false, description: "Token rahasia opsional yang dikirim ulang di payload dan query ?callbackToken= saat memanggil callbackUrl.", example: "optional-callback-secret" },
      requestId: { type: "string", required: false, description: "ID pelacakan unik dari pemanggil (otomatis dibuat UUID jika dikosongkan).", example: "req-001" },
      presetId: { type: "string", required: false, description: "ID Pipeline Preset opsional (balanced-recommended, max-token-saver, strict-anti-halu, raw-passthrough, human-natural-writer, executive-deep-context, fast-bulk-scanner, creative-outreach-story).", example: "balanced-recommended" },
      promptId: { type: "string", required: false, description: "ID Prompt Template opsional (dari /prompts atau /admin/prompts) untuk slot tailored_cv.", example: "master-tailored-cv-ats" },
      async: { type: "boolean", required: false, description: "Jika true dan callbackUrl diisi, request langsung mengembalikan 202 queued dan hasil dikirim ke webhook.", example: false },
    },
    responses: {
      "200": {
        description: "Tailored CV & application kit berhasil dibuat (mode sinkron)",
        content: {
          "application/json": {
            example: {
              ok: true,
              status: "completed",
              requestId: "req-001",
              referenceFormat: "pdf",
              model: "gemini-2.5-flash",
              modelScope: "public",
              company: "Acme Corp",
              role: "Senior Backend Engineer",
              fitSummary: "Strong alignment on distributed Node.js services and MySQL optimization.",
              matchScore: 4.5,
              gaps: ["Kubernetes production operator experience"],
              answers: [{ question: "Years of Node.js experience?", answer: "5 years", needsConfirmation: false }],
              coverLetter: "Dear Hiring Team...",
              outreach: {
                linkedinRecruiterNote: "Hi! I applied for Senior Backend Engineer at Acme Corp...",
                hiringManagerColdEmailSubject: "Application: Senior Backend Engineer at Acme Corp",
              },
              tailoredCvMarkdown: "# Candidate Name\n...",
              cvPdfBase64: "JVBERi0xLjQK...",
              cvPdfFileName: "cv-acme-corp-senior-backend-engineer.pdf",
              coverLetterPdfBase64: "JVBERi0xLjQK...",
              coverLetterPdfFileName: "cover-acme-corp-senior-backend-engineer.pdf",
              pipelineMeta: {
                presetId: "balanced-recommended",
                templateId: "master-tailored-cv-ats",
                savedTokens: 420,
                savedPercent: 28,
                groundingScore: 95,
                slopScore: 8,
              },
              generatedAt: "2026-12-15T01:00:00.000Z",
            },
          },
        },
      },
      "202": {
        description: "Job diterima ke antrean asinkron (async: true dengan callbackUrl)",
        content: {
          "application/json": {
            example: {
              ok: true,
              status: "queued",
              queue: "mysql",
              queueId: "tailored-cv:req-001",
              requestId: "req-001",
              referenceFormat: "pdf",
              model: "gemini-2.5-flash",
              modelScope: "public",
              callbackUrl: "https://example.com/webhook/tailored-cv",
            },
          },
        },
      },
      "400": {
        description: "Input tidak valid (base64 rusak, jobDescription kosong, atau API key AI belum diset)",
        content: { "application/json": { example: { error: "Field jobDescription wajib diisi." } } },
      },
      "401": {
        description: "Token API atau sesi tidak valid / kedaluwarsa",
        content: { "application/json": { example: { error: "Sesi atau token API tidak valid." } } },
      },
      "403": {
        description: "Token tidak memiliki izin api.tailored_cv.execute atau model AI bukan milik publik/akun",
        content: { "application/json": { example: { error: "Akses ditolak (butuh izin: api.tailored_cv.execute)." } } },
      },
      "413": {
        description: "Gabungan ukuran referenceCv + jobDescription melebihi batas 120.000 karakter",
        content: { "application/json": { example: { error: "Ukuran referenceCv + jobDescription terlalu besar." } } },
      },
      "500": {
        description: "Gagal memanggil model AI atau merender PDF",
        content: { "application/json": { example: { error: "AI tidak mengembalikan JSON Tailored CV yang valid." } } },
      },
    },
  },
  {
    path: "/api/tokens",
    method: "get",
    tag: "API Tokens",
    summary: "List user API tokens and available ACLs",
    description: "Returns all API tokens created by the current user along with assignable ACL permissions.",
  },
  {
    path: "/api/tokens",
    method: "post",
    tag: "API Tokens",
    permission: "api.tokens.create",
    summary: "Create a new API token",
    description: "Creates an API token with custom expiration (null for forever or ISO timestamp) and granular ACL list.",
    exampleBody: { name: "Webhook Bot", acls: ["api.tailored_cv.execute"], expiresAt: null },
  },
  {
    path: "/api/tokens",
    method: "patch",
    tag: "API Tokens",
    permission: "api.tokens.update",
    summary: "Update API token ACLs, expiration, or status",
    description: "Updates an existing API token owned by the authenticated user.",
    exampleBody: { id: "token-uuid", name: "Webhook Bot", acls: ["api.tailored_cv.execute"], active: true },
  },
  {
    path: "/api/tokens",
    method: "delete",
    tag: "API Tokens",
    permission: "api.tokens.delete",
    summary: "Delete an API token",
    description: "Permanently revokes and removes an API token owned by the authenticated user.",
    parameters: [
      { name: "id", in: "query", required: true, description: "Token UUID", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/my-logs",
    method: "get",
    tag: "API Tokens",
    summary: "Read personalized user traffic logs",
    description: "Returns combined session access logs, API token usage logs, and callback delivery logs for the current user.",
    parameters: [
      { name: "limit", in: "query", required: false, description: "Max log rows", schema: { type: "number", default: 500 } },
    ],
  },
  {
    path: "/api/auth/login",
    method: "post",
    tag: "Auth",
    summary: "Sign in with username and password",
    description: "Authenticates a user and sets the cops_sid HTTP-only session cookie.",
    exampleBody: { username: "admin", password: "your-password" },
  },
  {
    path: "/api/auth/logout",
    method: "post",
    tag: "Auth",
    summary: "Sign out current session",
    description: "Invalidates the active cops_sid session and records a logout activity log entry.",
  },
  {
    path: "/api/auth/me",
    method: "get",
    tag: "Auth",
    summary: "Get current authenticated user",
    description: "Returns the authenticated user profile, role, and resolved RBAC permissions.",
  },
  {
    path: "/api/auth/password",
    method: "post",
    tag: "Auth",
    summary: "Change current user password",
    description: "Updates the authenticated user password after verifying the current password.",
    exampleBody: { currentPassword: "old-password", newPassword: "new-password" },
  },
  {
    path: "/api/auth/register",
    method: "post",
    tag: "Auth",
    summary: "Register a new account",
    description: "Creates a new user account when self-registration is enabled in Master Settings.",
    exampleBody: { username: "newuser", displayName: "New User", password: "password123" },
  },
  {
    path: "/api/admin/users",
    method: "get",
    tag: "Admin",
    summary: "List all users and capabilities",
    description: "Returns user accounts, role options, workspace stats, and caller user-management capabilities.",
  },
  {
    path: "/api/admin/users",
    method: "post",
    tag: "Admin",
    summary: "Create, update, toggle, or delete a user",
    description: "Performs administrative user actions: create, edit, setRole, setActive, or delete.",
    exampleBody: { action: "create", username: "operator1", displayName: "Operator One", password: "password123", role: "operator" },
  },
  {
    path: "/api/admin/roles",
    method: "get",
    tag: "Admin",
    summary: "List RBAC roles and permissions",
    description: "Returns system and custom roles, built-in permissions, custom ACL permissions, and role capabilities.",
  },
  {
    path: "/api/admin/roles",
    method: "post",
    tag: "Admin",
    summary: "Manage roles and custom permissions",
    description: "Creates, updates, or deletes RBAC roles and custom ACL permission keys.",
    exampleBody: { action: "create", id: "reviewer", name: "Reviewer", description: "Read-only pipeline reviewer", permissions: ["dashboard.today.read", "pipeline.tracker.read"] },
  },
  {
    path: "/api/admin/settings",
    method: "get",
    tag: "Admin",
    summary: "Read master AI and system settings",
    description: "Returns global AI providers, model catalog, default provider/model, registration flag, and agent limits.",
  },
  {
    path: "/api/admin/settings",
    method: "post",
    tag: "Admin",
    summary: "Update master AI and system settings",
    description: "Updates global settings, AI providers, or AI model entries in .ui-master-config.json.",
    exampleBody: { defaultProvider: "gemini", defaultModel: "gemini-2.5-flash", allowRegistration: false, maxAgentSteps: 16 },
  },
  {
    path: "/api/admin/logs",
    method: "get",
    tag: "Admin",
    summary: "Read traffic and activity logs",
    description: "Returns recent authentication, RBAC, and API activity log entries in reverse chronological order.",
    parameters: [
      { name: "limit", in: "query", required: false, description: "Max entries to return (1-1000)", example: "150", schema: { type: "integer", default: 200 } },
    ],
  },
  {
    path: "/api/admin/logs",
    method: "delete",
    tag: "Admin",
    summary: "Clear traffic and activity logs",
    description: "Truncates .ui-traffic.log and writes an audit entry for the clear operation.",
  },
  {
    path: "/api/admin/errors",
    method: "get",
    tag: "Admin",
    permission: "admin.errors.read",
    summary: "Read error trace logs",
    description: "Returns paginated error trace logs with file location, line number, stack trace, and MySQL spool status.",
  },
  {
    path: "/api/admin/errors",
    method: "post",
    tag: "Admin",
    permission: "admin.errors.spool",
    summary: "Flush local MySQL spool queue",
    description: "Retries queued local spool records into MySQL immediately.",
    exampleBody: { action: "flush_spool" },
  },
  {
    path: "/api/admin/errors",
    method: "delete",
    tag: "Admin",
    permission: "admin.errors.delete",
    summary: "Clear error trace logs",
    description: "Clears all error trace logs and records an audit entry.",
  },
  {
    path: "/api/docs/openapi.json",
    method: "get",
    tag: "Admin",
    permission: "admin.api_docs.read",
    summary: "Get OpenAPI 3.1.0 specification",
    description: "Returns the live OpenAPI 3.1.0 JSON document for all career-ops API endpoints.",
  },
  {
    path: "/api/application-kit",
    method: "get",
    tag: "Workspace",
    summary: "List saved application kits",
    description: "Returns all saved application kits from data/application-kits sorted newest-first.",
  },
  {
    path: "/api/application-kit",
    method: "post",
    tag: "Workspace",
    summary: "Generate a tailored application kit",
    description: "Generates tailored CV, cover letter, outreach messages, answers, match score, and PDFs from a job description.",
    exampleBody: { jobDescription: "Senior Backend Engineer...", formQuestions: "", cliId: "direct-api" },
  },
  {
    path: "/api/application-kit",
    method: "patch",
    tag: "Workspace",
    summary: "Sync application kit to pipeline or mark applied",
    description: "Updates a saved kit and syncs report, job description archive, and tracker row (action: pipeline or apply).",
    exampleBody: { id: "2026-12-14t00-00-00-000z-company", action: "pipeline" },
  },
  {
    path: "/api/workspace/reset",
    method: "post",
    tag: "Setup & System",
    summary: "Reset workspace state",
    description: "Resets temporary workspace data for the active user.",
  },
  {
    path: "/api/jd/extract",
    method: "post",
    tag: "Workspace",
    summary: "Extract job description from URL",
    description: "Fetches and extracts structured job posting text from a target URL.",
    exampleBody: { url: "https://example.com/jobs/123" },
  },
  {
    path: "/api/pipeline",
    method: "get",
    tag: "Pipeline",
    summary: "List pipeline applications",
    description: "Returns parsed applications from the user's pipeline tracker.",
  },
  {
    path: "/api/pipeline/capture",
    method: "post",
    tag: "Pipeline",
    summary: "Capture job posting into pipeline",
    description: "Saves a job posting capture directly into the user's pipeline.",
    exampleBody: { company: "Acme Corp", role: "Backend Engineer", url: "https://example.com/job" },
  },
  {
    path: "/api/status",
    method: "post",
    tag: "Pipeline",
    summary: "Update application tracker status",
    description: "Runs set-status to transition an application row to a new status.",
    exampleBody: { row: 1, status: "Applied", date: "2026-12-14" },
  },
  {
    path: "/api/tracker/delete",
    method: "post",
    tag: "Pipeline",
    summary: "Delete a tracker row",
    description: "Removes an application row and associated records from the tracker.",
    exampleBody: { row: 1 },
  },
  {
    path: "/api/followups",
    method: "get",
    tag: "Pipeline",
    summary: "List follow-up reminders",
    description: "Returns scheduled and overdue follow-up items for active applications.",
  },
  {
    path: "/api/followups/cadence",
    method: "get",
    tag: "Pipeline",
    summary: "Get follow-up cadence settings",
    description: "Returns configured follow-up cadence intervals.",
  },
  {
    path: "/api/followups/cadence",
    method: "post",
    tag: "Pipeline",
    summary: "Update follow-up cadence settings",
    description: "Saves custom follow-up cadence intervals.",
    exampleBody: { days: [3, 7, 14] },
  },
  {
    path: "/api/followups/log",
    method: "post",
    tag: "Pipeline",
    summary: "Log a sent follow-up",
    description: "Records a completed follow-up action for an application.",
    exampleBody: { id: "1", note: "Sent email follow-up" },
  },
  {
    path: "/api/followups/log",
    method: "delete",
    tag: "Pipeline",
    summary: "Delete a follow-up log entry",
    description: "Removes a logged follow-up entry.",
    exampleBody: { id: "1" },
  },
  {
    path: "/api/followups/override",
    method: "post",
    tag: "Pipeline",
    summary: "Override next follow-up date",
    description: "Sets a custom follow-up date override for an application.",
    exampleBody: { id: "1", date: "2026-12-20" },
  },
  {
    path: "/api/followups/override",
    method: "delete",
    tag: "Pipeline",
    summary: "Clear follow-up date override",
    description: "Clears a custom follow-up date override.",
    exampleBody: { id: "1" },
  },
  {
    path: "/api/followups/seed",
    method: "post",
    tag: "Pipeline",
    summary: "Seed follow-up schedule",
    description: "Initializes follow-up schedules for tracked applications.",
  },
  {
    path: "/api/answers",
    method: "get",
    tag: "Pipeline",
    summary: "Get application Q&A answers",
    description: "Returns saved application question answers.",
    parameters: [
      { name: "n", in: "query", required: false, description: "Application row number", example: "1", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/answers",
    method: "post",
    tag: "Pipeline",
    summary: "Save application Q&A answers",
    description: "Persists edited application question answers.",
    exampleBody: { n: "1", answers: [] },
  },
  {
    path: "/api/apply/session",
    method: "post",
    tag: "Pipeline",
    summary: "Start browser apply session",
    description: "Opens an interactive browser session for filling an application form.",
    exampleBody: { n: "1" },
  },
  {
    path: "/api/apply/prefill",
    method: "post",
    tag: "Pipeline",
    summary: "Prefill application form fields",
    description: "Extracts form fields and suggests values from candidate profile and CV.",
    exampleBody: { n: "1" },
  },
  {
    path: "/api/apply/fill",
    method: "post",
    tag: "Pipeline",
    summary: "Fill form fields in browser",
    description: "Fills matched form fields in the active browser apply session.",
    exampleBody: { n: "1", fields: {} },
  },
  {
    path: "/api/apply/drive",
    method: "post",
    tag: "Pipeline",
    summary: "Control active apply browser step",
    description: "Executes navigation or form steps in the browser apply session.",
  },
  {
    path: "/api/apply/close",
    method: "post",
    tag: "Pipeline",
    summary: "Close browser apply session",
    description: "Closes the active browser apply session cleanly.",
  },
  {
    path: "/api/company-history",
    method: "get",
    tag: "Pipeline",
    summary: "Get company application history",
    description: "Returns prior applications and notes for a company.",
    parameters: [
      { name: "company", in: "query", required: true, description: "Company name", example: "Acme", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/patterns",
    method: "get",
    tag: "Pipeline",
    summary: "Get pipeline outcome patterns",
    description: "Analyzes application outcomes across scores, archetypes, and statuses.",
  },
  {
    path: "/api/quiet-companies",
    method: "get",
    tag: "Pipeline",
    summary: "List quiet companies",
    description: "Returns companies with no response after extended time.",
  },
  {
    path: "/api/report/shape",
    method: "get",
    tag: "Pipeline",
    summary: "Inspect report structure",
    description: "Validates report sections and Machine Summary structure.",
    parameters: [
      { name: "n", in: "query", required: true, description: "Report number", example: "1", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/role-change-radar",
    method: "post",
    tag: "Pipeline",
    summary: "Check role change radar",
    description: "Detects changes in role requirements or posting details.",
    exampleBody: { id: "1", company: "Acme", title: "Engineer" },
  },
  {
    path: "/api/prep-progress",
    method: "get",
    tag: "Pipeline",
    summary: "Get interview prep checklist progress",
    description: "Returns completion state for interview preparation tasks.",
  },
  {
    path: "/api/prep-progress",
    method: "put",
    tag: "Pipeline",
    summary: "Update interview prep checklist progress",
    description: "Saves completion state for interview preparation tasks.",
    exampleBody: { id: "1", completed: [] },
  },
  {
    path: "/api/inbox/skip",
    method: "post",
    tag: "Workspace",
    summary: "Skip an inbox job item",
    description: "Marks a discovered job posting as skipped.",
    exampleBody: { url: "https://example.com/job" },
  },
  {
    path: "/api/cv",
    method: "get",
    tag: "CV & PDF",
    summary: "Read master cv.md",
    description: "Returns the raw Markdown content of the user's cv.md.",
  },
  {
    path: "/api/cv",
    method: "post",
    tag: "CV & PDF",
    summary: "Save master cv.md",
    description: "Writes updated Markdown content to the user's cv.md.",
    exampleBody: { content: "# Candidate Name\n..." },
  },
  {
    path: "/api/cv/ingest",
    method: "post",
    tag: "CV & PDF",
    summary: "Ingest uploaded CV file",
    description: "Parses an uploaded PDF or DOCX resume into structured cv.md.",
  },
  {
    path: "/api/cv-pdf",
    method: "get",
    tag: "CV & PDF",
    summary: "Download or view tailored CV PDF",
    description: "Streams the generated tailored CV PDF for an application or file path.",
    parameters: [
      { name: "application", in: "query", required: false, description: "Application number", example: "1", schema: { type: "string" } },
      { name: "company", in: "query", required: false, description: "Company name fallback", example: "Acme", schema: { type: "string" } },
      { name: "file", in: "query", required: false, description: "Relative output PDF path", example: "", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/cover-pdf",
    method: "get",
    tag: "CV & PDF",
    summary: "Download or view cover letter PDF",
    description: "Streams the generated cover letter PDF for an application or file path.",
    parameters: [
      { name: "application", in: "query", required: false, description: "Application number", example: "1", schema: { type: "string" } },
      { name: "file", in: "query", required: false, description: "Relative output PDF path", example: "", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/cv-reveal",
    method: "post",
    tag: "CV & PDF",
    summary: "Locate CV file path",
    description: "Resolves the disk path of a generated CV artifact.",
    exampleBody: { application: "1" },
  },
  {
    path: "/api/cv-page-budget",
    method: "get",
    tag: "CV & PDF",
    summary: "Get CV max pages budget",
    description: "Mengambil batas halaman maksimal PDF CV (default global, min/max, dan override config/profile.yml).",
  },
  {
    path: "/api/cv-page-budget",
    method: "post",
    tag: "CV & PDF",
    summary: "Update CV max pages budget",
    description: "Menyimpan atau menghapus override cv.max_pages (1-20 atau null) pada config/profile.yml.",
  },
  {
    path: "/api/cv-studio/{n}",
    method: "get",
    tag: "CV & PDF",
    summary: "Load CV Studio state for application",
    description: "Returns tailored CV HTML/JSON payload and reference JD/report for row n.",
    parameters: [
      { name: "n", in: "path", required: true, description: "Application number", example: "1", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/cv-studio/{n}",
    method: "put",
    tag: "CV & PDF",
    summary: "Save CV Studio edits",
    description: "Saves edited tailored CV content without re-rendering PDF.",
    parameters: [
      { name: "n", in: "path", required: true, description: "Application number", example: "1", schema: { type: "string" } },
    ],
    exampleBody: { payload: {} },
  },
  {
    path: "/api/cv-studio/{n}",
    method: "post",
    tag: "CV & PDF",
    summary: "Render CV Studio PDF",
    description: "Re-renders the tailored CV PDF from the current CV Studio payload.",
    parameters: [
      { name: "n", in: "path", required: true, description: "Application number", example: "1", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/cv-studio/{n}/rewrite",
    method: "post",
    tag: "CV & PDF",
    summary: "AI rewrite a CV Studio section",
    description: "Uses AI to rewrite a targeted CV section grounded in cv.md and the job description.",
    parameters: [
      { name: "n", in: "path", required: true, description: "Application number", example: "1", schema: { type: "string" } },
    ],
    exampleBody: { section: "summary", instruction: "Emphasize distributed systems" },
  },
  {
    path: "/api/pdf-ready",
    method: "post",
    tag: "CV & PDF",
    summary: "Mark PDF ready in tracker",
    description: "Updates the tracker PDF readiness indicator for a report number.",
    exampleBody: { reportNum: 1 },
  },
  {
    path: "/api/keyword-match",
    method: "get",
    tag: "CV & PDF",
    summary: "Compute CV to JD keyword coverage",
    description: "Compares keywords between the archived JD and candidate CV.",
    parameters: [
      { name: "reportId", in: "query", required: true, description: "Report ID", example: "1", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/documents",
    method: "get",
    tag: "CV & PDF",
    summary: "List user documents",
    description: "Lists Markdown and PDF documents in the user's workspace.",
  },
  {
    path: "/api/output",
    method: "get",
    tag: "CV & PDF",
    summary: "List generated output files",
    description: "Lists generated CV and cover letter PDFs in output/.",
  },
  {
    path: "/api/page-format",
    method: "get",
    tag: "CV & PDF",
    summary: "Get PDF page format setting",
    description: "Returns the configured page format (A4 or Letter).",
  },
  {
    path: "/api/page-format",
    method: "post",
    tag: "CV & PDF",
    summary: "Set PDF page format setting",
    description: "Updates the user's preferred PDF page format.",
    exampleBody: { format: "A4" },
  },
  {
    path: "/api/linkedin-import",
    method: "post",
    tag: "CV & PDF",
    summary: "Import LinkedIn profile export",
    description: "Parses LinkedIn export data into cv.md and profile fields.",
  },
  {
    path: "/api/explore",
    method: "post",
    tag: "Explore & AI",
    summary: "Run job exploration search",
    description: "Fetches or parses job listings from configured sources.",
    exampleBody: { query: "Backend Engineer" },
  },
  {
    path: "/api/explore/add",
    method: "post",
    tag: "Explore & AI",
    summary: "Add explored job to queue",
    description: "Adds a selected job posting to the evaluation queue.",
    exampleBody: { url: "https://example.com/job", company: "Acme", role: "Engineer" },
  },
  {
    path: "/api/explore/ai",
    method: "post",
    tag: "Explore & AI",
    summary: "AI-curated job discovery",
    description: "Uses AI and user personalization profile to recommend relevant roles and portals.",
  },
  {
    path: "/api/run",
    method: "post",
    tag: "Explore & AI",
    summary: "Run evaluation, tailored CV, or cover letter",
    description: "Starts a background worker job for evaluating a posting or generating tailored CV/cover artifacts.",
    exampleBody: { mode: "evaluate", url: "https://example.com/job" },
  },
  {
    path: "/api/runs/save",
    method: "post",
    tag: "Explore & AI",
    summary: "Persist worker run output",
    description: "Saves a completed evaluation report or CV artifact to disk.",
  },
  {
    path: "/api/assistant",
    method: "get",
    tag: "Explore & AI",
    summary: "Get assistant configuration and state",
    description: "Returns assistant availability and active context.",
  },
  {
    path: "/api/assistant",
    method: "post",
    tag: "Explore & AI",
    summary: "Send message to AI assistant",
    description: "Streams or returns an AI assistant response with optional tool calls.",
    exampleBody: { message: "Summarize my active pipeline" },
  },
  {
    path: "/api/assistant/chats",
    method: "get",
    tag: "Explore & AI",
    summary: "List saved assistant chats",
    description: "Returns saved assistant conversation threads.",
  },
  {
    path: "/api/assistant/chats",
    method: "put",
    tag: "Explore & AI",
    summary: "Save assistant chat thread",
    description: "Persists an assistant conversation thread.",
  },
  {
    path: "/api/assistant/chats",
    method: "delete",
    tag: "Explore & AI",
    summary: "Delete assistant chat thread",
    description: "Deletes a saved assistant conversation thread.",
  },
  {
    path: "/api/memory",
    method: "get",
    tag: "Explore & AI",
    summary: "Read profile memory notes",
    description: "Reads assistant-remembered facts from modes/_profile.md.",
  },
  {
    path: "/api/memory",
    method: "post",
    tag: "Explore & AI",
    summary: "Append a profile memory note",
    description: "Saves a durable preference or fact into modes/_profile.md.",
    exampleBody: { fact: "Prefer remote backend roles in APAC" },
  },
  {
    path: "/api/ai-usage",
    method: "get",
    tag: "Explore & AI",
    summary: "Get AI token usage ledger",
    description: "Returns recorded AI token and request usage statistics for the active user.",
  },
  {
    path: "/api/usage",
    method: "get",
    tag: "Explore & AI",
    summary: "Get usage meter summary",
    description: "Returns current usage summary for the sidebar meter.",
  },
  {
    path: "/api/upskill",
    method: "get",
    tag: "Explore & AI",
    summary: "Get skill gap recommendations",
    description: "Aggregates recurring skill gaps across evaluated pipeline reports.",
  },
  {
    path: "/api/portals",
    method: "get",
    tag: "Portals & Scans",
    summary: "List configured job portals",
    description: "Returns tracked career portals and scan metadata from portals.yml.",
  },
  {
    path: "/api/portals",
    method: "post",
    tag: "Portals & Scans",
    summary: "Add or update job portals",
    description: "Updates portals.yml entries for automated scanning.",
    exampleBody: { portals: [] },
  },
  {
    path: "/api/portals/scan",
    method: "post",
    tag: "Portals & Scans",
    summary: "Trigger portal scan",
    description: "Scans configured portals for new job postings.",
  },
  {
    path: "/api/portals/verify",
    method: "get",
    tag: "Portals & Scans",
    summary: "Verify portal connectivity",
    description: "Checks reachability and adapter compatibility for a portal URL.",
    parameters: [
      { name: "url", in: "query", required: true, description: "Portal URL", example: "https://boards.greenhouse.io/acme", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/scheduled-jobs",
    method: "get",
    tag: "Portals & Scans",
    summary: "List scheduled scan jobs",
    description: "Returns configured recurring scan schedules.",
  },
  {
    path: "/api/scheduled-jobs",
    method: "post",
    tag: "Portals & Scans",
    summary: "Create scheduled scan job",
    description: "Creates a new recurring portal scan job.",
    exampleBody: { name: "Daily Scan", cron: "0 9 * * *", enabled: true },
  },
  {
    path: "/api/scheduled-jobs/{id}",
    method: "patch",
    tag: "Portals & Scans",
    summary: "Update scheduled scan job",
    description: "Updates schedule parameters or enabled state for a scheduled job.",
    parameters: [
      { name: "id", in: "path", required: true, description: "Scheduled job ID", example: "daily-scan", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/scheduled-jobs/{id}",
    method: "delete",
    tag: "Portals & Scans",
    summary: "Delete scheduled scan job",
    description: "Deletes a scheduled scan job by ID.",
    parameters: [
      { name: "id", in: "path", required: true, description: "Scheduled job ID", example: "daily-scan", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/scheduled-jobs/{id}/run",
    method: "post",
    tag: "Portals & Scans",
    summary: "Run scheduled scan job now",
    description: "Executes a scheduled scan job immediately.",
    parameters: [
      { name: "id", in: "path", required: true, description: "Scheduled job ID", example: "daily-scan", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/scheduler",
    method: "get",
    tag: "Portals & Scans",
    summary: "Get scheduler status",
    description: "Returns external or internal scheduler status.",
  },
  {
    path: "/api/scheduler",
    method: "post",
    tag: "Portals & Scans",
    summary: "Control scheduler",
    description: "Starts or triggers the scheduler tick.",
  },
  {
    path: "/api/templates",
    method: "get",
    tag: "Templates & Files",
    summary: "List CV templates",
    description: "Returns built-in and user-customized HTML CV templates.",
  },
  {
    path: "/api/templates/file",
    method: "get",
    tag: "Templates & Files",
    summary: "Read a CV template file",
    description: "Returns the HTML source of a selected CV template.",
    parameters: [
      { name: "name", in: "query", required: true, description: "Template filename", example: "cv-template.html", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/templates/file",
    method: "put",
    tag: "Templates & Files",
    summary: "Update a CV template file",
    description: "Saves edits to a user CV template.",
    exampleBody: { name: "custom.html", content: "<!doctype html>..." },
  },
  {
    path: "/api/templates/default",
    method: "post",
    tag: "Templates & Files",
    summary: "Set default CV template",
    description: "Sets the active default CV template for the user.",
    exampleBody: { name: "cv-template.html" },
  },
  {
    path: "/api/templates/duplicate",
    method: "post",
    tag: "Templates & Files",
    summary: "Duplicate a CV template",
    description: "Creates a copy of an existing CV template.",
    exampleBody: { source: "cv-template.html", target: "custom-cv.html" },
  },
  {
    path: "/api/templates/rename",
    method: "post",
    tag: "Templates & Files",
    summary: "Rename a CV template",
    description: "Renames a user-owned CV template.",
    exampleBody: { from: "old.html", to: "new.html" },
  },
  {
    path: "/api/templates/delete",
    method: "post",
    tag: "Templates & Files",
    summary: "Delete a CV template",
    description: "Deletes a user-owned CV template.",
    exampleBody: { name: "old.html" },
  },
  {
    path: "/api/templates/preview",
    method: "get",
    tag: "Templates & Files",
    summary: "Preview a CV template",
    description: "Renders an HTML preview of a CV template with sample or user data.",
    parameters: [
      { name: "name", in: "query", required: false, description: "Template filename", example: "cv-template.html", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/templates/preview",
    method: "post",
    tag: "Templates & Files",
    summary: "Render live HTML template preview",
    description: "Merender preview HTML langsung dari teks HTML mentah yang sedang diedit tanpa harus menyimpan file.",
  },
  {
    path: "/api/fm",
    method: "get",
    tag: "Templates & Files",
    summary: "Browse workspace files",
    description: "Lists directory contents or reads file content in the file manager.",
    parameters: [
      { name: "path", in: "query", required: false, description: "Relative directory or file path", example: "", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/fm",
    method: "post",
    tag: "Templates & Files",
    summary: "Modify workspace files",
    description: "Creates, writes, renames, or deletes files in the file manager.",
    exampleBody: { action: "write", path: "notes.txt", content: "Hello" },
  },
  {
    path: "/api/logo",
    method: "get",
    tag: "Templates & Files",
    summary: "Fetch company logo proxy",
    description: "Returns a company logo image for pipeline cards.",
    parameters: [
      { name: "name", in: "query", required: true, description: "Company name", example: "Google", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/personalization",
    method: "get",
    tag: "Setup & System",
    summary: "Read personalization status and values",
    description: "Reads modes/_profile.md section states and parsed values for all 9 structured sections.",
  },
  {
    path: "/api/personalization",
    method: "post",
    tag: "Setup & System",
    summary: "Save personalization sections",
    description: "Merges structured personalization sections into modes/_profile.md.",
    exampleBody: { locationPolicy: ["Remote Indonesia", "Onsite Jakarta"] },
  },
  {
    path: "/api/profile",
    method: "post",
    tag: "Setup & System",
    summary: "Update config/profile.yml",
    description: "Updates candidate contact, links, and preferences in config/profile.yml.",
    exampleBody: { name: "Candidate Name", email: "user@example.com" },
  },
  {
    path: "/api/setup/apikeys",
    method: "get",
    tag: "Setup & System",
    summary: "Get masked per-user API keys",
    description: "Returns configured status and masked previews for API keys in the user's .env.",
  },
  {
    path: "/api/setup/apikeys",
    method: "post",
    tag: "Setup & System",
    summary: "Save per-user API keys",
    description: "Writes API keys to the user's isolated .env file.",
    exampleBody: { GEMINI_API_KEY: "AIza..." },
  },
  {
    path: "/api/providers",
    method: "get",
    tag: "Setup & System",
    summary: "List configured AI providers",
    description: "Returns active AI providers available to the current user.",
  },
  {
    path: "/api/providers",
    method: "post",
    tag: "Setup & System",
    summary: "Save user AI provider",
    description: "Adds or updates a user-level AI provider configuration.",
  },
  {
    path: "/api/providers",
    method: "delete",
    tag: "Setup & System",
    summary: "Delete user AI provider",
    description: "Removes a user-level AI provider configuration.",
  },
  {
    path: "/api/models",
    method: "get",
    tag: "Setup & System",
    summary: "List configured AI models",
    description: "Returns available AI models across providers.",
  },
  {
    path: "/api/models",
    method: "post",
    tag: "Setup & System",
    summary: "Save user AI model override",
    description: "Saves per-feature AI model overrides.",
  },
  {
    path: "/api/models",
    method: "delete",
    tag: "Setup & System",
    summary: "Delete user AI model override",
    description: "Clears a per-feature AI model override.",
  },
  {
    path: "/api/clis",
    method: "get",
    tag: "Setup & System",
    summary: "List available AI CLIs",
    description: "Detects installed headless AI CLIs (claude, codex, gemini, opencode).",
  },
  {
    path: "/api/appearance",
    method: "get",
    tag: "Setup & System",
    summary: "Get UI appearance settings",
    description: "Returns font and layout preferences.",
  },
  {
    path: "/api/appearance",
    method: "put",
    tag: "Setup & System",
    summary: "Update UI appearance settings",
    description: "Saves font and layout preferences.",
  },
  {
    path: "/api/stats",
    method: "get",
    tag: "Setup & System",
    summary: "Get dashboard and analytics stats",
    description: "Returns pipeline KPIs, score distribution, and weekly activity.",
  },
  {
    path: "/api/whats-new",
    method: "get",
    tag: "Setup & System",
    summary: "Get recent portal discoveries",
    description: "Returns newly discovered postings not yet in the tracker.",
  },
  {
    path: "/api/doctor",
    method: "get",
    tag: "Setup & System",
    summary: "Run system health diagnostics",
    description: "Checks cv.md, profile.yml, _profile.md, portals.yml, and runtime dependencies.",
  },
  {
    path: "/api/version",
    method: "get",
    tag: "Setup & System",
    summary: "Get application version",
    description: "Returns the running career-ops web version.",
  },
  {
    path: "/api/health",
    method: "get",
    tag: "Setup & System",
    summary: "Check service, MySQL, and U3 health",
    description: "Mengembalikan status kesehatan layanan web, koneksi database MySQL, dan konfigurasi storage U3.",
    publicEndpoint: true,
    responses: {
      "200": {
        description: "Layanan sehat",
        content: {
          "application/json": {
            example: { ok: true, mysql: "ok", u3: "configured", timestamp: "2026-12-15T01:00:00.000Z" },
          },
        },
      },
      "503": {
        description: "Koneksi MySQL bermasalah",
        content: {
          "application/json": {
            example: { ok: false, mysql: "error", u3: "disabled", timestamp: "2026-12-15T01:00:00.000Z" },
          },
        },
      },
    },
  },
  {
    path: "/api/scheduled-jobs/queue",
    method: "get",
    tag: "Portals & Scans",
    summary: "List MySQL background job queue and run history",
    description: "Mengambil daftar antrean job MySQL dan riwayat eksekusi worker untuk user aktif (atau seluruh user bagi admin).",
    responses: {
      "200": {
        description: "Daftar antrean dan riwayat run berhasil diambil",
        content: {
          "application/json": {
            example: { enabled: true, queue: [], runs: [] },
          },
        },
      },
    },
  },
  {
    path: "/api/scheduled-jobs/queue",
    method: "post",
    tag: "Portals & Scans",
    summary: "Enqueue, retry, or delete MySQL queue job",
    description: "Mengelola item antrean MySQL dengan aksi enqueue, retry, atau delete.",
    exampleBody: { token: "", action: "enqueue", jobId: "daily-scan", queueId: "" },
    bodyFields: {
      token: { type: "string", required: false, description: "API token (cops_tok_...) jika memanggil tanpa sesi cookie.", example: "" },
      action: { type: "string", required: true, description: "Aksi antrean: enqueue, retry, atau delete.", example: "enqueue" },
      jobId: { type: "string", required: false, description: "ID scheduled job yang akan dimasukkan ke antrean (wajib untuk action: enqueue).", example: "daily-scan" },
      queueId: { type: "string", required: false, description: "ID item antrean MySQL (wajib untuk action: retry atau delete).", example: "job-uuid" },
    },
  },
  {
    path: "/api/prompts",
    method: "get",
    tag: "Prompts & Pipeline",
    summary: "Get user prompts, presets, active slot selections, and telemetry",
    description: "Mengambil daftar Master Templates, Custom Templates milik user, Pipeline Presets, pilihan aktif per slot, dan telemetri eksekusi.",
    permission: "setup.prompts.read",
  },
  {
    path: "/api/prompts",
    method: "post",
    tag: "Prompts & Pipeline",
    summary: "Manage user custom prompt templates and active slot selections",
    description: "Mengaktifkan template & preset per slot (select_active), menduplikasi ke koleksi pribadi (duplicate_template -> setup.prompts.create), memperbarui (update_user_template -> setup.prompts.update), atau menghapus (delete_user_template -> setup.prompts.delete).",
    permission: "setup.prompts.update",
    exampleBody: { action: "select_active", slot: "tailored_cv", templateId: "tpl-tech-deep-dive", presetId: "strict-anti-halu" },
  },
  {
    path: "/api/admin/prompts",
    method: "get",
    tag: "Admin",
    summary: "List global master prompt templates and pipeline presets",
    description: "Mengambil seluruh Master Prompt Templates dan Pipeline Presets global beserta daftar modul pipeline.",
    permission: "admin.prompts.read",
  },
  {
    path: "/api/admin/prompts",
    method: "post",
    tag: "Admin",
    summary: "Manage global master prompt templates and pipeline presets",
    description: "Membuat, memperbarui, menetapkan default universal, atau menghapus Master Prompt Template dan Pipeline Preset global (permission create/update/delete dicek per action).",
    permission: "admin.prompts.update",
    exampleBody: { action: "update_preset", id: "strict-anti-halu", temperature: 0.1 },
  },
  {
    path: "/api/prompts/compare",
    method: "post",
    tag: "Prompts & Pipeline",
    summary: "Generate preset sample output or run A/B preset comparison with AI text annotations",
    description: "Menjalankan preview contoh hasil nyata (mode: preview) atau perbandingan dua preset berdampingan (mode: compare) lengkap dengan marking alasan pemilihan kata/kalimat dari AI.",
    exampleBody: {
      mode: "compare",
      presetAId: "balanced-recommended",
      presetBId: "human-natural-writer",
      slot: "application_kit",
    },
    bodyFields: {
      mode: { type: "string", required: false, description: "Mode eksekusi: 'preview' atau 'compare'.", example: "compare" },
      presetId: { type: "string", required: false, description: "ID preset target untuk mode 'preview'.", example: "human-natural-writer" },
      presetAId: { type: "string", required: false, description: "ID Preset A (kiri) untuk mode 'compare'.", example: "balanced-recommended" },
      presetBId: { type: "string", required: false, description: "ID Preset B (kanan) untuk mode 'compare'.", example: "human-natural-writer" },
      templateId: { type: "string", required: false, description: "ID Prompt Template opsional.", example: "master-cover-letter-startup" },
      slot: { type: "string", required: false, description: "Nama slot prompt (tailored_cv, cover_letter, application_kit, dll).", example: "application_kit" },
      sampleCv: { type: "string", required: false, description: "Cuplikan CV custom untuk uji coba (opsional)." },
      sampleJd: { type: "string", required: false, description: "Cuplikan deskripsi lowongan custom untuk uji coba (opsional)." },
    },
    responses: {
      "200": { description: "Hasil preview atau perbandingan left vs right beserta annotations & metrics." },
      "400": { description: "API key AI belum dikonfigurasi." },
    },
  },

];

const FIELD_DESCRIPTION_HINTS: Record<string, string> = {
  token: "API token (cops_tok_...) dari menu API & Token. Wajib diisi jika memanggil tanpa cookie sesi cops_sid; hak akses mengikuti ACL token.",
  id: "Identifier unik resource yang menjadi target operasi.",
  name: "Nama label atau identitas resource.",
  acls: "Daftar permission ACL yang diizinkan untuk token (hanya permission yang dimiliki user pembuat).",
  expiresAt: "Waktu kedaluwarsa format ISO-8601 (contoh: 2026-12-31T23:59:59Z) atau null untuk aktif selamanya.",
  active: "Status aktif (true) atau nonaktif (false).",
  regenerate: "Set true untuk merotasi dan menghasilkan token rahasia baru tanpa mengubah ID atau ACL.",
  username: "Username akun pengguna.",
  password: "Kata sandi akun pengguna.",
  displayName: "Nama tampilan pengguna.",
  role: "ID role RBAC (misalnya admin, operator, viewer).",
  action: "Jenis aksi yang dijalankan pada endpoint.",
  permissions: "Daftar kunci permission RBAC yang diberikan ke role.",
  jobDescription: "Teks deskripsi pekerjaan target.",
  formQuestions: "Daftar pertanyaan formulir lamaran (opsional).",
  cliId: "Identifier runner atau mode eksekusi AI (misalnya direct-api).",
  url: "URL target yang valid (http:// atau https://).",
  company: "Nama perusahaan target.",
  row: "Nomor baris aplikasi pada pipeline tracker.",
  status: "Status aplikasi pada pipeline (misalnya Evaluated, Applied, Interview).",
  date: "Tanggal target dalam format YYYY-MM-DD.",
  n: "Nomor urut aplikasi / laporan.",
  content: "Isi teks atau dokumen sumber.",
  format: "Format halaman PDF (A4 atau Letter).",
  query: "Kata kunci pencarian.",
  mode: "Mode eksekusi job worker.",
  message: "Pesan teks untuk asisten AI.",
  fact: "Catatan fakta atau preferensi yang disimpan ke memori profil.",
  email: "Alamat email kandidat.",
  application: "Nomor atau ID aplikasi target.",
  reportNum: "Nomor laporan evaluasi target.",
};

function inferFieldType(val: unknown): string {
  if (Array.isArray(val)) return "array";
  if (val === null) return "string | null";
  return typeof val;
}

function buildBodySchemaAndExample(ep: EndpointSeed): OpenApiOperation["requestBody"] | undefined {
  const needsBody = ep.method === "post" || ep.method === "put" || ep.method === "patch" || Boolean(ep.exampleBody);
  if (!needsBody) return undefined;
  const baseExample: Record<string, unknown> = { token: "", ...(ep.exampleBody || {}) };
  if (!("token" in baseExample)) {
    baseExample.token = "";
  }
  const properties: Record<string, OpenApiBodyField> = {};
  const required: string[] = [];
  const allKeys = new Set([...Object.keys(baseExample), ...Object.keys(ep.bodyFields || {})]);
  for (const key of allKeys) {
    const explicit = ep.bodyFields?.[key];
    if (explicit) {
      properties[key] = explicit;
      if (explicit.required) required.push(key);
    } else {
      const sample = baseExample[key];
      properties[key] = {
        type: inferFieldType(sample),
        required: key !== "token",
        description: FIELD_DESCRIPTION_HINTS[key] || `Parameter ${key} untuk payload ${ep.path}.`,
        example: sample,
      };
      if (key !== "token") required.push(key);
    }
  }
  return {
    required: true,
    content: {
      "application/json": {
        schema: {
          type: "object",
          ...(required.length > 0 ? { required } : {}),
          properties,
        },
        example: baseExample,
      },
    },
  };
}

function buildParameters(ep: EndpointSeed): OpenApiParam[] {
  const params = [...(ep.parameters || [])];
  if (!params.some((p) => p.name === "token")) {
    params.unshift({
      name: "token",
      in: "query",
      required: false,
      description: "API token (cops_tok_...) dari menu API & Token. Wajib diisi jika memanggil tanpa cookie sesi cops_sid; hak akses mengikuti ACL token.",
      example: "",
      schema: { type: "string", default: "" },
    });
  }
  return params;
}

function buildResponses(ep: EndpointSeed, perm: string | null): Record<string, OpenApiResponseSpec> {
  const authResponses: Record<string, OpenApiResponseSpec> = ep.publicEndpoint
    ? {}
    : {
        "401": {
          description: "Token API tidak dikirim, tidak valid, nonaktif, atau kedaluwarsa (atau cookie sesi tidak valid)",
          content: {
            "application/json": {
              example: { error: "Sesi atau token API tidak valid." },
            },
          },
        },
        "403": {
          description: perm
            ? `Token atau role tidak memiliki izin ${perm}`
            : "Akses ditolak oleh kebijakan RBAC",
          content: {
            "application/json": {
              example: {
                error: perm
                  ? `Akses ditolak (butuh izin: ${perm}).`
                  : "Akses ditolak oleh kebijakan RBAC.",
              },
            },
          },
        },
      };

  const merged: Record<string, OpenApiResponseSpec> = ep.responses
    ? { ...authResponses, ...ep.responses }
    : {
        "200": {
          description: "Permintaan berhasil diproses",
          content: {
            "application/json": {
              example: {
                ok: true,
                message: `${ep.method.toUpperCase()} ${ep.path} berhasil dijalankan.`,
              },
            },
          },
        },
        ...authResponses,
      };

  return Object.fromEntries(
    Object.entries(merged).sort(([a], [b]) => Number(a) - Number(b)),
  );
}

export function buildOpenApiSpec(
  serverUrl = "",
  user?: Pick<AuthenticatedUser, "role" | "permissions"> | null,
) {
  const paths: Record<string, Record<string, OpenApiOperation>> = {};
  const activeTags = new Set<string>();

  for (const rawEp of ENDPOINTS) {
    const docOverride = ENDPOINT_DOCS[`${rawEp.method.toUpperCase()} ${rawEp.path}`];
    const ep: EndpointSeed = docOverride
      ? {
          ...rawEp,
          parameters: docOverride.parameters ?? rawEp.parameters,
          exampleBody: docOverride.exampleBody ?? rawEp.exampleBody,
          bodyFields: docOverride.bodyFields ?? rawEp.bodyFields,
          responses: { ...(docOverride.responses || {}), ...(rawEp.responses || {}) },
        }
      : rawEp;
    const perm =
      ep.permission !== undefined
        ? ep.permission
        : ep.publicEndpoint
          ? null
          : mapRouteToPermission(ep.path.replace(/\{[^}]+\}/g, "1"), ep.method.toUpperCase());
    if (user && perm && !hasPermission(user, perm)) {
      continue;
    }
    if (!paths[ep.path]) paths[ep.path] = {};
    const requestBody = buildBodySchemaAndExample(ep);
    const operation: OpenApiOperation = {
      tags: [ep.tag],
      ...(ep.deprecated ? { deprecated: true } : {}),
      summary: ep.summary,
      description: ep.description,
      operationId: `${ep.method}_${ep.path.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "")}`,
      parameters: buildParameters(ep),
      ...(requestBody ? { requestBody } : {}),
      responses: buildResponses(ep, perm),
      "x-permission": perm,
    };
    paths[ep.path][ep.method] = operation;
    activeTags.add(ep.tag);
  }

  const allTags = [
    { name: "Public API", description: "Endpoint API eksternal berbasis API Token untuk integrasi n8n, webhook, dan automasi" },
    { name: "API Tokens", description: "Manajemen API token, rotasi secret, ACL granular, dan log trafik pengguna" },
    { name: "Auth", description: "Autentikasi pengguna, cookie sesi, dan manajemen kata sandi" },
    { name: "Admin", description: "Manajemen user, role RBAC, pengaturan AI global, dan log aktivitas" },
    { name: "Workspace", description: "Pembuatan application kit dan sinkronisasi tracker" },
    { name: "Pipeline", description: "Tracker lamaran, laporan, follow-up, dan browser apply" },
    { name: "CV & PDF", description: "Master CV, CV Studio, keyword match, dan streaming PDF" },
    { name: "Explore & AI", description: "Eksplorasi lowongan, worker run, asisten AI, dan metrik penggunaan" },
    { name: "Portals & Scans", description: "Konfigurasi portal, verifikasi, antrean MySQL, dan jadwal scan" },
    { name: "Templates & Files", description: "Template CV HTML dan file manager multi-user" },
    { name: "Setup & System", description: "Personalisasi, profil, API keys, diagnosa kesehatan, dan versi" },
  ];

  return {
    openapi: "3.1.0",
    info: {
      title: "Asal Career Web API",
      version: webPkg.version,
      description: "Dokumentasi OpenAPI 3.1.0 interaktif untuk platform Career-Ops. Mendukung autentikasi API Token (query ?token=, body token, atau Authorization: Bearer) dengan pembatasan ACL granular maupun sesi cookie.",
    },
    servers: serverUrl ? [{ url: serverUrl, description: "Current host" }] : [{ url: "/", description: "Current origin" }],
    tags: allTags.filter((t) => activeTags.has(t.name)),
    components: {
      securitySchemes: {
        apiTokenQuery: {
          type: "apiKey",
          in: "query",
          name: "token",
          description: "API token dari menu API & Token (cops_tok_...)",
        },
        apiTokenBearer: {
          type: "http",
          scheme: "bearer",
          description: "Header Authorization: Bearer cops_tok_...",
        },
        cookieAuth: {
          type: "apiKey",
          in: "cookie",
          name: "cops_sid",
          description: "Session cookie dari POST /api/auth/login",
        },
      },
    },
    security: [{ apiTokenQuery: [] }, { apiTokenBearer: [] }, { cookieAuth: [] }],
    paths,
  };
}
