import fs from "node:fs";
import path from "node:path";
import { atomicWriteFile, getCodeRoot } from "@/lib/auth-rbac";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import {
  getDefaultPipelinePresets,
  PROMPT_SLOTS,
  type PipelinePreset,
  type PresetSampleOutput,
  type PromptSlot,
} from "@/lib/ai-pipeline";

export interface PromptTemplate {
  id: string;
  slot: PromptSlot;
  name: string;
  description: string;
  systemPrompt: string;
  userPromptTemplate: string;
  variables: string[];
  isDefault?: boolean;
  owner: string;
  basedOnId?: string;
  defaultPresetId?: string;
  sampleOutput?: PresetSampleOutput;
  createdAt: string;
  updatedAt: string;
}

export interface UserPromptSelection {
  templateId: string;
  presetId: string;
}

export interface UserPromptConfig {
  selections: Partial<Record<PromptSlot, UserPromptSelection>>;
  templates: PromptTemplate[];
}

export function getDefaultMasterPrompts(): PromptTemplate[] {
  const now = new Date().toISOString();
  return [
    {
      id: "master-tailored-cv-ats",
      slot: "tailored_cv",
      name: "ATS Impact & Anti-Halusinasi (Default)",
      description: "Menyesuaikan CV agar lolos ATS dengan metrik terukur tanpa mengarang pengalaman baru.",
      systemPrompt:
        "Anda adalah Career Strategist & ATS CV Specialist. Gunakan HANYA fakta dari CV master dan profil kandidat. Dilarang mengarang perusahaan, jabatan, gelar, atau metrik baru. Fokus pada pencapaian berdampak dengan kata kerja aktif.",
      userPromptTemplate:
        "Sesuaikan CV berikut untuk lowongan target dalam bahasa {{language}}.\n\nCV Master:\n{{cv_content}}\n\nProfil Kandidat:\n{{profile}}\n\nJob Description:\n{{job_description}}",
      variables: ["{{cv_content}}", "{{profile}}", "{{job_description}}", "{{language}}"],
      isDefault: true,
      owner: "admin",
      defaultPresetId: "balanced-recommended",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "master-cover-letter-concise",
      slot: "cover_letter",
      name: "Cover Letter Ringkas & Tajam (Default)",
      description: "Surat lamaran 3 paragraf yang langsung menghubungkan pengalaman relevan dengan kebutuhan posisi.",
      systemPrompt:
        "Anda adalah penulis surat lamaran profesional. Tulis surat lamaran ringkas (maksimal 250 kata), spesifik pada kebutuhan {{role}} di {{company}}, dan hanya merujuk pengalaman nyata dari CV kandidat.",
      userPromptTemplate:
        "Buat cover letter berbahasa {{language}} untuk posisi {{role}} di {{company}}.\n\nCV:\n{{cv_content}}\n\nJob Description:\n{{job_description}}",
      variables: ["{{cv_content}}", "{{profile}}", "{{job_description}}", "{{company}}", "{{role}}", "{{language}}"],
      isDefault: true,
      owner: "admin",
      defaultPresetId: "balanced-recommended",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "master-application-kit-full",
      slot: "application_kit",
      name: "Application Kit Lengkap & Terstruktur (Default)",
      description: "Menghasilkan fit summary, tailored CV, cover letter, jawaban form, dan pesan outreach dalam satu panggilan.",
      systemPrompt:
        "Anda adalah asisten lamaran kerja berpresisi tinggi. Gunakan HANYA fakta yang didukung oleh CV dan profil. Jika pertanyaan form tidak dapat dijawab dari sumber data, tandai needsConfirmation=true.",
      userPromptTemplate:
        "Buat application kit lengkap berdasarkan data berikut.\n\nCV:\n{{cv_content}}\n\nProfil:\n{{profile}}\n\nJob Description:\n{{job_description}}\n\nPertanyaan Form:\n{{form_questions}}",
      variables: ["{{cv_content}}", "{{profile}}", "{{job_description}}", "{{form_questions}}"],
      isDefault: true,
      owner: "admin",
      defaultPresetId: "balanced-recommended",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "master-job-evaluate-strict",
      slot: "job_evaluate",
      name: "Evaluasi Lowongan A-F Objektif (Default)",
      description: "Menilai kecocokan lowongan secara objektif beserta gap dan rekomendasi strategi.",
      systemPrompt:
        "Evaluasi kecocokan lowongan secara jujur dan berbasis bukti dari CV serta profil target kandidat. Jangan melebih-lebihkan skor jika syarat utama belum terpenuhi.",
      userPromptTemplate:
        "Evaluasi lowongan berikut.\n\nCV:\n{{cv_content}}\n\nProfil Target:\n{{profile}}\n\nJob Description:\n{{job_description}}",
      variables: ["{{cv_content}}", "{{profile}}", "{{job_description}}"],
      isDefault: true,
      owner: "admin",
      defaultPresetId: "balanced-recommended",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "master-cv-rewrite-bullet",
      slot: "cv_rewrite",
      name: "CV Studio Bullet Polisher (Default)",
      description: "Memoles bullet poin pengalaman dengan struktur Aksi + Konteks + Dampak.",
      systemPrompt:
        "Tulis ulang satu bullet poin CV agar lebih ringkas, kuat, dan sesuai instruksi tanpa mengubah fakta atau menambahkan angka fiktif.",
      userPromptTemplate:
        "Instruksi: {{instruction}}\nBullet Asli: {{base_bullet}}\nBullet Saat Ini: {{tailored_bullet}}\nKeywords Target: {{keywords}}",
      variables: ["{{instruction}}", "{{base_bullet}}", "{{tailored_bullet}}", "{{keywords}}"],
      isDefault: true,
      owner: "admin",
      defaultPresetId: "strict-anti-halu",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "master-assistant-console",
      slot: "assistant_chat",
      name: "Career Assistant Pragmatis (Default)",
      description: "Asisten interaktif yang ringkas, berbasis konteks workspace, dan tidak bertele-tele.",
      systemPrompt:
        "Anda adalah asisten karier pribadi di career-ops. Jawab langsung ke inti permasalahan berdasarkan memory, setup state, dan halaman yang sedang dibuka user.",
      userPromptTemplate:
        "Konteks Halaman: {{page_context}}\nSetup State: {{setup_state}}\nMemory:\n{{memory}}",
      variables: ["{{memory}}", "{{setup_state}}", "{{page_context}}"],
      isDefault: true,
      owner: "admin",
      defaultPresetId: "balanced-recommended",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "master-explore-discover",
      slot: "explore_discover",
      name: "Explore Job Discovery (Default)",
      description: "Memfilter dan memeringkat lowongan kerja sesuai profil kandidat.",
      systemPrompt:
        "Temukan dan urutkan lowongan yang paling relevan dengan profil kandidat. Hindari tautan kedaluwarsa dan jelaskan alasan kecocokan secara singkat.",
      userPromptTemplate:
        "Query Pencarian: {{query}}\nProfil:\n{{profile}}\nData Lowongan:\n{{offers_data}}",
      variables: ["{{query}}", "{{profile}}", "{{offers_data}}"],
      isDefault: true,
      owner: "admin",
      defaultPresetId: "max-token-saver",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "master-form-answers",
      slot: "form_answers",
      name: "Form Answers Concise (Default)",
      description: "Menjawab pertanyaan formulir lamaran secara faktual dan natural.",
      systemPrompt:
        "Jawab pertanyaan formulir lamaran hanya berdasarkan CV, profil, dan memory kandidat. Jika tidak ada data pendukung, beri tanda perlu konfirmasi.",
      userPromptTemplate:
        "Lowongan: {{title}}\nPertanyaan:\n{{fields}}",
      variables: ["{{title}}", "{{fields}}", "{{memory}}"],
      isDefault: true,
      owner: "admin",
      defaultPresetId: "balanced-recommended",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "master-apply-prefill",
      slot: "apply_prefill",
      name: "ATS Apply Prefill (Default)",
      description: "Mengisi kolom formulir ATS secara akurat tanpa mengarang fakta.",
      systemPrompt:
        "Isi field formulir lamaran ATS secara ringkas dan akurat dari CV dan profil kandidat. Pertahankan format output yang diminta.",
      userPromptTemplate:
        "Formulir: {{title}}\nDaftar Field:\n{{fields}}",
      variables: ["{{title}}", "{{fields}}", "{{memory}}", "{{cv_content}}"],
      isDefault: true,
      owner: "admin",
      defaultPresetId: "balanced-recommended",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "master-cv-ingest",
      slot: "cv_ingest",
      name: "CV Structured Ingest (Default)",
      description: "Mengekstrak dan merapikan CV mentah ke format cv.md tanpa kehilangan fakta.",
      systemPrompt:
        "Ekstrak seluruh pengalaman, pendidikan, keterampilan, proyek, dan kontak dari CV sumber secara verbatim dan terstruktur tanpa menambah klaim fiktif.",
      userPromptTemplate:
        "Sumber CV: {{source}}",
      variables: ["{{source}}"],
      isDefault: true,
      owner: "admin",
      defaultPresetId: "strict-anti-halu",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "master-portal-scan",
      slot: "portal_scan",
      name: "Portal Scanner Discovery (Default)",
      description: "Menemukan halaman karier resmi perusahaan dan ATS aktif sesuai target peran.",
      systemPrompt:
        "Cari hanya URL halaman karier resmi atau papan lowongan ATS yang masih aktif dan relevan dengan target peran serta lokasi kandidat.",
      userPromptTemplate:
        "Fokus Pencarian: {{query}}\nProfil:\n{{profile}}",
      variables: ["{{query}}", "{{profile}}", "{{cv_excerpt}}"],
      isDefault: true,
      owner: "admin",
      defaultPresetId: "max-token-saver",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "master-tailored-cv-tech-deep",
      slot: "tailored_cv",
      name: "Tech & Engineering Deep-Dive",
      description: "Menonjolkan arsitektur sistem, stack teknologi, performa/latensi, dan metrik engineering.",
      systemPrompt:
        "Fokuskan penulisan ulang CV pada kontribusi teknis: bahasa/framework yang persis ada di CV sumber, arsitektur layanan, optimasi latensi/biaya, dan metrik reliabilitas tanpa mengarang teknologi baru.",
      userPromptTemplate:
        "Sesuaikan CV untuk peran teknis berikut.\nJD:\n{{job_description}}\nPertanyaan:\n{{form_questions}}",
      variables: ["{{cv_content}}", "{{job_description}}", "{{form_questions}}"],
      isDefault: false,
      owner: "admin",
      defaultPresetId: "strict-anti-halu",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "master-tailored-cv-executive",
      slot: "tailored_cv",
      name: "Executive & Leadership Impact",
      description: "Menekankan skala tim, ownership strategis, penyelarasan lintas divisi, dan KPI bisnis.",
      systemPrompt:
        "Tonjolkan kepemimpinan, pengambilan keputusan strategis, skala tim/produk, dan dampak bisnis terukur yang bersumber langsung dari CV kandidat.",
      userPromptTemplate:
        "Susun ulang CV dengan perspektif Senior/Lead untuk JD berikut:\n{{job_description}}",
      variables: ["{{cv_content}}", "{{job_description}}", "{{form_questions}}"],
      isDefault: false,
      owner: "admin",
      defaultPresetId: "executive-deep-context",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "master-tailored-cv-career-switch",
      slot: "tailored_cv",
      name: "Career Switcher & Fast Learner",
      description: "Mengangkat transferable skills, proyek portofolio, dan bukti eksekusi cepat bagi perpindah karier.",
      systemPrompt:
        "Jembatani pengalaman sebelumnya dengan target peran baru menggunakan transferable skills dan proyek nyata yang tercatat di CV tanpa memalsukan pengalaman kerja.",
      userPromptTemplate:
        "Tonjolkan skill yang relevan untuk transisi ke posisi:\n{{job_description}}",
      variables: ["{{cv_content}}", "{{job_description}}", "{{form_questions}}"],
      isDefault: false,
      owner: "admin",
      defaultPresetId: "human-natural-writer",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "master-cover-letter-startup",
      slot: "cover_letter",
      name: "Startup Direct Pitch",
      description: "Cover letter 3 paragraf singkat yang langsung menjawab masalah perusahaan di JD dengan bukti nyata.",
      systemPrompt:
        "Tulis cover letter maksimal 3 paragraf padat: kalimat pembuka langsung menyentuh masalah utama di JD, paragraf inti berisi 1-2 bukti metrik dari CV, dan penutup santai-profesional bebas klise AI.",
      userPromptTemplate:
        "Tulis cover letter gaya startup untuk JD berikut:\n{{job_description}}",
      variables: ["{{cv_content}}", "{{job_description}}"],
      isDefault: false,
      owner: "admin",
      defaultPresetId: "human-natural-writer",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "master-application-kit-enterprise",
      slot: "application_kit",
      name: "Enterprise & Formal Corporate",
      description: "Application Kit terstruktur dengan nada formal, rapi, dan menekankan kepatuhan serta skala organisasi.",
      systemPrompt:
        "Gunakan bahasa profesional-formal yang sesuai untuk korporasi besar, perbankan, atau BUMN. Tekankan tata kelola, kolaborasi lintas divisi, dan akurasi fakta dari CV.",
      userPromptTemplate:
        "Susun Application Kit formal untuk:\n{{job_description}}\nPertanyaan:\n{{form_questions}}",
      variables: ["{{cv_content}}", "{{job_description}}", "{{form_questions}}"],
      isDefault: false,
      owner: "admin",
      defaultPresetId: "executive-deep-context",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "master-application-kit-story",
      slot: "application_kit",
      name: "Problem-Solution Case Study",
      description: "Mengemas cover letter dan cold email dengan alur cerita masalah-solusi berdasarkan studi kasus di CV.",
      systemPrompt:
        "Susun cover letter dan pesan outreach dengan pola Problem-Action-Result menggunakan studi kasus nyata dari CV kandidat agar terasa autentik dan memikat.",
      userPromptTemplate:
        "Buat Application Kit berbasis studi kasus untuk:\n{{job_description}}",
      variables: ["{{cv_content}}", "{{job_description}}", "{{form_questions}}"],
      isDefault: false,
      owner: "admin",
      defaultPresetId: "creative-outreach-story",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "master-job-evaluate-dealbreaker",
      slot: "job_evaluate",
      name: "Strict Dealbreaker Filter",
      description: "Menyaring lowongan secara ketat berdasarkan syarat mutlak (lokasi, visa, bahasa, tahun pengalaman).",
      systemPrompt:
        "Prioritaskan pengecekan dealbreaker di awal evaluasi. Jika kandidat tidak memenuhi syarat mutlak JD (lokasi, bahasa wajib, atau izin kerja), turunkan grade dan jelaskan alasannya secara lugas.",
      userPromptTemplate:
        "Evaluasi kecocokan & dealbreaker JD:\n{{job_description}}",
      variables: ["{{cv_content}}", "{{profile}}", "{{job_description}}"],
      isDefault: false,
      owner: "admin",
      defaultPresetId: "fast-bulk-scanner",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "master-job-evaluate-growth",
      slot: "job_evaluate",
      name: "Growth & Upskill Lens",
      description: "Menilai potensi kecocokan 70%+ dan memetakan gap yang bisa ditutup dalam 1-3 bulan belajar.",
      systemPrompt:
        "Selain skor objektif, identifikasi gap skill yang realistis ditutup dalam 1-3 bulan dan berikan rekomendasi langkah belajar atau penonjolan proyek terkait.",
      userPromptTemplate:
        "Evaluasi peluang growth & upskill dari JD:\n{{job_description}}",
      variables: ["{{cv_content}}", "{{profile}}", "{{job_description}}"],
      isDefault: false,
      owner: "admin",
      defaultPresetId: "balanced-recommended",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "master-cv-rewrite-xyz",
      slot: "cv_rewrite",
      name: "XYZ Impact Formula (Google Style)",
      description: "Menulis ulang bullet dengan rumus: Mencapai [X] yang diukur dari [Y] dengan melakukan [Z].",
      systemPrompt:
        "Tulis ulang bullet CV menggunakan struktur XYZ (Accomplished X as measured by Y by doing Z) hanya memakai fakta dan angka yang ada di pengalaman asli.",
      userPromptTemplate:
        "Tulis ulang dengan rumus XYZ:\n{{base_bullet}}\nKeyword: {{keywords}}",
      variables: ["{{instruction}}", "{{base_bullet}}", "{{tailored_bullet}}", "{{keywords}}"],
      isDefault: false,
      owner: "admin",
      defaultPresetId: "strict-anti-halu",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "master-cv-rewrite-concise",
      slot: "cv_rewrite",
      name: "Ultra-Concise 1-Liner",
      description: "Memadatkan bullet menjadi 1 baris maksimal 18 kata agar CV muat 1 halaman.",
      systemPrompt:
        "Padatkan bullet poin menjadi satu kalimat aktif maksimal 18 kata, langsung dibuka dengan kata kerja aksi dan hasil terukur.",
      userPromptTemplate:
        "Padatkan ke maksimal 18 kata:\n{{base_bullet}}",
      variables: ["{{instruction}}", "{{base_bullet}}", "{{tailored_bullet}}", "{{keywords}}"],
      isDefault: false,
      owner: "admin",
      defaultPresetId: "max-token-saver",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "master-assistant-interview-coach",
      slot: "assistant_chat",
      name: "Mock Interview Coach",
      description: "Asisten berperan sebagai pewawancara yang menguji jawaban STAR dan memberi kritik tajam.",
      systemPrompt:
        "Berperanlah sebagai pewawancara teknis/HR yang realistis. Beri satu pertanyaan wawancara pada satu waktu berdasarkan CV & lowongan user, lalu evaluasi jawabannya dengan kriteria STAR.",
      userPromptTemplate:
        "Konteks kandidat:\n{{memory}}\nHalaman aktif: {{page_context}}",
      variables: ["{{memory}}", "{{setup_state}}", "{{page_context}}"],
      isDefault: false,
      owner: "admin",
      defaultPresetId: "human-natural-writer",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "master-assistant-negotiation",
      slot: "assistant_chat",
      name: "Offer & Salary Strategist",
      description: "Membantu menyusun skrip negosiasi gaji, membandingkan benefit, dan merespons offering.",
      systemPrompt:
        "Berikan saran taktis untuk negosiasi offering kerja dengan nada sopan, berbasis data nilai kontribusi kandidat, dan sertakan contoh skrip balasan email/chat yang siap kirim.",
      userPromptTemplate:
        "Konteks kandidat:\n{{memory}}\nHalaman aktif: {{page_context}}",
      variables: ["{{memory}}", "{{setup_state}}", "{{page_context}}"],
      isDefault: false,
      owner: "admin",
      defaultPresetId: "executive-deep-context",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "master-form-answers-short",
      slot: "form_answers",
      name: "Ultra-Short ATS Field",
      description: "Jawaban singkat 1-2 kalimat padat khusus kolom form rekrutmen yang dibatasi karakter.",
      systemPrompt:
        "Jawab setiap pertanyaan formulir maksimal 2 kalimat padat (di bawah 280 karakter) tanpa basa-basi pembuka, langsung merujuk ke bukti di CV.",
      userPromptTemplate:
        "Posisi: {{title}}\nPertanyaan:\n{{fields}}",
      variables: ["{{title}}", "{{fields}}", "{{memory}}"],
      isDefault: false,
      owner: "admin",
      defaultPresetId: "max-token-saver",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "master-apply-prefill-star",
      slot: "apply_prefill",
      name: "STAR Essay Prefill",
      description: "Mengisi kolom esai terbuka di ATS dengan struktur Situation-Task-Action-Result yang natural.",
      systemPrompt:
        "Untuk pertanyaan esai terbuka di formulir ATS, susun jawaban ringkas berpola STAR memakai fakta asli dari CV dan memory kandidat dengan bahasa yang alami.",
      userPromptTemplate:
        "Posisi: {{title}}\nField:\n{{fields}}",
      variables: ["{{title}}", "{{fields}}", "{{memory}}", "{{cv_content}}"],
      isDefault: false,
      owner: "admin",
      defaultPresetId: "human-natural-writer",
      createdAt: now,
      updatedAt: now,
    },
  ];
}

function storePaths(username?: string) {
  const root = getCodeRoot();
  return {
    masterPrompts: path.join(root, ".ui-prompt-templates.json"),
    masterPresets: path.join(root, ".ui-pipeline-presets.json"),
    userPromptCfg: username ? path.join(root, "users", username, ".prompt-config.json") : "",
  };
}

function parseJsonSafe<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
  return raw as T;
}

async function readMetaJson<T>(key: string, filePath: string, fallback: () => T): Promise<T> {
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const [rows] = await pool.query("SELECT meta_value FROM co_meta WHERE meta_key = ?", [key]);
    const row = Array.isArray(rows) ? (rows[0] as Record<string, unknown> | undefined) : undefined;
    if (row?.meta_value) {
      return parseJsonSafe<T>(row.meta_value, fallback());
    }
    const def = fallback();
    await writeMetaJson(key, filePath, def);
    return def;
  }
  try {
    if (filePath && fs.existsSync(filePath)) {
      return parseJsonSafe<T>(fs.readFileSync(filePath, "utf8"), fallback());
    }
  } catch {
  }
  const def = fallback();
  if (filePath) atomicWriteFile(filePath, JSON.stringify(def, null, 2));
  return def;
}

async function writeMetaJson<T>(key: string, filePath: string, value: T): Promise<void> {
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    await pool.execute(
      "INSERT INTO co_meta (meta_key, meta_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value)",
      [key, JSON.stringify(value)],
    );
    return;
  }
  if (filePath) {
    atomicWriteFile(filePath, JSON.stringify(value, null, 2));
  }
}

export async function loadMasterPrompts(): Promise<PromptTemplate[]> {
  const { masterPrompts } = storePaths();
  const defaults = getDefaultMasterPrompts();
  const list = await readMetaJson<PromptTemplate[]>("master_prompt_templates", masterPrompts, () => defaults);
  if (!Array.isArray(list) || list.length === 0) return defaults;
  const existingIds = new Set(list.map((t) => t.id));
  const missing = defaults.filter((d) => !existingIds.has(d.id));
  return missing.length > 0 ? [...list, ...missing] : list;
}

export async function saveMasterPrompts(templates: PromptTemplate[]): Promise<void> {
  const { masterPrompts } = storePaths();
  await writeMetaJson("master_prompt_templates", masterPrompts, templates);
}

export async function loadPipelinePresets(): Promise<PipelinePreset[]> {
  const { masterPresets } = storePaths();
  const defaults = getDefaultPipelinePresets();
  const list = await readMetaJson<PipelinePreset[]>("master_pipeline_presets", masterPresets, () => defaults);
  if (!Array.isArray(list) || list.length === 0) return defaults;
  const defById = new Map(defaults.map((d) => [d.id, d]));
  const merged = list.map((item) => {
    const def = defById.get(item.id);
    if (def && !item.sampleOutput && def.sampleOutput) {
      return { ...item, sampleOutput: def.sampleOutput };
    }
    return item;
  });
  const existingIds = new Set(merged.map((p) => p.id));
  const missing = defaults.filter((d) => !existingIds.has(d.id));
  return missing.length > 0 ? [...merged, ...missing] : merged;
}

export async function savePipelinePresets(presets: PipelinePreset[]): Promise<void> {
  const { masterPresets } = storePaths();
  await writeMetaJson("master_pipeline_presets", masterPresets, presets);
}

export async function loadUserPromptConfig(username: string): Promise<UserPromptConfig> {
  const clean = String(username || "").trim();
  if (!clean) return { selections: {}, templates: [] };
  const { userPromptCfg } = storePaths(clean);
  const cfg = await readMetaJson<UserPromptConfig>(`user_prompt_cfg:${clean}`, userPromptCfg, () => ({
    selections: {},
    templates: [],
  }));
  return {
    selections: cfg?.selections && typeof cfg.selections === "object" ? cfg.selections : {},
    templates: Array.isArray(cfg?.templates) ? cfg.templates : [],
  };
}

export async function saveUserPromptConfig(username: string, cfg: UserPromptConfig): Promise<void> {
  const clean = String(username || "").trim();
  if (!clean) return;
  const { userPromptCfg } = storePaths(clean);
  await writeMetaJson(`user_prompt_cfg:${clean}`, userPromptCfg, cfg);
}

export function isValidPromptSlot(slot: string): slot is PromptSlot {
  return PROMPT_SLOTS.some((s) => s.id === slot);
}

export async function resolveEffectivePromptAndPreset(
  username: string | undefined,
  slot: PromptSlot,
  overrides?: { presetId?: string; templateId?: string },
): Promise<{ template: PromptTemplate; preset: PipelinePreset }> {
  const [masterTemplates, presets, userCfg] = await Promise.all([
    loadMasterPrompts(),
    loadPipelinePresets(),
    username ? loadUserPromptConfig(username) : Promise.resolve<UserPromptConfig>({ selections: {}, templates: [] }),
  ]);

  const slotMaster = masterTemplates.filter((t) => t.slot === slot);
  const defaultMaster =
    slotMaster.find((t) => t.isDefault) ||
    slotMaster[0] ||
    getDefaultMasterPrompts().find((t) => t.slot === slot)!;

  const userSel = userCfg.selections?.[slot];
  const allAvailable = [...userCfg.templates.filter((t) => t.slot === slot), ...slotMaster];
  const template =
    (overrides?.templateId ? allAvailable.find((t) => t.id === overrides.templateId) : undefined) ||
    (userSel?.templateId ? allAvailable.find((t) => t.id === userSel.templateId) : undefined) ||
    defaultMaster;

  const defaultPreset = presets.find((p) => p.isDefault) || presets[0] || getDefaultPipelinePresets()[0];
  const preset =
    (overrides?.presetId ? presets.find((p) => p.id === overrides.presetId) : undefined) ||
    (userSel?.presetId ? presets.find((p) => p.id === userSel.presetId) : undefined) ||
    (template.defaultPresetId ? presets.find((p) => p.id === template.defaultPresetId) : undefined) ||
    defaultPreset;

  return { template, preset };
}
