import type { OpenApiBodyField, OpenApiParam, OpenApiResponseSpec } from "@/lib/openapi-spec";

export type EndpointDocOverride = {
  summary?: string;
  description?: string;
  parameters?: OpenApiParam[];
  exampleBody?: Record<string, unknown>;
  bodyFields?: Record<string, OpenApiBodyField>;
  responses: Record<string, OpenApiResponseSpec>;
};

const r = (description: string, example: unknown, contentType = "application/json"): OpenApiResponseSpec => ({
  description,
  content: {
    [contentType]: { example },
  } as OpenApiResponseSpec["content"],
});

export const ENDPOINT_DOCS: Record<string, EndpointDocOverride> = {
  "POST /api/v2/tailored-cv": {
    responses: {
      "200": r("Tailored CV v2 (khusus CV) selesai dibuat secara stateless", {
        ok: true,
        apiVersion: "v2",
        status: "completed",
        requestId: "req-cv-v2-001",
        referenceCv: { format: "pdf", links: [] },
        company: "Acme Corp",
        role: "Senior Backend Engineer",
        tailoredCvMarkdown: "# CV -- ...",
        pdf: {
          base64: "JVBERi0xLjQKJ...",
          filename: "acme-corp-senior-backend-engineer-cv.pdf",
          mimeType: "application/pdf",
          sizeBytes: 41280,
          pageCount: 1,
          templateUsed: "templates/cv-template.html",
        },
        highlights: [],
        keywordsMatched: [],
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        pipelineMeta: {},
      }),
      "202": r("Job diantrekan (mode async; usage, pdf base64, dan callbackToken dikirim saat webhook selesai)", { ok: true, status: "queued", queue: "mysql", jobId: "tailored_cv_v2:req-cv-v2-001", requestId: "req-cv-v2-001", callbackUrl: "https://example.com/webhook/tailored-cv-v2" }),
      "400": r("Input tidak valid", { error: "referenceCv wajib diisi" }),
      "403": r("Token tidak memiliki ACL api.tailored_cv.execute", { error: "Forbidden" }),
      "413": r("Ukuran input terlalu besar", { error: "Ukuran referenceCv + jobDescription terlalu besar." }),
      "502": r("Provider AI gagal memproses", { ok: false, status: "failed", error: "Upstream AI error" }),
    },
  },

  "GET /api/admin/prompts": {
    responses: {
      "200": r("Daftar master preset, template prompt, dan konfigurasi pipeline admin", { presets: [], templates: [] }),
      "403": r("Akses ditolak", { error: "Forbidden" }),
      "500": r("Gagal membaca konfigurasi prompt admin", { error: "Internal server error" }),
    },
  },
  "POST /api/admin/prompts": {
    responses: {
      "200": r("Konfigurasi master prompt atau preset berhasil diperbarui", { ok: true }),
      "400": r("Input tidak valid", { error: "Invalid payload" }),
      "403": r("Akses ditolak", { error: "Forbidden" }),
      "500": r("Gagal menyimpan konfigurasi prompt admin", { error: "Internal server error" }),
    },
  },
  "POST /api/admin/providers/test-quota": {
    responses: {
      "200": r("Hasil uji kuota provider AI publik", { ok: true, source: "live_quota" }),
      "400": r("Konfigurasi endpoint kuota tidak valid", { error: "Invalid provider" }),
      "403": r("Akses ditolak (butuh admin.settings.test_quota)", { error: "Forbidden" }),
      "502": r("Endpoint kuota provider gagal dihubungi", { error: "Upstream error" }),
    },
  },
  "GET /api/prompts": {
    responses: {
      "200": r("Daftar preset, template prompt, dan pilihan aktif user", { presets: [], templates: [], selections: {} }),
      "401": r("Autentikasi dibutuhkan", { error: "Unauthorized" }),
      "500": r("Gagal memuat prompt user", { error: "Internal server error" }),
    },
  },
  "POST /api/prompts": {
    responses: {
      "200": r("Pilihan prompt/preset user berhasil disimpan", { ok: true }),
      "400": r("Input tidak valid", { error: "Invalid payload" }),
      "401": r("Autentikasi dibutuhkan", { error: "Unauthorized" }),
      "500": r("Gagal menyimpan prompt user", { error: "Internal server error" }),
    },
  },
  "POST /api/prompts/compare": {
    responses: {
      "200": r("Hasil perbandingan output antara dua preset/prompt pipeline", { ok: true, results: [] }),
      "400": r("Input tidak valid", { error: "Invalid payload" }),
      "401": r("Autentikasi dibutuhkan", { error: "Unauthorized" }),
      "500": r("Gagal menjalankan perbandingan prompt", { error: "Internal server error" }),
    },
  },
  "POST /api/providers/test-quota": {
    responses: {
      "200": r("Hasil uji kuota provider AI pribadi", { ok: true, source: "live_quota" }),
      "400": r("Konfigurasi endpoint kuota tidak valid", { error: "Invalid provider" }),
      "403": r("Akses ditolak (butuh setup.providers.test_quota)", { error: "Forbidden" }),
      "502": r("Endpoint kuota provider gagal dihubungi", { error: "Upstream error" }),
    },
  },
  "POST /api/v2/application-kit": {
    responses: {
      "200": r("Application Kit v2 berhasil dijalankan (mode sinkronus)", {
        ok: true,
        status: "completed",
        company: "Acme Corp",
        role: "Senior Backend Engineer",
        results: {
          tailoredCv: {
            tailoredCvMarkdown: "# Jane Doe\n...",
            highlights: ["Led Node.js migration"],
            pdf: { base64: "JVBERi0xLjQKJ...", filename: "acme-corp-senior-backend-engineer-cv.pdf", mimeType: "application/pdf", sizeBytes: 48210, pageCount: 1, templateUsed: "templates/cv-template.html" },
          },
          coverLetter: {
            coverLetter: "Dear Hiring Manager, ...",
            outreach: {},
            pdf: { base64: "JVBERi0xLjQKJ...", filename: "acme-corp-senior-backend-engineer-cover-letter.pdf", mimeType: "application/pdf", sizeBytes: 24105, templateUsed: "templates/cv-template.html" },
          },
        },
        warnings: [],
      }),
      "202": r("Job diantrekan (mode async)", { ok: true, status: "queued", queue: "mysql", jobId: "application_kit_v2:req-kit-v2-001", requestId: "req-kit-v2-001" }),
      "403": r("Token tidak memiliki ACL api.application_kit.execute", { error: "Forbidden" }),
      "422": r("Mode sinkronus (async: false) tidak tersedia untuk endpoint ini", { error: "Mode sinkronus (async: false) tidak tersedia saat ini. Gunakan async: true dengan callbackUrl.", code: "SYNC_MODE_DISABLED" }),
    },
  },
  "POST /api/v1/application-kit": {
    responses: {
      "200": r("Application Kit selesai dengan envelope terkelompok results", {
        ok: true,
        status: "completed",
        requestId: "req-kit-001",
        company: "Acme Corp",
        role: "Senior Backend Engineer",
        referenceCv: { format: "pdf", links: [] },
        included: { cvIngest: true, tailoredCv: true, coverLetter: true, jobEvaluation: true, formAnswers: true, applyPrefill: false, cvStudioRewrite: false },
        results: { cvIngest: {}, tailoredCv: {}, coverLetter: {}, jobEvaluation: {}, formAnswers: {} },
        warnings: [],
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        pipelineMeta: {},
      }),
      "202": r("Job diantrekan (mode async)", { ok: true, status: "queued", queue: "mysql", jobId: "application_kit:req-kit-001", requestId: "req-kit-001" }),
      "400": r("Input tidak valid", { error: "referenceCv wajib diisi dalam format base64 file (PDF, .docx, atau teks)." }),
      "403": r("Token tidak memiliki ACL api.application_kit.execute", { error: "Forbidden" }),
      "413": r("Ukuran input terlalu besar", { error: "Ukuran referenceCv + jobDescription terlalu besar." }),
      "502": r("Provider AI gagal memproses", { ok: false, status: "failed", error: "Upstream AI error" }),
    },
  },
  "POST /api/v1/cv-ingest": {
    responses: {
      "200": r("CV berhasil dinormalisasi secara stateless", { ok: true, status: "completed", requestId: "req-001", structuredCv: "# CV -- ...", seed: { title: "", roles: [], location: "" }, usage: {}, pipelineMeta: {} }),
      "202": r("Job diantrekan (mode async)", { ok: true, status: "queued", requestId: "req-001" }),
      "400": r("Input tidak valid", { error: "referenceCv wajib diisi" }),
      "413": r("Ukuran referenceCv terlalu besar", { error: "Ukuran referenceCv terlalu besar." }),
      "502": r("Provider AI gagal memproses", { ok: false, status: "failed", error: "Upstream AI error" }),
    },
  },
  "POST /api/v1/cover-letter": {
    responses: {
      "200": r("Cover letter & outreach berhasil dibuat (dengan PDF base64 bila generatePdf=true)", {
        ok: true,
        status: "completed",
        requestId: "req-001",
        company: "Acme",
        role: "Backend Engineer",
        coverLetter: "...",
        pdf: {
          base64: "JVBERi0xLjQKJ...",
          filename: "acme-backend-engineer-cover-letter.pdf",
          mimeType: "application/pdf",
          sizeBytes: 24105,
          pageCount: 1,
          templateUsed: "templates/cv-template.html",
        },
        outreach: {},
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        pipelineMeta: {},
      }),
      "202": r("Job diantrekan (mode async; usage, pdf base64, dan callbackToken dikirim saat webhook selesai)", { ok: true, status: "queued", requestId: "req-001", callbackUrl: "https://example.com/webhook/cover-letter" }),
      "400": r("Input tidak valid", { error: "Field jobDescription wajib diisi." }),
      "413": r("Ukuran input terlalu besar", { error: "Ukuran input terlalu besar." }),
      "502": r("Provider AI gagal memproses", { ok: false, status: "failed", error: "Upstream AI error" }),
    },
  },
  "POST /api/v1/job-evaluation": {
    responses: {
      "200": r("Evaluasi kecocokan CV terhadap JD selesai", { ok: true, status: "completed", requestId: "req-001", matchScore: 82, fitSummary: "...", strengths: [], gaps: [], recommendation: "Apply", usage: {}, pipelineMeta: {} }),
      "202": r("Job diantrekan (mode async)", { ok: true, status: "queued", requestId: "req-001" }),
      "400": r("Input tidak valid", { error: "Field jobDescription wajib diisi." }),
      "413": r("Ukuran input terlalu besar", { error: "Ukuran input terlalu besar." }),
      "502": r("Provider AI gagal memproses", { ok: false, status: "failed", error: "Upstream AI error" }),
    },
  },
  "POST /api/v1/form-answers": {
    responses: {
      "200": r("Jawaban form lamaran berhasil dibuat", { ok: true, status: "completed", requestId: "req-001", answers: [], usage: {}, pipelineMeta: {} }),
      "202": r("Job diantrekan (mode async)", { ok: true, status: "queued", requestId: "req-001" }),
      "400": r("Input tidak valid", { error: "Field formQuestions atau questions wajib diisi." }),
      "413": r("Ukuran input terlalu besar", { error: "Ukuran input terlalu besar." }),
      "502": r("Provider AI gagal memproses", { ok: false, status: "failed", error: "Upstream AI error" }),
    },
  },
  "POST /api/v1/cv-studio-rewrite": {
    responses: {
      "200": r("Bullet CV berhasil ditulis ulang", { ok: true, status: "completed", requestId: "req-001", originalBullet: "...", rewrittenBullet: "...", rationale: "...", usage: {}, pipelineMeta: {} }),
      "202": r("Job diantrekan (mode async)", { ok: true, status: "queued", requestId: "req-001" }),
      "400": r("Input tidak valid", { error: "Field bullet wajib diisi." }),
      "502": r("Provider AI gagal memproses", { ok: false, status: "failed", error: "Upstream AI error" }),
    },
  },
  "POST /api/v1/apply-prefill": {
    responses: {
      "200": r("Pemetaan field formulir selesai", { ok: true, status: "completed", requestId: "req-001", fieldValues: [], unmatchedFields: [], usage: {}, pipelineMeta: {} }),
      "202": r("Job diantrekan (mode async)", { ok: true, status: "queued", requestId: "req-001" }),
      "400": r("Input tidak valid", { error: "Field fields wajib diisi." }),
      "502": r("Provider AI gagal memproses", { ok: false, status: "failed", error: "Upstream AI error" }),
    },
  },
  "POST /api/v1/assistant": {
    responses: {
      "200": r("Balasan Assistant AI (stateless)", { ok: true, status: "completed", requestId: "req-001", reply: "...", usage: {}, pipelineMeta: {} }),
      "202": r("Job diantrekan (mode async)", { ok: true, status: "queued", requestId: "req-001" }),
      "400": r("Input tidak valid", { error: "Field message wajib diisi." }),
      "502": r("Provider AI gagal memproses", { ok: false, status: "failed", error: "Upstream AI error" }),
    },
  },
  "POST /api/v1/explore": {
    responses: {
      "200": r("Rekomendasi role & query pencarian", { ok: true, status: "completed", requestId: "req-001", summary: "...", recommendations: [], usage: {}, pipelineMeta: {} }),
      "202": r("Job diantrekan (mode async)", { ok: true, status: "queued", requestId: "req-001" }),
      "400": r("Input tidak valid", { error: "Field query wajib diisi." }),
      "502": r("Provider AI gagal memproses", { ok: false, status: "failed", error: "Upstream AI error" }),
    },
  },
  "POST /api/v1/portal-scan": {
    responses: {
      "200": r("Hasil pemindaian & filter portal lowongan", { ok: true, status: "completed", requestId: "req-001", summary: "...", offers: [], usage: {}, pipelineMeta: {} }),
      "202": r("Job diantrekan (mode async)", { ok: true, status: "queued", requestId: "req-001" }),
      "400": r("Input tidak valid", { error: "Isi minimal keywords/roles atau portals/sources." }),
      "502": r("Provider AI gagal memproses", { ok: false, status: "failed", error: "Upstream AI error" }),
    },
  },
  "GET /api/v1/jobs/{id}": {
    responses: {
      "200": r("Status dan hasil job async", { ok: true, id: "req-kit-001", requestId: "req-kit-001", jobType: "application_kit", status: "completed" }),
      "400": r("ID job wajib diisi", { error: "ID job wajib diisi." }),
      "401": r("Autentikasi dibutuhkan", { error: "Autentikasi dibutuhkan." }),
      "404": r("Job tidak ditemukan", { error: "Job tidak ditemukan." }),
    },
  },

  // =========================================================================
  // PUBLIC API
  // =========================================================================
  "POST /api/v1/tailored-cv": {
    responses: {
      "200": r("Mode sinkron selesai menghasilkan tailored CV & application kit", {
        ok: true,
        status: "completed",
        requestId: "req-001",
        referenceFormat: "pdf",
        model: "gemini-2.5-flash",
        modelScope: "public",
        company: "Acme Corp",
        role: "Senior Backend Engineer",
        matchScore: 88,
        fitSummary: "Strong match on Node.js, TypeScript, and MySQL.",
        gaps: ["Kubernetes production scale"],
        tailoredCvMarkdown: "# John Doe\n\n## Summary\n...",
        cvPdfBase64: "JVBERi0xLjQK...",
        coverLetterPdfBase64: "JVBERi0xLjQK...",
        outreachMessages: [{ channel: "linkedin", message: "Hi ..." }],
        formAnswers: [{ question: "Years of Node.js experience?", answer: "6 years" }],
        callback: { sent: true, status: 200 },
        generatedAt: "2026-12-15T12:00:00.000Z",
      }),
      "202": r("Mode asinkron (async=true dengan callbackUrl) masuk antrean", {
        ok: true,
        status: "queued",
        queue: "mysql",
        queueId: "q_1734264000_abc123",
        requestId: "req-001",
        referenceFormat: "pdf",
        model: "gemini-2.5-flash",
        modelScope: "public",
        callbackUrl: "https://example.com/webhook/tailored-cv",
      }),
      "400": r("Payload JSON tidak valid, referenceCv/jobDescription kosong, callbackUrl tidak valid, maxPages di luar 1-20, atau API key AI belum diset", {
        error: "Field jobDescription wajib diisi.",
      }),
      "403": r("Model AI tidak tersedia secara publik / bukan milik akun, atau token tidak memiliki izin api.tailored_cv.execute", {
        error: "Model AI tidak tersedia secara publik atau bukan milik akun Anda.",
      }),
      "413": r("Ukuran referenceCv + jobDescription melebihi batas maksimal", {
        error: "Ukuran referenceCv + jobDescription terlalu besar.",
      }),
      "500": r("Gagal memproses AI atau membuat PDF", {
        error: "AI generation failed",
      }),
          "502": r("Gagal menghasilkan output dari provider AI", { ok: false, status: "failed", error: "Upstream AI error" }),
    },
  },

  // =========================================================================
  // API TOKENS
  // =========================================================================
  "GET /api/tokens": {
    responses: {
      "200": r("Daftar API token milik user beserta ACL yang tersedia dan kapabilitas RBAC", {
        tokens: [
          {
            id: "tok_abc123",
            name: "n8n Tailored CV",
            prefix: "cops_tok_1a2b",
            acls: ["api.tailored_cv.execute", "pipeline.tracker.read"],
            active: true,
            expiresAt: "2027-01-01T00:00:00.000Z",
            createdAt: "2026-12-01T10:00:00.000Z",
            lastUsedAt: "2026-12-15T08:00:00.000Z",
          },
        ],
        availableAcls: [{ id: "api.tailored_cv.execute", description: "Menjalankan endpoint API v1 Tailored CV" }],
        canManage: true,
        canCreate: true,
        canEdit: true,
        canDelete: true,
        canCustomizeAcl: true,
        canTailoredCv: true,
      }),
      "401": r("Autentikasi dibutuhkan", { error: "Autentikasi dibutuhkan." }),
    },
  },
  "POST /api/tokens": {
    responses: {
      "201": r("Token API berhasil dibuat (plainToken hanya ditampilkan sekali)", {
        token: {
          id: "tok_new123",
          name: "n8n Automation",
          prefix: "cops_tok_9z8y",
          acls: ["api.tailored_cv.execute"],
          active: true,
          expiresAt: "2027-01-01T00:00:00.000Z",
          createdAt: "2026-12-15T12:00:00.000Z",
        },
        plainToken: "cops_tok_9z8y...",
      }),
      "400": r("Format JSON tidak valid, nama kosong, expiresAt tidak valid, atau ACL kosong", {
        error: "Nama token wajib diisi.",
      }),
      "403": r("Tidak memiliki izin api.tokens.create atau mencoba mengatur acls tanpa izin api.tokens.permission", {
        error: "Akses ditolak (butuh izin: api.tokens.permission).",
      }),
    },
  },
  "PATCH /api/tokens": {
    exampleBody: {
      token: "",
      id: "tok_abc123",
      name: "n8n Automation v2",
      active: true,
      acls: ["api.tailored_cv.execute"],
      expiresAt: "2027-06-01T00:00:00.000Z",
      regenerate: false,
    },
    responses: {
      "200": r("Token berhasil diperbarui atau di-regenerate", {
        token: {
          id: "tok_abc123",
          name: "n8n Automation v2",
          prefix: "cops_tok_1a2b",
          acls: ["api.tailored_cv.execute"],
          active: true,
          expiresAt: "2027-06-01T00:00:00.000Z",
        },
      }),
      "400": r("ID token wajib diisi, format ACL tidak valid, atau expiresAt tidak valid", {
        error: "ID token wajib diisi.",
      }),
      "403": r("Tidak memiliki izin api.tokens.update atau api.tokens.permission", {
        error: "Akses ditolak (butuh izin: api.tokens.permission).",
      }),
      "404": r("Token tidak ditemukan", { error: "Token tidak ditemukan." }),
    },
  },
  "DELETE /api/tokens": {
    parameters: [
      {
        name: "id",
        in: "query",
        required: true,
        description: "ID token API yang akan dihapus (bisa juga dikirim via body JSON { id }).",
        example: "tok_abc123",
        schema: { type: "string" },
      },
    ],
    responses: {
      "200": r("Token berhasil dihapus", { ok: true }),
      "400": r("ID token wajib diisi", { error: "ID token wajib diisi." }),
      "404": r("Token tidak ditemukan", { error: "Token tidak ditemukan." }),
    },
  },
  "GET /api/my-logs": {
    parameters: [
      { name: "limit", in: "query", required: false, description: "Maksimal baris log yang dikembalikan", example: "500", schema: { type: "integer", default: 500 } },
    ],
    responses: {
      "200": r("Daftar log trafik milik user beserta ringkasan token API", {
        logs: [
          {
            timestamp: "2026-12-15T12:00:00.000Z",
            username: "aqshal",
            ip: "127.0.0.1",
            category: "API",
            method: "POST",
            path: "/api/v1/tailored-cv",
            status: 200,
            durationMs: 4120,
            authType: "api_token",
            tokenId: "tok_abc123",
            tokenName: "n8n Tailored CV",
            detail: "POST /api/v1/tailored-cv (200)",
          },
        ],
        tokens: [{ id: "tok_abc123", name: "n8n Tailored CV", prefix: "cops_tok_1a2b", active: true }],
      }),
      "401": r("Autentikasi dibutuhkan", { error: "Autentikasi dibutuhkan." }),
    },
  },

  // =========================================================================
  // AUTH
  // =========================================================================
  "POST /api/auth/login": {
    responses: {
      "200": r("Login berhasil dan cookie cops_sid diset", {
        ok: true,
        user: { username: "admin", displayName: "Administrator", role: "admin", roleName: "Administrator" },
      }),
      "400": r("Format JSON tidak valid", { error: "Format JSON tidak valid." }),
      "401": r("Username atau password salah, atau akun dinonaktifkan", {
        error: "Username atau password salah, atau akun dinonaktifkan.",
      }),
    },
  },
  "POST /api/auth/logout": {
    responses: {
      "200": r("Logout berhasil dan cookie cops_sid dihapus", { ok: true }),
    },
  },
  "GET /api/auth/me": {
    responses: {
      "200": r("Profil user yang sedang terautentikasi", {
        multiUser: true,
        allowRegistration: false,
        user: {
          username: "admin",
          displayName: "Administrator",
          role: "admin",
          roleName: "Administrator",
          permissions: ["dashboard.today.read", "admin.users.read"],
        },
      }),
      "401": r("Belum login pada mode multi-user", {
        multiUser: true,
        allowRegistration: false,
        user: null,
      }),
    },
  },
  "POST /api/auth/password": {
    responses: {
      "200": r("Password berhasil diubah", { ok: true }),
      "400": r("Mode single-user, format JSON salah, password baru < 6 karakter, atau password lama tidak sesuai", {
        error: "Password lama tidak sesuai.",
      }),
      "401": r("Sesi tidak valid", { error: "Sesi atau token API tidak valid." }),
    },
  },
  "POST /api/auth/register": {
    responses: {
      "201": r("Registrasi berhasil dan cookie sesi diset", {
        ok: true,
        user: { username: "newuser", displayName: "New User", role: "operator", roleName: "Operator" },
      }),
      "400": r("Format JSON tidak valid, username bukan 3-24 karakter, atau password < 6 karakter", {
        error: "Username harus 3-24 karakter (huruf kecil, angka, _ atau -).",
      }),
      "403": r("Registrasi mandiri tidak tersedia saat ini", {
        error: "Registrasi mandiri tidak tersedia saat ini.",
      }),
      "409": r("Username sudah terdaftar", { error: "Username sudah terdaftar." }),
    },
  },

  // =========================================================================
  // ADMIN
  // =========================================================================
  "GET /api/admin/users": {
    responses: {
      "200": r("Daftar akun pengguna, opsi role, dan kapabilitas manajemen user", {
        users: [
          {
            username: "admin",
            displayName: "Administrator",
            role: "admin",
            roleName: "Administrator",
            active: true,
            createdAt: "2026-12-01T00:00:00.000Z",
            lastLoginAt: "2026-12-15T10:00:00.000Z",
            stats: { applications: 12, reports: 8 },
          },
        ],
        detailMode: "full",
        roles: [{ id: "admin", name: "Administrator" }, { id: "operator", name: "Operator" }],
        capabilities: { create: true, edit: true, role: true, deactivate: true, delete: true, detail: "full" },
      }),
    },
  },
  "POST /api/admin/users": {
    exampleBody: {
      token: "",
      action: "create",
      username: "operator1",
      displayName: "Operator One",
      password: "password123",
      role: "operator",
      active: true,
    },
    responses: {
      "200": r("Aksi update atau delete user berhasil", { ok: true }),
      "201": r("User baru berhasil dibuat (action=create)", { ok: true }),
      "400": r("Validasi gagal (username/password/role tidak valid, atau tidak bisa hapus/nonaktifkan akun sendiri/admin utama)", {
        error: "Username harus 3-24 karakter (huruf kecil, angka, _ atau -).",
      }),
      "403": r("Izin RBAC admin.users.* tidak mencukupi", {
        error: "Akses ditolak: butuh izin admin.users.create.",
      }),
      "404": r("Pengguna tidak ditemukan (action=update/delete)", { error: "Pengguna tidak ditemukan." }),
      "409": r("Username sudah ada", { error: "Username sudah ada." }),
    },
  },
  "GET /api/admin/roles": {
    responses: {
      "200": r("Daftar role RBAC, daftar permission sistem & custom, serta alias", {
        roles: [{ id: "admin", name: "Administrator", description: "Akses penuh", isSystem: true, permissions: ["dashboard.today.read"] }],
        allPermissions: ["dashboard.today.read", "admin.roles.read"],
        permissions: [{ id: "dashboard.today.read", description: "Melihat halaman Today", isSystem: true }],
        customPermissions: [],
        permissionAliases: {},
        capabilities: { create: true, edit: true, delete: true },
      }),
      "403": r("Butuh izin admin.roles.read atau admin.permissions.read", {
        error: "Akses ditolak: butuh izin admin.roles.read.",
      }),
    },
  },
  "POST /api/admin/roles": {
    exampleBody: {
      token: "",
      action: "save",
      id: "reviewer",
      name: "Reviewer",
      description: "Read-only pipeline reviewer",
      permissions: ["dashboard.today.read", "pipeline.tracker.read"],
    },
    responses: {
      "200": r("Role atau permission berhasil dibuat/diperbarui/dihapus", {
        ok: true,
        roles: [{ id: "reviewer", name: "Reviewer", description: "Read-only pipeline reviewer", permissions: ["dashboard.today.read"] }],
      }),
      "400": r("Format JSON, ID role, atau format permission <modul>.<fitur>.<aksi> tidak valid", {
        error: "ID role tidak valid.",
      }),
      "403": r("Izin RBAC admin.roles.* atau admin.permissions.* tidak mencukupi", {
        error: "Akses ditolak: butuh izin admin.roles.update.",
      }),
      "404": r("Role atau permission tidak ditemukan", { error: "Role tidak ditemukan." }),
      "409": r("ID role atau nama permission sudah digunakan", { error: "ID role sudah digunakan." }),
    },
  },
  "GET /api/admin/settings": {
    responses: {
      "200": r("Konfigurasi global Master AI & sistem", {
        settings: {
          defaultProvider: "gemini",
          defaultModel: "gemini-2.5-flash",
          allowRegistration: false,
          allowCustomModel: true,
          maxAgentSteps: 16,
          defaultMaxCvPages: 2,
          aiProviders: [{ id: "gemini", name: "Google Gemini", isBuiltIn: true, status: "active" }],
          aiModels: [{ provider: "gemini", model: "gemini-2.5-flash", label: "Gemini 2.5 Flash" }],
        },
        capabilities: { create: true, edit: true, delete: true },
      }),
    },
  },
  "POST /api/admin/settings": {
    exampleBody: {
      token: "",
      action: "save_general",
      defaultProvider: "gemini",
      defaultModel: "gemini-2.5-flash",
      allowRegistration: false,
      maxAgentSteps: 16,
    },
    responses: {
      "200": r("Pengaturan Master AI & sistem berhasil disimpan", {
        ok: true,
        settings: {
          defaultProvider: "gemini",
          defaultModel: "gemini-2.5-flash",
          allowRegistration: false,
          maxAgentSteps: 16,
        },
      }),
      "400": r("Format JSON tidak valid", { error: "Format JSON tidak valid." }),
      "403": r("Izin admin.settings.create / update / delete tidak mencukupi", {
        error: "Akses ditolak: butuh izin admin.settings.update.",
      }),
    },
  },
  "GET /api/admin/logs": {
    parameters: [
      { name: "page", in: "query", required: false, description: "Nomor halaman (mulai dari 1)", example: "1", schema: { type: "integer", default: 1 } },
      { name: "limit", in: "query", required: false, description: "Jumlah entri per halaman", example: "50", schema: { type: "integer", default: 50 } },
      { name: "search", in: "query", required: false, description: "Filter teks pencarian log", example: "", schema: { type: "string" } },
      { name: "category", in: "query", required: false, description: "Filter kategori (AUTH, RBAC, API, ADMIN, dll.)", example: "", schema: { type: "string" } },
      { name: "username", in: "query", required: false, description: "Filter username", example: "", schema: { type: "string" } },
    ],
    responses: {
      "200": r("Daftar log aktivitas & trafik dengan paginasi", {
        logs: [
          {
            timestamp: "2026-12-15T12:00:00.000Z",
            username: "admin",
            ip: "127.0.0.1",
            category: "AUTH",
            method: "POST",
            path: "/api/auth/login",
            status: 200,
            durationMs: 18,
            authType: "session",
            detail: "Login berhasil",
          },
        ],
        total: 1,
        page: 1,
        limit: 50,
        totalPages: 1,
      }),
    },
  },
  "DELETE /api/admin/logs": {
    responses: {
      "200": r("Seluruh log trafik berhasil dibersihkan", { ok: true }),
    },
  },
  "GET /api/admin/errors": {
    parameters: [
      { name: "page", in: "query", required: false, description: "Nomor halaman", example: "1", schema: { type: "integer", default: 1 } },
      { name: "pageSize", in: "query", required: false, description: "Jumlah baris per halaman", example: "10", schema: { type: "integer", default: 10 } },
      { name: "q", in: "query", required: false, description: "Cari request_id, user, file, atau pesan error", example: "", schema: { type: "string" } },
      { name: "source", in: "query", required: false, description: "Filter sumber error (api, mysql, u3, callback)", example: "", schema: { type: "string" } },
      { name: "requestId", in: "query", required: false, description: "Filter persis berdasarkan request_id", example: "", schema: { type: "string" } },
    ],
    responses: {
      "200": r("Daftar error trace logs beserta jumlah antrean spool lokal", {
        logs: [
          {
            ts: "2026-12-16T03:00:00.000Z",
            requestId: "req_a1b2c3d4e5f6",
            username: "aqshal",
            ip: "127.0.0.1",
            source: "api",
            method: "POST",
            path: "/api/v1/tailored-cv",
            status: 500,
            errorName: "Error",
            errorMessage: "AI provider timeout",
            fileName: "src/app/api/v1/tailored-cv/route.ts",
            lineNumber: 742,
            columnNumber: 15,
            functionName: "POST",
          },
        ],
        total: 1,
        page: 1,
        pageSize: 10,
        totalPages: 1,
        sources: ["api"],
        spoolPending: 0,
      }),
      "403": r("Butuh izin admin.errors.read", { error: "Akses ditolak (butuh izin: admin.errors.read)." }),
    },
  },
  "POST /api/admin/errors": {
    responses: {
      "200": r("Spool MySQL berhasil di-flush", { ok: true, flushed: 3, remaining: 0 }),
      "400": r("Aksi tidak dikenal", { error: "Aksi tidak dikenal." }),
      "403": r("Butuh izin admin.errors.spool", { error: "Akses ditolak (butuh izin: admin.errors.spool)." }),
    },
  },
  "DELETE /api/admin/errors": {
    responses: {
      "200": r("Seluruh error trace logs berhasil dibersihkan", { ok: true }),
      "403": r("Butuh izin admin.errors.delete", { error: "Akses ditolak (butuh izin: admin.errors.delete)." }),
    },
  },
  "GET /api/docs/openapi.json": {
    responses: {
      "200": r("Dokumen OpenAPI 3.1.0 lengkap (difilter sesuai permission caller)", {
        openapi: "3.1.0",
        info: { title: "Asal Career Web API", version: "0.68.0" },
        servers: [{ url: "https://career.asal.my.id", description: "Current host" }],
        tags: [{ name: "Public API", description: "..." }],
        paths: {},
      }),
      "403": r("Tidak memiliki izin api.docs.read atau admin.api_docs.read", {
        error: "Akses ditolak (butuh izin: api.docs.read atau admin.api_docs.read).",
      }),
    },
  },

  // =========================================================================
  // WORKSPACE
  // =========================================================================
  "GET /api/application-kit": {
    responses: {
      "200": r("Daftar application kit tersimpan (diurutkan terbaru)", {
        kits: [
          {
            id: "2026-12-15t10-00-00-000z-acme",
            company: "Acme Corp",
            role: "Senior Backend Engineer",
            matchScore: 88,
            createdAt: "2026-12-15T10:00:00.000Z",
          },
        ],
      }),
      "500": r("Gagal membaca daftar kit", { error: "Failed to read saved kits." }),
    },
  },
  "POST /api/application-kit": {
    responses: {
      "200": r("Application kit berhasil dibuat", {
        kit: {
          id: "2026-12-15t12-00-00-000z-acme",
          company: "Acme Corp",
          role: "Senior Backend Engineer",
          matchScore: 88,
          fitSummary: "Strong match...",
          cvPdf: "output/acme-cv.pdf",
          coverPdf: "output/acme-cover.pdf",
        },
      }),
      "400": r("Body tidak valid, jobDescription kosong, AI belum diset, atau validasi kit gagal", {
        error: "Paste the job description first.",
      }),
      "413": r("Konten JD + pertanyaan terlalu besar", { error: "The pasted content is too large." }),
      "500": r("AI gagal menghasilkan application kit", { error: "The AI did not return a usable application kit." }),
    },
  },
  "PATCH /api/application-kit": {
    responses: {
      "200": r("Kit berhasil disinkronkan ke pipeline atau ditandai sudah dilamar", {
        kit: { id: "2026-12-14t00-00-00-000z-company", appliedAt: "2026-12-15T12:00:00.000Z" },
        trackerInfo: { n: "15", status: "Applied" },
      }),
      "400": r("Payload tidak valid", { error: "Invalid request body." }),
      "404": r("Application kit tidak ditemukan", { error: "Application kit not found." }),
      "500": r("Gagal update tracker atau membaca file kit", { error: "Tracker update failed: ..." }),
    },
  },
  "POST /api/workspace/reset": {
    responses: {
      "200": r("Data sementara workspace berhasil direset", { ok: true }),
      "400": r("Reset workspace hanya tersedia pada mode multi-user", {
        error: "Reset workspace is only available in multi-user mode",
      }),
    },
  },
  "POST /api/jd/extract": {
    responses: {
      "200": r("Teks job description berhasil diekstrak dari file multipart/form-data", {
        ok: true,
        text: "Senior Backend Engineer\nRequirements: Node.js, TypeScript...",
      }),
      "400": r("Bukan multipart/form-data, file tidak dipilih, atau file tidak bisa dibaca", {
        error: "Choose one file.",
      }),
      "413": r("Ukuran file melebihi 10 MB", {
        error: "That file is larger than 10 MB. Choose the job description itself, or paste the text.",
      }),
    },
  },

  // =========================================================================
  // PIPELINE
  // =========================================================================
  "GET /api/pipeline": {
    responses: {
      "200": r("Data inbox lowongan dan seluruh baris tracker lamaran", {
        inbox: [{ url: "https://example.com/jobs/1", title: "Backend Engineer", company: "Acme", status: "pending" }],
        applications: [{ n: 1, company: "Acme", role: "Backend Engineer", status: "Evaluated", score: 85 }],
        root: "/opt/career-ops/users/admin",
        rootExists: true,
      }),
    },
  },
  "POST /api/pipeline/capture": {
    responses: {
      "200": r("Lowongan berhasil dicatat ke pipeline atau di-skip jika duplikat", {
        ok: true,
        added: true,
        n: 42,
      }),
      "400": r("Payload atau URL lowongan tidak valid", { ok: false, error: "bad request" }),
      "500": r("Gagal menulis ke pipeline", { ok: false, error: "write failed" }),
    },
  },
  "POST /api/status": {
    responses: {
      "200": r("Status lamaran di tracker berhasil diperbarui", {
        ok: true,
        status: "Applied",
        changed: true,
        statusLogged: true,
        followupSeeded: { seeded: true, nextDate: "2026-12-22" },
      }),
      "400": r("JSON tidak valid, n/status wajib, atau status tidak kanonik", {
        error: "n and status required",
      }),
      "409": r("Baris tracker berubah di tab lain (row-changed)", {
        error: "The tracker row changed. Reload and choose again.",
        code: "row-changed",
      }),
      "500": r("Gagal menjalankan skrip set-status", { error: "status update failed to run" }),
      "503": r("Skrip core career-ops belum tersedia", {
        error: "status updates need the career-ops scripts; this root has data only",
        code: "core-script-missing",
      }),
      "504": r("Update status timeout", {
        error: "status update timed out; the change may or may not have been applied",
      }),
    },
  },
  "POST /api/tracker/delete": {
    responses: {
      "200": r("Baris tracker berhasil dihapus (atau hasil dryRun)", {
        ok: true,
        dryRun: false,
        orphanReport: { removedFiles: ["reports/042-acme.md"] },
      }),
      "400": r("Nomor aplikasi bukan angka atau fitur delete belum didukung versi core", {
        error: "a numeric application number is required",
      }),
      "404": r("Nomor aplikasi tidak ditemukan di tracker", { error: "Application #999 not found" }),
      "409": r("Tracker sedang ditulis oleh proses lain", {
        error: "Another delete is already in progress - try again in a moment.",
      }),
    },
  },
  "GET /api/followups": {
    parameters: [
      { name: "full", in: "query", required: false, description: "Set 1 untuk menyertakan seluruh entri dan cadenceConfig", example: "1", schema: { type: "string" } },
    ],
    responses: {
      "200": r("Daftar follow-up yang jatuh tempo dan yang akan datang", {
        available: true,
        metadata: { totalTracked: 10 },
        entries: [{ appNum: 12, company: "Acme", nextDate: "2026-12-15", overdueDays: 0 }],
        upcoming: [{ appNum: 14, company: "Beta", nextDate: "2026-12-18" }],
        nextUpcoming: { appNum: 14, company: "Beta", nextDate: "2026-12-18" },
        followupsEnabled: true,
      }),
      "500": r("Skrip followup-cadence gagal dijalankan", { error: "followup-cadence.mjs printed no JSON" }),
    },
  },
  "GET /api/followups/cadence": {
    responses: {
      "200": r("Konfigurasi cadence follow-up bawaan dan override user", {
        defaults: { first_followup_days: 7, second_followup_days: 14 },
        defaultsAvailable: true,
        overrides: {},
        effective: { first_followup_days: 7, second_followup_days: 14 },
        enabled: true,
        revision: "rev_abc123",
      }),
      "409": r("Format config/profile.yml bukan mapping YAML", {
        error: "config/profile.yml must contain named settings, not a list or single value.",
      }),
      "500": r("Gagal membaca config/profile.yml", { error: "config/profile.yml could not be read." }),
    },
  },
  "POST /api/followups/cadence": {
    responses: {
      "200": r("Cadence follow-up berhasil disimpan", {
        ok: true,
        revision: "rev_def456",
        followup_cadence: { first_followup_days: 7, second_followup_days: 14 },
        follow_ups: { enabled: true },
      }),
      "400": r("Nilai cadence bukan integer >= 0, enabled bukan boolean, atau payload kosong", {
        error: "nothing to write",
      }),
      "409": r("Konflik revisi atau config/profile.yml bukan YAML valid", {
        error: "These cadence settings changed in another tab. The saved values were kept.",
        revision: "rev_abc123",
      }),
      "500": r("Gagal menulis file konfigurasi", { error: "write failed" }),
    },
  },
  "POST /api/followups/log": {
    responses: {
      "200": r("Log follow-up berhasil dicatat", {
        ok: true,
        num: 1,
        appNum: 12,
        date: "2026-12-15",
        channel: "email",
      }),
      "400": r("Parameter appNum, company, date (YYYY-MM-DD), atau channel tidak valid", {
        error: "appNum (application #) required",
      }),
    },
  },
  "DELETE /api/followups/log": {
    responses: {
      "200": r("Entri log follow-up berhasil dihapus", { ok: true, num: 1 }),
      "400": r("Nomor log (num) wajib diisi", { error: "num required" }),
      "404": r("File log tidak ada atau entri #num tidak ditemukan", { error: "follow-up #1 not found" }),
    },
  },
  "POST /api/followups/override": {
    responses: {
      "200": r("Tanggal follow-up berikutnya berhasil di-pin", { ok: true, appNum: 12, date: "2026-12-20" }),
      "400": r("appNum atau format tanggal YYYY-MM-DD tidak valid", {
        error: "date must be a real calendar date (YYYY-MM-DD)",
      }),
    },
  },
  "DELETE /api/followups/override": {
    responses: {
      "200": r("Pin tanggal follow-up berhasil dihapus", { ok: true, appNum: 12 }),
      "400": r("appNum wajib diisi", { error: "appNum (application #) required" }),
      "404": r("Belum ada pin tanggal untuk aplikasi tersebut", {
        error: "no pinned next-date for application #12",
      }),
    },
  },
  "POST /api/followups/seed": {
    exampleBody: { token: "", n: "12" },
    responses: {
      "200": r("Follow-up awal berhasil di-seed untuk baris tracker", {
        ok: true,
        seeded: true,
        nextDate: "2026-12-22",
      }),
      "400": r("Nomor baris tracker (n) tidak valid", { error: "n must be a tracker row number" }),
      "500": r("Gagal melakukan seed follow-up", { error: "could not seed the follow-up" }),
    },
  },
  "GET /api/answers": {
    responses: {
      "200": r("Daftar pertanyaan dan jawaban tersimpan dari laporan evaluasi", {
        questions: [{ question: "Why this role?", answer: "Because...", maxWords: 150 }],
        state: "hash_abc",
      }),
      "400": r("Parameter query n wajib diisi", { error: "a report number is required" }),
      "404": r("Laporan untuk nomor n tidak ditemukan", { error: "no report found for #12" }),
    },
  },
  "POST /api/answers": {
    responses: {
      "200": r("Jawaban pertanyaan berhasil disimpan atau di-draft dengan AI", {
        ok: true,
        questions: [{ question: "Why this role?", answer: "Drafted answer...", maxWords: 150 }],
        drafted: 1,
        truncated: 0,
      }),
      "400": r("Nomor laporan, daftar pertanyaan, atau CLI tidak valid", {
        error: "add at least one question",
      }),
      "404": r("Laporan tidak ditemukan", { error: "no report found for #12" }),
      "409": r("Bagian jawaban di laporan berubah atau tidak terbaca", {
        error: "The answers section changed while you were editing.",
      }),
      "500": r("AI/planner gagal atau file gagal disimpan", { error: "could not read the planner's answer" }),
    },
  },
  "POST /api/apply/session": {
    responses: {
      "200": r("Sesi browser apply berhasil dibuka dan field formulir terdeteksi", {
        sessionId: "sess_abc123",
        url: "https://boards.greenhouse.io/acme/jobs/123",
        title: "Senior Backend Engineer - Acme",
        fields: [{ id: "first_name", label: "First Name", type: "text", required: true }],
        issues: [],
        cvAttached: true,
      }),
      "400": r("JSON tidak valid atau URL diblokir oleh kebijakan keamanan", { error: "bad json" }),
      "500": r("Gagal membuka halaman formulir", { error: "could not open the form" }),
    },
  },
  "POST /api/apply/prefill": {
    responses: {
      "200": r("Stream NDJSON berisi progres AI prefill dan hasil jawaban tiap field", "{\"type\":\"status\",\"label\":\"Preparing prefill...\"}\n{\"type\":\"done\",\"answers\":{\"first_name\":\"Aqshal\"}}", "application/x-ndjson"),
      "400": r("JSON atau parameter company/application tidak valid", { error: "bad json" }),
    },
  },
  "POST /api/apply/fill": {
    responses: {
      "200": r("Field formulir berhasil diisi ke browser (tetap berhenti sebelum submit)", {
        ok: true,
        filled: 8,
        skipped: 1,
        issues: [],
        handedOff: true,
        cvAttached: true,
      }),
      "400": r("sessionId wajib atau format company/application salah", { error: "sessionId required" }),
      "500": r("Gagal mengisi formulir di browser", { error: "fill failed" }),
    },
  },
  "POST /api/apply/drive": {
    exampleBody: { token: "", sessionId: "sess_abc123", answers: [], company: "Acme", application: "12" },
    responses: {
      "200": r("Stream NDJSON progres pengisian formulir berurutan (multi-step)", "{\"type\":\"step\",\"field\":\"email\",\"ok\":true}\n{\"type\":\"done\",\"filled\":5}", "application/x-ndjson"),
      "400": r("JSON tidak valid atau answers bukan array", { error: "answers must be an array" }),
      "404": r("Sesi apply tidak ditemukan atau sudah kedaluwarsa", {
        error: "apply session not found (it may have expired)",
      }),
      "500": r("Terjadi kesalahan saat menjalankan driver browser", { error: "drive failed" }),
    },
  },
  "POST /api/apply/close": {
    exampleBody: { token: "", sessionId: "sess_abc123" },
    responses: {
      "200": r("Sesi browser apply berhasil ditutup", { ok: true }),
      "400": r("JSON tidak valid", { ok: false }),
    },
  },
  "GET /api/company-history": {
    responses: {
      "200": r("Riwayat interaksi & lamaran perusahaan dari skrip company-history", {
        available: true,
        reason: null,
        card: { company: "Acme", totalApplications: 2, latestStatus: "Evaluated", history: [] },
      }),
    },
  },
  "GET /api/patterns": {
    responses: {
      "200": r("Analisis pola penolakan/keberhasilan antar-lamaran", {
        available: true,
        patterns: { totalEvaluated: 24, topGaps: ["Kubernetes"], conversionRate: 0.25 },
      }),
    },
  },
  "GET /api/quiet-companies": {
    responses: {
      "200": r("Daftar perusahaan yang sudah lama tidak merespons setelah dilamar", {
        available: true,
        reason: null,
        data: { companies: [{ company: "Acme", daysSilent: 21, appNum: 8 }] },
      }),
    },
  },
  "GET /api/report/shape": {
    responses: {
      "200": r("Informasi runtime, status setup, dan ringkasan jumlah file/data workspace", {
        runtime: { node: "v22.13.0", platform: "linux", arch: "x64" },
        setup: { phase: "ready", missing: [], hasCv: true, hasData: true },
        data: {
          inbox: { candidates: 5, parsed: 5 },
          tracker: { candidates: 20, parsed: 20 },
          reports: 18,
          pdfs: 12,
        },
      }),
    },
  },
  "POST /api/role-change-radar": {
    responses: {
      "200": r("Hasil pemeriksaan perubahan deskripsi lowongan", {
        changed: false,
        checkedAt: "2026-12-15T12:00:00.000Z",
        diffSummary: "No material changes detected.",
      }),
      "400": r("ID lamaran tidak valid atau gagal memeriksa", { error: "Invalid application" }),
      "404": r("Lamaran tidak ditemukan", { error: "Application not found" }),
      "413": r("Deskripsi pekerjaan terlalu besar (>250 KB)", { error: "Description too large" }),
          "503": r("Layanan pemeriksaan lowongan sementara tidak tersedia", { error: "Service unavailable" }),
    },
  },
  "GET /api/prep-progress": {
    responses: {
      "200": r("Status checklist persiapan interview", {
        ticks: { "12:system-design": true },
        tasks: { "12": ["Review distributed caching"] },
      }),
      "500": r("Gagal membaca data/prep-progress.json", { error: "Could not read prep progress" }),
    },
  },
  "PUT /api/prep-progress": {
    responses: {
      "200": r("Checklist persiapan interview berhasil disimpan", { ok: true }),
      "400": r("Payload bukan objek JSON atau teks tugas terlalu panjang", { error: "Expected a JSON object." }),
      "500": r("Gagal menulis data/prep-progress.json", { error: "Could not write data/prep-progress.json." }),
    },
  },
  "POST /api/inbox/skip": {
    responses: {
      "200": r("Status skip item inbox berhasil diperbarui", {
        ok: true,
        done: true,
        matched: 1,
        changed: 1,
      }),
      "400": r("JSON tidak valid, URL bukan http(s), atau done bukan boolean", {
        error: "url must be an http(s) posting URL",
        code: "invalid-url",
      }),
      "404": r("pipeline.md atau baris URL tidak ditemukan", {
        error: "no pipeline row for that URL",
        code: "unmatched",
      }),
      "409": r("pipeline.md sedang dikunci oleh proses lain", {
        error: "The pipeline is being written right now (CLI or another tab). Try again.",
        code: "busy",
      }),
      "503": r("Skrip core pipeline-lock tidak tersedia", {
        error: "inbox skip needs the career-ops scripts; this root has data only",
        code: "core-script-missing",
      }),
          "500": r("Gagal memperbarui status skip di pipeline", { error: "Internal server error" }),
    },
  },

  // =========================================================================
  // CV & PDF
  // =========================================================================
  "GET /api/cv": {
    responses: {
      "200": r("Isi file master CV (cv.md)", { content: "# John Doe\n\n## Experience\n...", exists: true }),
      "500": r("Gagal membaca cv.md", { error: "Couldn't read cv.md." }),
    },
  },
  "POST /api/cv": {
    responses: {
      "200": r("cv.md berhasil disimpan", { ok: true, backedUp: true }),
      "400": r("JSON tidak valid atau konten tidak lolos validasi", { error: "bad json" }),
      "500": r("Gagal menulis cv.md", { error: "write failed" }),
    },
  },
  "POST /api/cv/ingest": {
    exampleBody: { token: "", text: "# John Doe\nSenior Backend Engineer...", cliId: "direct-api" },
    responses: {
      "200": r("Stream teks progres konversi CV mentah menjadi cv.md terstruktur", "Reading your CV...\n<<cv:start>>\n# John Doe...\n<<cv:end>>", "text/plain; charset=utf-8"),
      "400": r("Teks/file CV kosong, format tidak didukung, atau tidak terbaca", { error: "empty cv text" }),
      "404": r("CLI yang dipilih tidak ditemukan dan API key belum dikonfigurasi", { error: "CLI not found" }),
      "413": r("Ukuran file (>10 MB) atau panjang teks CV melebihi batas", {
        error: "That file is too large. Choose a CV under 10 MB.",
      }),
      "500": r("Gagal menjalankan AI / CLI ingest", { error: "failed to start the CLI" }),
    },
  },
  "GET /api/cv-pdf": {
    responses: {
      "200": r("Binary stream PDF CV", "%PDF-1.4 ... (binary PDF application/pdf)", "application/pdf"),
      "400": r("Parameter query tidak valid", { error: "company or application required" }),
      "404": r("File PDF tailored CV tidak ditemukan", { error: "no tailored CV found for this offer" }),
      "500": r("Gagal membaca file PDF", { error: "could not read the PDF" }),
    },
  },
  "GET /api/cover-pdf": {
    responses: {
      "200": r("Binary stream PDF cover letter", "%PDF-1.4 ... (binary PDF application/pdf)", "application/pdf"),
      "400": r("Parameter company atau application wajib diisi", "company required", "text/plain"),
      "404": r("File PDF cover letter tidak ditemukan", "no tailored cover letter found for this offer", "text/plain"),
      "500": r("Gagal membaca file PDF", "could not read the PDF", "text/plain"),
    },
  },
  "POST /api/cv-reveal": {
    parameters: [
      { name: "company", in: "query", required: false, description: "Slug atau nama perusahaan", example: "acme", schema: { type: "string" } },
      { name: "application", in: "query", required: false, description: "Nomor lamaran (#)", example: "12", schema: { type: "string" } },
    ],
    responses: {
      "200": r("Lokasi file PDF CV di folder output berhasil ditemukan", { ok: true, path: "output/acme-cv.pdf" }),
      "400": r("Parameter company/application tidak valid", { error: "company required" }),
      "404": r("File PDF CV belum tersedia", { error: "CV PDF not found" }),
    },
  },
  "GET /api/cv-page-budget": {
    summary: "Get CV max pages budget",
    description: "Mengambil batas halaman maksimal PDF CV (default global dari Master Settings, batas min/max, dan override user di config/profile.yml).",
    responses: {
      "200": r("Konfigurasi batas halaman CV", { default: 2, min: 1, max: 20, override: 2 }),
    },
  },
  "POST /api/cv-page-budget": {
    summary: "Update CV max pages budget",
    description: "Menyimpan atau menghapus override cv.max_pages (1-20 atau null) di config/profile.yml milik user.",
    exampleBody: { token: "", max_pages: 2 },
    responses: {
      "200": r("Batas halaman CV berhasil disimpan", { ok: true, override: 2 }),
      "400": r("max_pages tidak ada atau bukan integer 1-20", {
        error: "max_pages must be an integer between 1 and 20",
      }),
      "409": r("config/profile.yml ada tetapi bukan YAML mapping yang valid", {
        error: "config/profile.yml exists but is not valid YAML. Refusing to overwrite it.",
      }),
      "500": r("Gagal membaca profile.example.yml atau menulis profile.yml", { error: "write failed" }),
    },
  },
  "GET /api/cv-studio/{n}": {
    responses: {
      "200": r("Data editor CV Studio untuk laporan #n (dokumen terstruktur, edit tersimpan, dan status PDF)", {
        ok: true,
        reportNum: "12",
        doc: { sourceHash: "sha256_abc", sections: [], bullets: [] },
        edits: {},
        pdfExists: true,
      }),
      "400": r("Folder data belum tersedia", { error: "data folder missing" }),
      "404": r("Laporan atau data CV Studio tidak ditemukan", { error: "no-report" }),
    },
  },
  "PUT /api/cv-studio/{n}": {
    responses: {
      "200": r("Draft edit CV Studio berhasil disimpan", { ok: true }),
      "400": r("JSON atau format edits tidak valid", { error: "edits required" }),
      "404": r("Laporan tidak ditemukan", { error: "no-report" }),
      "409": r("sourceHash sudah usang (stale)", { error: "stale" }),
    },
  },
  "POST /api/cv-studio/{n}": {
    exampleBody: { token: "", op: "save", edits: {}, tab: "tab-1", rev: 1 },
    responses: {
      "200": r("Render PDF baru selesai (op=save), restore PDF penuh, atau keyword match (op=keywords)", {
        ok: true,
        pdfPath: "output/acme-cv.pdf",
        pages: 2,
      }),
      "400": r("Operasi (op) tidak dikenal atau edits/text tidak valid", { error: "unknown op" }),
      "404": r("Laporan tidak ditemukan", { error: "no-report" }),
      "409": r("Proses simpan sedang berjalan (busy) atau sourceHash stale", { error: "busy" }),
      "422": r("Gagal menyusun atau merender PDF CV", { error: "PDF generation failed" }),
    },
  },
  "POST /api/cv-studio/{n}/rewrite": {
    responses: {
      "200": r("Bullet CV berhasil ditulis ulang oleh AI beserta keyword yang cocok", {
        text: "Led migration of 12 microservices to Node.js 22, reducing p95 latency by 35%.",
        keywords: ["Node.js", "microservices"],
        warning: null,
      }),
      "400": r("bulletId, instruction, atau cliId tidak diisi", {
        error: "bulletId, instruction and cliId required",
      }),
      "404": r("Laporan atau bulletId tidak ditemukan", { error: "unknown bullet" }),
      "422": r("AI tidak menghasilkan jawaban atau mengandung klaim yang tidak ada di cv.md", {
        error: "Unsupported claims found: Kubernetes.",
        claims: ["Kubernetes"],
      }),
      "502": r("Runner CLI/AI gagal dieksekusi", { error: "AI runner failed" }),
    },
  },
  "POST /api/pdf-ready": {
    responses: {
      "200": r("Status PDF siap di tracker berhasil ditandai", { ok: true, report: "12" }),
      "400": r("Format JSON atau nomor report tidak valid", { error: "report must be a report number" }),
      "500": r("Gagal menandai PDF siap", { error: "could not mark the PDF ready" }),
    },
  },
  "GET /api/keyword-match": {
    responses: {
      "200": r("Hasil pencocokan keyword JD terhadap CV dan laporan evaluasi", {
        available: true,
        reason: null,
        result: { score: 82, matched: ["TypeScript", "MySQL"], missing: ["GraphQL"] },
      }),
    },
  },
  "GET /api/documents": {
    parameters: [
      { name: "id", in: "query", required: false, description: "ID dokumen spesifik (opsional; kosongkan untuk daftar semua dokumen)", example: "", schema: { type: "string" } },
    ],
    responses: {
      "200": r("Daftar dokumen/PDF CV & cover letter terindeks di workspace", {
        documents: [{ id: "12", company: "Acme", cvPdf: "output/acme-cv.pdf", coverPdf: "output/acme-cover.pdf" }],
      }),
    },
  },
  "GET /api/output": {
    parameters: [
      { name: "file", in: "query", required: false, description: "Nama file di folder output/ untuk diunduh/ditampilkan (opsional)", example: "", schema: { type: "string" } },
    ],
    responses: {
      "200": r("Daftar file di folder output/ (jika tanpa ?file) atau binary file (jika ?file diisi)", {
        files: [{ name: "acme-cv.pdf", size: 84210, mtime: "2026-12-15T10:00:00.000Z" }],
        unreadable: 0,
      }),
      "403": r("Akses path di luar folder output ditolak", "forbidden", "text/plain"),
      "404": r("File tidak ditemukan", "not found", "text/plain"),
      "415": r("Tipe file tidak didukung", "unsupported", "text/plain"),
    },
  },
  "GET /api/page-format": {
    responses: {
      "200": r("Daftar format ukuran halaman PDF dan override user", {
        formats: ["letter", "a4"],
        default: "a4",
        override: "a4",
      }),
    },
  },
  "POST /api/page-format": {
    responses: {
      "200": r("Format halaman PDF berhasil disimpan ke config/profile.yml", { ok: true, override: "a4" }),
      "400": r("Format JSON salah atau page_format bukan letter/a4", {
        error: "page_format must be one of: letter, a4",
      }),
      "409": r("config/profile.yml tidak valid YAML", {
        error: "config/profile.yml exists but is not valid YAML. Refusing to overwrite it.",
      }),
      "500": r("Gagal membaca atau menulis konfigurasi", { error: "write failed" }),
    },
  },
  "POST /api/linkedin-import": {
    exampleBody: { token: "", text: "Job alerts from LinkedIn..." },
    responses: {
      "200": r("Lowongan dari email alert LinkedIn berhasil diimpor ke inbox", {
        ok: true,
        imported: 5,
        skipped: 1,
        message: "Imported 5 LinkedIn jobs.",
      }),
      "400": r("Tidak ada lowongan LinkedIn yang ditemukan pada teks", {
        ok: false,
        imported: 0,
        message: "No LinkedIn jobs found. Open a job alert email, select all, copy, and paste it here.",
      }),
    },
  },

  // =========================================================================
  // EXPLORE & AI
  // =========================================================================
  "POST /api/explore": {
    responses: {
      "200": r("Stream NDJSON progres scanning portal dan daftar lowongan yang ditemukan", "{\"type\":\"status\",\"label\":\"Scanning portals...\"}\n{\"type\":\"done\",\"offers\":[]}", "application/x-ndjson"),
      "400": r("Preset discovery atau sumber portal tidak valid", { error: "Unknown discovery preset." }),
    },
  },
  "POST /api/explore/add": {
    responses: {
      "200": r("Lowongan terpilih berhasil ditambahkan ke inbox pipeline", { added: 3 }),
      "400": r("Request tidak valid", { added: 0, error: "bad request" }),
    },
  },
  "POST /api/explore/ai": {
    exampleBody: { token: "", cliId: "direct-api", query: "Remote Senior Backend Engineer Node.js", autoPersonalize: false },
    responses: {
      "200": r("Stream teks pencarian lowongan berbasis AI dan hasil rekomendasi", "Searching opportunities...", "text/plain; charset=utf-8"),
      "400": r("JSON tidak valid, cliId/query kosong, atau API key belum diset", { error: "query required" }),
      "404": r("CLI tidak ditemukan", { error: "CLI not found" }),
      "500": r("Permintaan AI gagal", { error: "Direct AI request failed" }),
    },
  },
  "POST /api/run": {
    responses: {
      "200": r("Stream NDJSON progres evaluasi lowongan (/career-ops) atau pembuatan tailored PDF", "{\"type\":\"status\",\"label\":\"Evaluating...\"}\n{\"type\":\"done\",\"report\":\"15\"}", "application/x-ndjson"),
      "400": r("Input/cliId kosong, URL tidak aman, cv.md belum ada, atau folder data belum siap", {
        error: "input and cliId required",
      }),
      "404": r("CLI yang dipilih tidak ditemukan", { error: "CLI not found" }),
      "422": r("Instruksi evaluasi gagal dimuat", {
        error: "Could not load the selected evaluation instructions. No AI run was started.",
      }),
      "500": r("Gagal menjalankan AI / CLI", { error: "failed to start the CLI" }),
    },
  },
  "POST /api/runs/save": {
    exampleBody: { token: "", id: "run_123", status: "done", verdict: "APPLY", url: "https://example.com/jobs/1" },
    responses: {
      "200": r("Hasil run worker berhasil disimpan ke log/riwayat", { ok: true }),
      "400": r("JSON salah, id wajib, status bukan done/gated, atau verdict tidak valid", { error: "id required" }),
      "500": r("Gagal membuat folder atau menulis file run", { error: "write failed" }),
    },
  },
  "GET /api/assistant": {
    responses: {
      "200": r("Status ketersediaan Direct AI untuk Assistant", {
        directAiLabel: "Google Gemini (gemini-2.5-flash)",
        hasApiKey: true,
      }),
    },
  },
  "POST /api/assistant": {
    responses: {
      "200": r("Stream teks respons Assistant AI", "Berikut analisisnya...", "text/plain; charset=utf-8"),
      "400": r("JSON tidak valid, message kosong, atau riwayat chat tidak valid", { error: "message required" }),
      "404": r("CLI tidak tersedia", { error: "CLI not found" }),
      "500": r("Gagal menjalankan Assistant AI", { error: "failed to start the CLI" }),
    },
  },
  "GET /api/assistant/chats": {
    parameters: [
      { name: "id", in: "query", required: false, description: "ID percakapan (kosongkan untuk daftar semua percakapan)", example: "", schema: { type: "string" } },
    ],
    responses: {
      "200": r("Daftar percakapan Assistant atau detail 1 percakapan (jika ?id diisi)", {
        chats: [{ id: "chat_1", title: "Review CV", updatedAt: "2026-12-15T10:00:00.000Z" }],
      }),
      "404": r("Percakapan tidak ditemukan (jika ?id tidak ada)", { error: "Conversation not found" }),
    },
  },
  "PUT /api/assistant/chats": {
    exampleBody: { token: "", id: "chat_1", title: "Review CV", messages: [{ role: "user", content: "Halo" }] },
    responses: {
      "200": r("Percakapan berhasil disimpan", { id: "chat_1", revision: 2, title: "Review CV", messages: [] }),
    },
  },
  "DELETE /api/assistant/chats": {
    parameters: [
      { name: "id", in: "query", required: true, description: "ID percakapan yang akan dihapus", example: "chat_1", schema: { type: "string" } },
      { name: "revision", in: "query", required: false, description: "Nomor revisi percakapan", example: "1", schema: { type: "integer" } },
    ],
    responses: {
      "200": r("Percakapan berhasil dihapus", { ok: true }),
    },
  },
  "GET /api/memory": {
    responses: {
      "200": r("Isi file memory AI milik user (interview-prep/memory.md)", {
        memory: "## Candidate Preferences\n- Prefers remote backend roles...",
      }),
    },
  },
  "POST /api/memory": {
    responses: {
      "200": r("Fakta baru berhasil ditambahkan (atau dideduplikasi) ke memory AI", { ok: true, deduped: false }),
      "400": r("JSON tidak valid atau fact kosong", { error: "fact required" }),
      "500": r("Gagal menyimpan memory", { error: "write failed" }),
    },
  },
  "GET /api/ai-usage": {
    responses: {
      "200": r("Riwayat penggunaan token AI per user dan saldo kredit OpenRouter (jika ada)", {
        usage: { totalTokens: 45200, inputTokens: 30000, outputTokens: 15200, totalUsd: 0.0136, totalIdr: 221, requests: 18, lastProvider: "gemini", lastModel: "gemini-2.5-flash", updatedAt: "2026-12-15T10:00:00.000Z", byModel: [{ provider: "gemini", model: "gemini-2.5-flash", totalTokens: 45200, inputTokens: 30000, outputTokens: 15200, totalUsd: 0.0136, totalIdr: 221, requests: 18, costSource: "estimated", updatedAt: "2026-12-15T10:00:00.000Z" }] },
        openRouterCredits: null,
      }),
    },
  },
  "GET /api/usage": {
    responses: {
      "200": r("Ringkasan penggunaan CLI / sesi AI dan paket aktif", {
        dailyTokens: 12000,
        plan: "pro",
      }),
    },
  },
  "GET /api/upskill": {
    responses: {
      "200": r("Rekomendasi peningkatan skill berdasarkan gap dari laporan evaluasi", {
        available: true,
        reason: null,
        data: { topMissingSkills: [{ skill: "Kubernetes", count: 4 }] },
      }),
    },
  },

  // =========================================================================
  // PORTALS & SCANS
  // =========================================================================
  "GET /api/portals": {
    responses: {
      "200": r("Daftar portal karir, jadwal/watchlist, dan status keberadaan portals.yml", {
        exists: true,
        companies: [{ name: "Acme Corp", careers_url: "https://acme.com/careers", active: true }],
        roles: ["Senior Backend Engineer"],
      }),
      "409": r("Konfigurasi portals.yml milik user tidak valid", { error: "Invalid portals.yml" }),
    },
  },
  "POST /api/portals": {
    responses: {
      "200": r("Portal karir berhasil ditambah, diubah, dihapus, atau di-toggle", {
        ok: true,
        companies: [{ name: "Acme Corp", careers_url: "https://acme.com/careers", active: true }],
      }),
      "400": r("Nama perusahaan atau URL careers http/https tidak valid", {
        error: "Company name is required",
      }),
      "404": r("Perusahaan tidak ditemukan (saat edit/delete)", { error: "Company not found" }),
      "409": r("portals.yml rusak/konflik", { error: "Invalid portals.yml" }),
    },
  },
  "POST /api/portals/scan": {
    exampleBody: { token: "", focus: "Remote Backend Go/Node.js startups" },
    responses: {
      "200": r("Portal karir baru berhasil ditemukan dan diverifikasi oleh AI", {
        ok: true,
        today: "2026-12-15",
        addedCount: 2,
        addedPortals: [{ name: "Linear", careers_url: "https://linear.app/careers" }],
        rejectedPortals: [],
        companies: [],
        aiSummary: "Found 2 active engineering portals.",
        usage: { totalTokens: 1850 },
      }),
      "400": r("Filter lokasi/role/fokus kosong atau API key AI belum diset", {
        error: "Isi minimal salah satu filter Lokasi yang Dikunci (Allow) atau Filter Role (Positive), atau tulis fokus pencarian terlebih dahulu.",
      }),
      "500": r("AI portal scan gagal", { error: "AI portal scan failed" }),
    },
  },
  "GET /api/portals/verify": {
    responses: {
      "200": r("Status verifikasi HTTP untuk seluruh portal di portals.yml", {
        available: true,
        configured: true,
        companies: [{ name: "Acme Corp", status: "ok", detail: "HTTP 200 (142ms)" }],
      }),
    },
  },
  "GET /api/scheduled-jobs": {
    responses: {
      "200": r("Daftar jadwal scan lowongan otomatis", {
        jobs: [
          {
            id: "job_1",
            name: "Daily Backend Scan",
            cron: "0 8 * * *",
            enabled: true,
            status: "idle",
            lastRunAt: "2026-12-15T08:00:00.000Z",
          },
        ],
      }),
      "500": r("Gagal membaca daftar scheduled jobs", { error: "Could not read scheduled jobs." }),
    },
  },
  "POST /api/scheduled-jobs": {
    responses: {
      "201": r("Jadwal scan baru berhasil dibuat", {
        id: "job_new",
        name: "Daily Backend Scan",
        cron: "0 8 * * *",
        enabled: true,
      }),
      "400": r("Input jadwal atau ekspresi cron tidak valid", { error: "Invalid schedule input" }),
      "409": r("File jadwal sedang dikunci proses lain", { error: "Scheduled jobs are busy; try again." }),
    },
  },
  "PATCH /api/scheduled-jobs/{id}": {
    exampleBody: { token: "", enabled: false, cron: "0 9 * * *" },
    responses: {
      "200": r("Jadwal scan berhasil diperbarui", { id: "job_1", name: "Daily Backend Scan", enabled: false }),
      "400": r("Data pembaruan tidak valid", { error: "Invalid update" }),
      "404": r("Jadwal tidak ditemukan", { error: "Not found" }),
      "409": r("File jadwal sedang sibuk", { error: "Scheduled jobs are busy; try again." }),
    },
  },
  "DELETE /api/scheduled-jobs/{id}": {
    responses: {
      "200": r("Jadwal scan berhasil dihapus", { id: "job_1", status: "deleted" }),
      "404": r("Jadwal tidak ditemukan", { error: "Not found" }),
      "409": r("File jadwal sedang sibuk", { error: "Scheduled jobs are busy; try again." }),
    },
  },
  "POST /api/scheduled-jobs/{id}/run": {
    responses: {
      "200": r("Jadwal scan selesai dijalankan secara manual", {
        success: true,
        rolesFound: 4,
        summary: "Found 4 matching roles.",
      }),
      "400": r("ID jadwal tidak valid", { error: "Invalid scheduled job identifier." }),
      "404": r("Jadwal atau runner tidak ditemukan", { error: "Scheduled job not found" }),
      "500": r("Scan mengembalikan hasil tidak valid", { error: "Scheduled scan returned an invalid result." }),
      "504": r("Eksekusi scan timeout", { error: "Scheduled scan timed out." }),
    },
  },
  "GET /api/scheduler": {
    responses: {
      "200": r("Status daemon scheduler lokal", { running: true, pid: 12345, mode: "external" }),
    },
  },
  "POST /api/scheduler": {
    responses: {
      "202": r("Runner scheduler lokal diterima dan dijalankan", { accepted: true }),
      "404": r("Runner scheduler tidak terpasang", { error: "Scheduled job runner is not installed." }),
      "500": r("Gagal menjalankan runner scheduler", { error: "Could not start the local scheduled-job runner." }),
    },
  },
  "GET /api/scheduled-jobs/queue": {
    responses: {
      "200": r("Daftar antrean MySQL queue dan riwayat eksekusi worker", {
        enabled: true,
        queue: [
          {
            id: "q_1",
            job_id: "job_1",
            username: "admin",
            status: "completed",
            created_at: "2026-12-15T10:00:00.000Z",
          },
        ],
        runs: [],
      }),
    },
  },
  "POST /api/scheduled-jobs/queue": {
    exampleBody: { token: "", action: "enqueue", jobId: "job_1", queueId: "" },
    responses: {
      "200": r("Job berhasil diantrekan, di-retry, atau dibatalkan", { ok: true, queueId: "q_new123" }),
      "400": r("MySQL tidak aktif, JSON tidak valid, atau aksi tidak dikenal", { error: "MySQL tidak aktif." }),
      "404": r("Scheduled job atau item queue tidak ditemukan", { error: "Scheduled job tidak ditemukan." }),
    },
  },

  // =========================================================================
  // TEMPLATES & FILES
  // =========================================================================
  "GET /api/templates": {
    parameters: [
      { name: "kind", in: "query", required: false, description: "Jenis template: cv atau cover", example: "cv", schema: { type: "string", default: "cv" } },
    ],
    responses: {
      "200": r("Daftar template CV atau cover letter beserta template default aktif", {
        kind: "cv",
        defaultName: "standard",
        templates: [{ name: "standard", isBuiltIn: true, isDefault: true }],
      }),
      "400": r("Parameter kind harus cv atau cover", { error: "kind must be cv or cover" }),
          "500": r("Gagal membaca daftar template", { error: "Internal server error" }),
    },
  },
  "GET /api/templates/file": {
    responses: {
      "200": r("Isi HTML mentah template beserta versi revisinya", {
        name: "standard",
        kind: "cv",
        text: "<!doctype html><html>...</html>",
        version: "v1_abc",
        isBuiltIn: true,
      }),
      "400": r("Parameter kind harus cv atau cover", { error: "kind must be cv or cover" }),
      "404": r("Template tidak ditemukan", { error: "unknown template" }),
    },
  },
  "PUT /api/templates/file": {
    responses: {
      "200": r("Perubahan HTML template berhasil disimpan", { ok: true, version: "v2_def" }),
      "400": r("JSON tidak valid atau kind bukan cv/cover", { error: "kind must be cv or cover" }),
      "409": r("Versi template berubah di tab lain", { error: "Template changed in another tab" }),
    },
  },
  "POST /api/templates/default": {
    responses: {
      "200": r("Template default berhasil disetel ke config/profile.yml", { ok: true, defaultName: "modern" }),
      "400": r("JSON salah atau kind bukan cv/cover", { error: "kind must be cv or cover" }),
      "409": r("config/profile.yml belum ada atau gagal ditulis", {
        error: "There is no config/profile.yml yet. Finish setup first, then choose a template.",
      }),
      "422": r("Template tidak ditemukan", { error: "unknown template" }),
          "500": r("Gagal menyimpan template default", { error: "Internal server error" }),
    },
  },
  "POST /api/templates/duplicate": {
    responses: {
      "200": r("Template berhasil diduplikasi", { ok: true, name: "modern-copy", kind: "cv" }),
      "400": r("Nama template baru tidak valid atau sudah dipakai", { error: "invalid template name" }),
    },
  },
  "POST /api/templates/rename": {
    responses: {
      "200": r("Template berhasil diganti namanya", { ok: true, name: "modern-v2", wasDefault: true }),
      "400": r("Nama template asal/tujuan tidak valid", { error: "invalid template name" }),
    },
  },
  "POST /api/templates/delete": {
    responses: {
      "200": r("Template berhasil dihapus", { ok: true }),
      "400": r("Template bawaan sistem tidak bisa dihapus atau nama tidak valid", {
        error: "cannot delete built-in template",
      }),
    },
  },
  "GET /api/templates/preview": {
    responses: {
      "200": r("Dokumen HTML preview template CV/cover letter yang sudah dirender", "<!doctype html><html><body>...</body></html>", "text/html"),
      "400": r("Parameter kind harus cv atau cover", { error: "kind must be cv or cover" }),
      "404": r("Template tidak ditemukan", { error: "unknown template" }),
      "500": r("Gagal merender preview", { error: "could not render the preview" }),
    },
  },
  "POST /api/templates/preview": {
    summary: "Render live HTML template preview",
    description: "Merender preview HTML langsung dari teks HTML mentah yang sedang diedit di Template Editor tanpa harus menyimpannya terlebih dahulu.",
    exampleBody: { token: "", kind: "cv", text: "<!doctype html><html><body>{{name}}</body></html>" },
    responses: {
      "200": r("HTML preview hasil render dibungkus properti html", {
        html: "<!doctype html><html><body>John Doe</body></html>",
      }),
      "400": r("JSON tidak valid, kind bukan cv/cover, atau template HTML kosong", {
        error: "Template HTML cannot be empty.",
      }),
      "422": r("Sintaks/struktur HTML gagal dirender", { error: "could not render the preview" }),
    },
  },
  "GET /api/fm": {
    responses: {
      "200": r("Daftar isi direktori (action=list), isi teks file (action=read), atau download binary (action=download)", {
        path: "reports",
        entries: [{ name: "012-acme.md", isDir: false, size: 4210, mtime: "2026-12-15T10:00:00.000Z" }],
      }),
      "400": r("Path tidak valid (traversal) atau action tidak dikenal", { error: "Path tidak valid." }),
      "404": r("Direktori atau file tidak ditemukan", { error: "File tidak ditemukan." }),
      "413": r("File melebihi 2 MB untuk preview teks", { error: "File terlalu besar untuk preview (>2MB)." }),
    },
  },
  "POST /api/fm": {
    responses: {
      "200": r("Operasi file manager berhasil (upload multipart atau JSON action: create/save/mkdir/delete)", {
        ok: true,
        path: "notes/todo.md",
      }),
      "400": r("Path, format JSON, atau action tidak valid", { error: "Path tidak valid." }),
      "403": r("Tidak memiliki izin granular files.manager.create / update / delete", {
        error: "Izin files.manager.create diperlukan.",
      }),
      "404": r("Target file/folder tidak ditemukan saat delete", { error: "Target tidak ditemukan." }),
      "409": r("File sudah ada (action=create)", { error: "File sudah ada." }),
      "413": r("Ukuran file upload melebihi 50 MB", { error: "Ukuran file maksimal 50MB." }),
    },
  },
  "GET /api/logo": {
    responses: {
      "200": r("Binary gambar PNG logo perusahaan", "<Binary PNG image: image/png>", "image/png"),
      "400": r("Domain/company tidak valid atau parameter tidak diisi", "need domain or company", "text/plain"),
      "404": r("Logo perusahaan tidak ditemukan", "no logo", "text/plain"),
    },
  },

  // =========================================================================
  // SETUP & SYSTEM
  // =========================================================================
  "GET /api/personalization": {
    responses: {
      "200": r("Status personalisasi profil, template, bahasa, dan kesiapan setup", {
        configured: true,
        sections: ["candidate", "preferences", "cv"],
        profile: { name: "John Doe", target_roles: ["Backend Engineer"] },
      }),
      "409": r("config/profile.yml tidak bisa diparse", { error: "Profile parse error", code: "PARSE_ERROR" }),
    },
  },
  "POST /api/personalization": {
    responses: {
      "200": r("Pengaturan personalisasi berhasil disimpan (atau preview jika dryRun=true)", {
        ok: true,
        sections: ["candidate", "preferences"],
        labels: ["Candidate Profile", "Job Preferences"],
      }),
      "400": r("JSON tidak valid atau tidak ada field yang diubah", { error: "nothing to write" }),
    },
  },
  "POST /api/profile": {
    responses: {
      "200": r("Profil kandidat di config/profile.yml berhasil disimpan", { ok: true, seeded: false }),
      "400": r("JSON tidak valid atau tidak ada field valid untuk ditulis", { error: "nothing to write" }),
      "409": r("config/profile.yml rusak dan ditolak untuk ditimpa", {
        error: "config/profile.yml exists but is not valid YAML - refusing to overwrite it.",
      }),
          "500": r("Gagal menulis config/profile.yml", { error: "Internal server error" }),
    },
  },
  "GET /api/setup/apikeys": {
    responses: {
      "200": r("Status terkonfigurasi & nilai masked API key AI pribadi serta provider/model aktif", {
        keys: {
          GEMINI_API_KEY: { configured: true, masked: "AIza...89xy" },
          OPENAI_API_KEY: { configured: false, masked: "" },
        },
        providerLabels: {
          gemini: { name: "Google Gemini", custom: false, status: "active" },
        },
        aiProvider: "gemini",
        aiModel: "gemini-2.5-flash",
      }),
    },
  },
  "POST /api/setup/apikeys": {
    responses: {
      "200": r("API key AI pribadi dan default provider/model user berhasil disimpan", { ok: true }),
      "400": r("Format JSON salah atau dijalankan di luar mode multi-user", {
        error: "API key per-user membutuhkan mode multi-user.",
      }),
    },
  },
  "GET /api/providers": {
    responses: {
      "200": r("Daftar provider AI global (admin), pribadi, dan gabungan efektif", {
        adminProviders: [{ id: "gemini", name: "Google Gemini", isBuiltIn: true, status: "active" }],
        personalProviders: [],
        effectiveProviders: [{ id: "gemini", name: "Google Gemini", isBuiltIn: true, status: "active" }],
      }),
    },
  },
  "POST /api/providers": {
    exampleBody: {
      token: "",
      id: "my-ollama",
      name: "My Ollama",
      baseUrl: "http://localhost:11434/v1",
      apiFormat: "openai",
    },
    responses: {
      "200": r("Provider AI pribadi berhasil ditambahkan atau diperbarui", {
        ok: true,
        personalProviders: [{ id: "my-ollama", name: "My Ollama", baseUrl: "http://localhost:11434/v1" }],
        effectiveProviders: [],
      }),
      "400": r("Mode single-user, JSON salah, atau ID/Base URL kosong", {
        error: "ID/Nama dan Base URL provider wajib diisi.",
      }),
    },
  },
  "DELETE /api/providers": {
    parameters: [
      { name: "id", in: "query", required: true, description: "ID provider AI pribadi yang akan dihapus", example: "my-ollama", schema: { type: "string" } },
    ],
    responses: {
      "200": r("Provider AI pribadi berhasil dihapus", {
        ok: true,
        personalProviders: [],
        effectiveProviders: [],
      }),
      "400": r("Parameter id kosong atau dijalankan di mode single-user", { error: "Parameter id wajib diisi." }),
    },
  },
  "GET /api/models": {
    parameters: [
      { name: "refresh", in: "query", required: false, description: "Set 1 untuk memaksa deteksi ulang katalog model dari provider", example: "1", schema: { type: "string" } },
    ],
    responses: {
      "200": r("Katalog model AI aktif, provider yang terkonfigurasi, dan model kustom user", {
        defaultProvider: "gemini",
        defaultModel: "gemini-2.5-flash",
        adminDefaultProvider: "gemini",
        adminDefaultModel: "gemini-2.5-flash",
        allowCustomModel: true,
        configuredProviders: ["gemini"],
        providers: [],
        personalModels: [],
        models: [{ provider: "gemini", model: "gemini-2.5-flash", label: "Gemini 2.5 Flash" }],
      }),
    },
  },
  "POST /api/models": {
    exampleBody: { token: "", provider: "openai", model: "gpt-4o-mini", label: "GPT-4o Mini" },
    responses: {
      "200": r("Model AI kustom pribadi berhasil ditambahkan", {
        ok: true,
        personalModels: [{ provider: "openai", model: "gpt-4o-mini", label: "GPT-4o Mini" }],
      }),
      "400": r("Mode single-user, JSON salah, atau provider/model kosong", {
        error: "Provider dan Model ID wajib diisi.",
      }),
    },
  },
  "DELETE /api/models": {
    parameters: [
      { name: "id", in: "query", required: true, description: "ID model kustom pribadi yang akan dihapus", example: "gpt-4o-mini", schema: { type: "string" } },
    ],
    responses: {
      "200": r("Model AI kustom pribadi berhasil dihapus", { ok: true, personalModels: [] }),
      "400": r("Parameter id kosong atau mode single-user", { error: "Parameter id wajib diisi." }),
    },
  },
  "GET /api/clis": {
    responses: {
      "200": r("Daftar AI CLI lokal yang terdeteksi di server dan pilihan terakhir user", {
        clis: [{ id: "claude", name: "Claude Code", available: false }],
        remembered: "direct-api",
      }),
    },
  },
  "GET /api/appearance": {
    responses: {
      "200": r("Pengaturan tampilan UI user (atau null jika belum pernah disimpan)", {
        theme: "system",
        density: "comfortable",
      }),
      "500": r("File config/ui-appearance.json rusak", { error: "ui-appearance.json is damaged" }),
    },
  },
  "PUT /api/appearance": {
    exampleBody: { token: "", theme: "dark", density: "compact" },
    responses: {
      "200": r("Pengaturan tampilan UI berhasil disimpan", { ok: true }),
      "400": r("Payload bukan objek JSON yang valid", {
        error: "Expected a JSON object (and not an oversized one).",
      }),
      "409": r("File ui-appearance.json rusak dan ditolak untuk ditimpa", { error: "ui-appearance.json is damaged" }),
      "413": r("Ukuran payload pengaturan tampilan terlalu besar", { error: "Appearance settings are too large." }),
    },
  },
  "GET /api/stats": {
    responses: {
      "200": r("Statistik pipeline & skor evaluasi lamaran untuk halaman Analytics", {
        available: true,
        stats: { total: 24, applied: 10, interviews: 3, avgScore: 79.4 },
      }),
    },
  },
  "GET /api/whats-new": {
    parameters: [
      { name: "days", in: "query", required: false, description: "Rentang hari ke belakang (1-30)", example: "7", schema: { type: "integer", default: 7 } },
      { name: "limit", in: "query", required: false, description: "Batas jumlah lowongan yang ditampilkan", example: "25", schema: { type: "integer", default: 25 } },
    ],
    responses: {
      "200": r("Daftar lowongan baru dari riwayat scan yang belum dievaluasi", {
        offers: [{ title: "Senior Backend Engineer", company: "Acme", url: "https://acme.com/jobs/1", score: 86 }],
        count: 1,
      }),
      "500": r("Gagal membaca scan history atau kebijakan workplace", {
        error: "scan history could not be read: ...",
        offers: [],
        count: 0,
      }),
    },
  },
  "GET /api/doctor": {
    responses: {
      "200": r("Hasil diagnosa kesiapan setup workspace (cv.md, profile.yml, portals.yml, dll.)", {
        available: true,
        onboardingNeeded: false,
        missing: [],
        unpersonalized: [],
        warnings: [],
      }),
    },
  },
  "GET /api/version": {
    responses: {
      "200": r("Versi aplikasi web, versi core career-ops, channel rilis, dan commit SHA", {
        version: "0.68.0",
        coreVersion: "1.42.0",
        channel: "unofficial",
        sha: "895e495",
      }),
    },
  },
  "GET /api/health": {
    responses: {
      "200": r("Server sehat (MySQL dan U3 berfungsi atau dinonaktifkan secara normal)", {
        ok: true,
        mysql: "ok",
        u3: "disabled",
        timestamp: "2026-12-15T12:00:00.000Z",
      }),
      "503": r("Koneksi MySQL mengalami error", {
        ok: false,
        mysql: "error",
        u3: "ok",
        timestamp: "2026-12-15T12:00:00.000Z",
      }),
    },
  },
};
