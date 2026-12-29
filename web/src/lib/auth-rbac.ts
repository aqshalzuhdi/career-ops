import fs from "node:fs";
import { ensureTrackerNotesColumn, TRACKER_DEFAULT_HEADER, TRACKER_DEFAULT_SEPARATOR } from "@/lib/tracker-notes-column.mjs";
import path from "node:path";
import crypto from "node:crypto";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import { enqueueMysqlSpool, ensureMysqlSpoolWorker } from "@/lib/mysql-spool";
import { syncUserTextFilesWithMysql } from "@/lib/user-text-sync";
import { syncUserFilesWithU3 } from "@/lib/u3-storage";

export const ALL_PERMISSIONS = [
  "dashboard.today.read",
  "dashboard.analytics.read",
  "intake.explore.read",
  "intake.explore.scan",
  "intake.explore.create",
  "intake.vacancies_insights.read",
  "intake.vacancies_insights.update",
  "intake.scans.read",
  "intake.scans.create",
  "intake.scans.update",
  "intake.scans.delete",
  "intake.scans.run",
  "intake.portals.read",
  "intake.portals.update",
  "intake.portals.scan",
  "portals.vault.read",
  "portals.vault.create",
  "portals.vault.update",
  "portals.vault.delete",
  "portals.vault.execute",
  "intake.workspace.read",
  "intake.workspace.execute",
  "pipeline.tracker.read",
  "pipeline.tracker.create",
  "pipeline.tracker.update",
  "pipeline.tracker.delete",
  "pipeline.followups.read",
  "pipeline.followups.create",
  "pipeline.followups.update",
  "pipeline.followups.delete",
  "pipeline.apply.read",
  "pipeline.apply.execute",
  "docs.cv.read",
  "docs.cv.create",
  "docs.cv.update",
  "docs.cv_studio.read",
  "docs.cv_studio.update",
  "docs.documents.read",
  "docs.preparation.read",
  "docs.preparation.update",
  "docs.templates.read",
  "docs.templates.create",
  "docs.templates.update",
  "docs.templates.delete",
  "setup.ai_usage.read",
  "setup.ai_usage.refresh",
  "setup.apikeys.read",
  "setup.apikeys.update",
  "setup.providers.read",
  "setup.providers.create",
  "setup.providers.delete",
  "setup.providers.test_quota",
  "setup.models.read",
  "setup.models.create",
  "setup.models.delete",
  "setup.personalization.read",
  "setup.personalization.update",
  "setup.config.read",
  "setup.config.update",
  "setup.config.delete",
  "setup.prompts.read",
  "setup.prompts.create",
  "setup.prompts.update",
  "setup.prompts.delete",
  "prompts.playground.read",
  "prompts.playground.create",
  "prompts.playground.update",
  "prompts.playground.delete",
  "prompts.playground.execute",
  "prompts.playground.promote",
  "setup.prompt_guide.read",
  "agent.assistant.read",
  "agent.assistant.execute",
  "agent.assistant.delete",
  "agent.worker.run",
  "scripts.cli.read",
  "api.tokens.read",
  "api.tokens.create",
  "api.tokens.update",
  "api.tokens.delete",
  "api.tokens.permission",
  "api.docs.read",
  "api.tailored_cv.execute",
  "api.application_kit.execute",
  "api.cover_letter.execute",
  "api.job_evaluation.execute",
  "api.form_answers.execute",
  "api.cv_ingest.execute",
  "api.cv_studio_rewrite.execute",
  "api.apply_prefill.execute",
  "api.assistant.execute",
  "api.explore.execute",
  "api.portal_scan.execute",
  "api.jobs.read",
  "api.my_logs.read",
  "files.manager.read",
  "files.manager.create",
  "files.manager.update",
  "files.manager.delete",
  "files.manager.export",
  "files.manager.execute",
  "admin.users.read",
  "admin.users.create",
  "admin.users.update",
  "admin.users.delete",
  "admin.users.permission",
  "admin.users.detail_minimal",
  "admin.users.detail_full",
  "admin.roles.read",
  "admin.roles.create",
  "admin.roles.update",
  "admin.roles.delete",
  "admin.permissions.read",
  "admin.permissions.create",
  "admin.permissions.update",
  "admin.permissions.delete",
  "admin.settings.read",
  "admin.settings.create",
  "admin.settings.update",
  "admin.settings.delete",
  "admin.settings.test_quota",
  "admin.settings_self_heal.read",
  "admin.settings_self_heal.update",
  "admin.storage_telemetry.read",
  "admin.mysql_backup.sync",
  "admin.server_panel.read",
  "admin.server_master.manage",
  "admin.server_scheduler.manage",
  "admin.server_sync.execute",
  "admin.server_logs.read",
  "setup.webhook_profiles.read",
  "setup.webhook_profiles.create",
  "setup.webhook_profiles.update",
  "setup.webhook_profiles.delete",
  "setup.webhook_types.read",
  "setup.webhook_types.create",
  "setup.webhook_types.update",
  "setup.webhook_types.delete",
  "admin.traffic.read",
  "admin.traffic.delete",
  "admin.errors.read",
  "admin.errors.spool",
  "admin.errors.delete",
  "admin.errors_sanitize.read",
  "admin.errors_sanitize.update",
  "admin.api_docs.read",
  "admin.prompts.read",
  "admin.prompts.create",
  "admin.prompts.update",
  "admin.prompts.delete",
  "admin.playground.read",
  "admin.playground.update",
  "admin.playground.execute",
  "admin.prompt_guide.read",
  "admin.prompt_guide.create",
  "admin.prompt_guide.update",
  "admin.prompt_guide.delete",
  "admin.core_update.read",
  "admin.core_update.apply",
  "admin.core_update.delete",
] as const;

export type Permission = (typeof ALL_PERMISSIONS)[number];

export const DEFAULT_PERMISSION_DESCRIPTIONS: Record<string, string> = {
  "dashboard.today.read": "Melihat halaman Today, ringkasan statistik, dan metrik penggunaan",
  "dashboard.analytics.read": "Melihat halaman Analytics lamaran",
  "intake.explore.read": "Melihat halaman Explore lowongan",
  "intake.explore.scan": "Menjalankan scan dan pencarian AI di Explore",
  "intake.explore.create": "Menambahkan lowongan dari Explore ke tracker",
  "intake.vacancies_insights.read": "Melihat halaman Vacancies Insights",
  "intake.vacancies_insights.update": "Menambahkan lokasi/keyword filter langsung dari Vacancies Insights",
  "intake.scans.read": "Melihat halaman Scheduled Scans, antrean, dan status scheduler",
  "intake.scans.create": "Membuat jadwal scan baru dan menambah antrean job",
  "intake.scans.update": "Mengubah konfigurasi jadwal scan dan scheduler",
  "intake.scans.delete": "Menghapus jadwal scan",
  "intake.scans.run": "Menjalankan jadwal scan secara manual",
  "intake.portals.read": "Melihat daftar portal dan verifikasi portal",
  "intake.portals.update": "Mengubah konfigurasi portal",
  "intake.portals.scan": "Menjalankan scan portal lowongan",
  "portals.vault.read": "Melihat daftar credential portal dan status kesehatan session",
  "portals.vault.create": "Menambah master credential portal baru",
  "portals.vault.update": "Mengubah master credential portal dan config external backoffice",
  "portals.vault.delete": "Menghapus master credential portal",
  "portals.vault.execute": "Menjalankan explore, analyze, import storageState, dan rollback portal",
  "intake.workspace.read": "Melihat halaman New Application / Workspace",
  "intake.workspace.execute": "Mengekstrak JD dan melewati item inbox",
  "pipeline.tracker.read": "Melihat daftar lamaran, detail job, perbandingan, dan laporan pipeline",
  "pipeline.tracker.create": "Menambah lamaran baru dan membuat application kit",
  "pipeline.tracker.update": "Mengubah status lamaran, jawaban form, dan application kit",
  "pipeline.tracker.delete": "Menghapus data lamaran dari tracker",
  "pipeline.followups.read": "Melihat halaman Follow-ups dan cadence",
  "pipeline.followups.create": "Mencatat log follow-up dan seed cadence",
  "pipeline.followups.update": "Mengubah cadence dan override follow-up",
  "pipeline.followups.delete": "Menghapus log atau override follow-up",
  "pipeline.apply.read": "Melihat halaman Auto-Apply / Browser Apply",
  "pipeline.apply.execute": "Menjalankan sesi browser autofill lamaran",
  "docs.cv.read": "Melihat Master CV, PDF CV/Cover Letter, dan format halaman",
  "docs.cv.create": "Mengimpor / ingest CV baru dan merender PDF",
  "docs.cv.update": "Memperbarui Master CV, page budget, dan format halaman",
  "docs.cv_studio.read": "Melihat CV Studio per lamaran",
  "docs.cv_studio.update": "Mengedit dan menulis ulang CV di CV Studio",
  "docs.documents.read": "Melihat halaman Documents",
  "docs.preparation.read": "Melihat halaman Preparation, output, dan upskill",
  "docs.preparation.update": "Memperbarui progres persiapan wawancara",
  "docs.templates.read": "Melihat daftar, isi, dan preview template CV",
  "docs.templates.create": "Menduplikasi / membuat template CV baru",
  "docs.templates.update": "Mengedit HTML, mengganti nama, dan menyetel template default",
  "docs.templates.delete": "Menghapus template CV",
  "setup.ai_usage.read": "Melihat halaman AI & Usage beserta riwayat pemakaian token",
  "setup.ai_usage.refresh": "Memperbarui cache kuota provider AI secara paksa (?refresh=1)",
  "setup.providers.test_quota": "Menguji endpoint quota & deteksi field JSON pada custom provider pribadi",
  "setup.apikeys.read": "Melihat status API key AI pribadi di sidebar & AI Settings",
  "setup.apikeys.update": "Menyimpan atau mengubah API key AI pribadi",
  "setup.providers.read": "Melihat daftar provider AI",
  "setup.providers.create": "Menambah atau memperbarui provider AI pribadi",
  "setup.providers.delete": "Menghapus provider AI pribadi",
  "setup.models.read": "Melihat daftar model AI",
  "setup.models.create": "Menambah model AI kustom",
  "setup.models.delete": "Menghapus model AI kustom",
  "setup.personalization.read": "Melihat halaman Personalization dan memory AI",
  "setup.personalization.update": "Memperbarui personalisasi, memory, dan impor LinkedIn",
  "setup.config.read": "Melihat halaman Config dan tampilan",
  "setup.config.update": "Memperbarui profil kandidat dan preferensi tampilan",
  "setup.config.delete": "Mereset workspace pengguna",
  "setup.prompts.read": "Melihat galeri Prompt Template & Pipeline Preset",
  "setup.prompts.create": "Menduplikasi atau membuat Prompt Template pribadi",
  "setup.prompts.update": "Memilih template aktif, mengedit prompt pribadi, dan menyetel pipeline preset",
  "setup.prompts.delete": "Menghapus Prompt Template pribadi",
  "prompts.playground.read": "Melihat proyek & riwayat Prompt Playground",
  "prompts.playground.create": "Membuat proyek Prompt Playground baru",
  "prompts.playground.update": "Mengubah prompt, JD, dan setting proyek Playground",
  "prompts.playground.delete": "Menghapus proyek Prompt Playground",
  "prompts.playground.execute": "Menjalankan uji coba AI & A/B compare di Playground",
  "prompts.playground.promote": "Mempromosikan prompt Playground ke template aktif",
  "setup.prompt_guide.read": "Melihat Panduan Penggunaan Prompt & AI Pipeline di halaman /prompts",
  "agent.assistant.read": "Melihat konsol Assistant dan riwayat percakapan",
  "agent.assistant.execute": "Mengirim pesan ke Assistant AI dan menyimpan chat",
  "agent.assistant.delete": "Menghapus riwayat chat Assistant",
  "agent.worker.run": "Menjalankan agent worker dan menyimpan hasil run",
  "scripts.cli.read": "Melihat status CLI, diagnosa doctor, dan keyword match",
  "api.tokens.read": "Melihat halaman API & Token dan daftar token API",
  "api.tokens.create": "Membuat token API baru",
  "api.tokens.update": "Mengubah nama, masa berlaku, status, atau regenerate token API",
  "api.tokens.delete": "Menghapus token API",
  "api.tokens.permission": "Mengatur ACL kustom saat membuat atau mengedit token API",
  "api.docs.read": "Melihat dokumentasi interaktif API Docs (OpenAPI)",
  "api.tailored_cv.execute": "Menjalankan endpoint Public API v1 Tailored CV",
  "api.application_kit.execute": "Menjalankan endpoint Public API v1 Application Kit (orchestrator all-in)",
  "api.cover_letter.execute": "Menjalankan endpoint Public API v1 Cover Letter & Outreach",
  "api.job_evaluation.execute": "Menjalankan endpoint Public API v1 Job Evaluation",
  "api.form_answers.execute": "Menjalankan endpoint Public API v1 Form Answers",
  "api.cv_ingest.execute": "Menjalankan endpoint Public API v1 CV Ingest (stateless)",
  "api.cv_studio_rewrite.execute": "Menjalankan endpoint Public API v1 CV Studio Rewrite",
  "api.apply_prefill.execute": "Menjalankan endpoint Public API v1 Apply Prefill",
  "api.assistant.execute": "Menjalankan endpoint Public API v1 Assistant Console",
  "api.explore.execute": "Menjalankan endpoint Public API v1 Explore & Discover",
  "api.portal_scan.execute": "Menjalankan endpoint Public API v1 Portal Scan",
  "api.jobs.read": "Membaca status dan hasil job async Public API v1",
  "api.my_logs.read": "Melihat halaman My Traffic Logs pribadi",
  "files.manager.read": "Melihat halaman File Manager dan daftar file",
  "files.manager.create": "Membuat folder atau file baru di File Manager",
  "files.manager.update": "Mengedit, mengganti nama, atau memindahkan file",
  "files.manager.delete": "Menghapus file atau folder",
  "files.manager.export": "Mengunduh file atau arsip ZIP dari File Manager",
  "files.manager.execute": "Mengunggah file dan mengekstrak arsip di File Manager",
  "admin.users.read": "Melihat menu dan daftar pengguna (Admin)",
  "admin.users.create": "Membuat pengguna baru (Admin)",
  "admin.users.update": "Mengedit profil pengguna (Admin)",
  "admin.users.delete": "Menghapus pengguna (Admin)",
  "admin.users.permission": "Mengubah role dan status aktif/nonaktif pengguna (Admin)",
  "admin.users.detail_minimal": "Melihat detail ringkas pengguna (Admin)",
  "admin.users.detail_full": "Melihat detail lengkap pengguna termasuk API key & env (Admin)",
  "admin.roles.read": "Melihat menu Role & RBAC dan daftar role (Admin)",
  "admin.roles.create": "Membuat role baru (Admin)",
  "admin.roles.update": "Mengedit role dan daftar izin role (Admin)",
  "admin.roles.delete": "Menghapus role (Admin)",
  "admin.permissions.read": "Melihat daftar permission/ACL di Role & RBAC (Admin)",
  "admin.permissions.create": "Menambah permission/ACL custom baru (Admin)",
  "admin.permissions.update": "Mengedit nama key/alias dan deskripsi permission (Admin)",
  "admin.permissions.delete": "Menghapus permission/ACL custom (Admin)",
  "admin.settings.read": "Melihat menu Master AI & Config (Admin)",
  "admin.settings.create": "Menambah provider/model AI global (Admin)",
  "admin.settings.update": "Mengubah konfigurasi global Master AI & sistem (Admin)",
  "admin.settings.delete": "Menghapus provider/model AI global (Admin)",
  "admin.settings.test_quota": "Menguji endpoint quota & deteksi field JSON pada Master Provider AI (Admin)",
  "admin.settings_self_heal.read": "Melihat konfigurasi AI Self-Healing & rem pengaman retry di Master AI & Config (Admin)",
  "admin.settings_self_heal.update": "Mengubah batas retry, backoff, fallback model, dan toggle kategori AI Self-Healing (Admin)",
  "admin.storage_telemetry.read": "Melihat status backend penyimpanan (SOT MySQL, backup U3, fallback lokal) dan antrean sinkronisasi pada dashboard admin",
  "admin.mysql_backup.sync": "Menjalankan backup tabel MySQL ke file lokal & U3 serta restore/sync balik ke MySQL (Admin)",
  "admin.server_panel.read": "Melihat dashboard monitoring server, master data (masked), status tunnel, dan lag replikasi",
  "admin.server_master.manage": "Mengubah master data node, MySQL/PostgreSQL, U3/S3, Redis, Cloudflare Tunnel, dan prioritas SOT",
  "admin.server_scheduler.manage": "Mengontrol start/stop/pause/disable scheduler dan restart service web pada node",
  "admin.server_sync.execute": "Menjalankan failover DNS, sync 3 lapis, dan catch-up outbox replikasi antar node/database",
  "admin.server_logs.read": "Membaca log server yang sudah di-redact secara aman (read-only)",
  "setup.webhook_profiles.read": "Melihat master data Webhook Profiles",
  "setup.webhook_profiles.create": "Menambah Webhook Profile reusable baru beserta tag modul & aturan normalize",
  "setup.webhook_profiles.update": "Mengubah URL, token, tag modul, dan aturan normalize Webhook Profile",
  "setup.webhook_profiles.delete": "Menghapus Webhook Profile dari master data",
  "setup.webhook_types.read": "Melihat master data Section Types & Item Types webhook",
  "setup.webhook_types.create": "Menambah Section Type atau Item Type webhook baru",
  "setup.webhook_types.update": "Mengubah label, deskripsi, atau status aktif tipe webhook",
  "setup.webhook_types.delete": "Menghapus tipe webhook custom dari master data",
  "admin.traffic.read": "Melihat menu Traffic Logs seluruh pengguna (Admin)",
  "admin.traffic.delete": "Menghapus/membersihkan log trafik global (Admin)",
  "admin.errors.read": "Melihat menu Error Logs & Trace beserta detail stack trace (Admin)",
  "admin.errors.spool": "Menjalankan Flush Spool MySQL manual pada Error Logs (Admin)",
  "admin.errors.delete": "Menghapus/membersihkan Error Logs & Trace global (Admin)",
  "admin.errors_sanitize.read": "Melihat konfigurasi Sanitasi & Filter Log Secret di Error Logs & Trace (Admin)",
  "admin.errors_sanitize.update": "Mengubah aturan regex/literal sanitasi secret pada logger global (Admin)",
  "admin.api_docs.read": "Melihat endpoint spesifikasi OpenAPI pada tab Admin di API Docs (Admin)",
  "admin.prompts.read": "Melihat menu Master Prompt & AI Pipeline (Admin)",
  "admin.prompts.create": "Membuat Master Prompt Template & Pipeline Preset global (Admin)",
  "admin.prompts.update": "Mengedit template, menetapkan default universal, dan mengatur modul AI Pipeline (Admin)",
  "admin.prompts.delete": "Menghapus Master Prompt Template & Pipeline Preset global (Admin)",
  "admin.playground.read": "Melihat Playground & aturan global user (Admin)",
  "admin.playground.update": "Mengubah aturan/kebijakan Playground user (Admin)",
  "admin.playground.execute": "Menjalankan uji coba AI di Admin Playground",
  "admin.prompt_guide.read": "Melihat daftar item Dynamic Prompt Guide di menu Admin",
  "admin.prompt_guide.create": "Menambah item atau tab baru pada Dynamic Prompt Guide (Admin)",
  "admin.prompt_guide.update": "Mengedit konten, urutan, dan status publish Dynamic Prompt Guide (Admin)",
  "admin.prompt_guide.delete": "Menghapus item dari Dynamic Prompt Guide (Admin)",
  "admin.core_update.read": "Melihat status pembaruan core upstream, release notes, preview diff, dan riwayat patch (Admin)",
  "admin.core_update.apply": "Meng-export file .patch selektif dan mengelola rule Protected/Whitelist satuan atau bulk (Admin)",
  "admin.core_update.delete": "Menghapus arsip file .patch di U3 dan riwayat export core update (Admin)",
};

export const LEGACY_PERMISSION_MIGRATION: Record<string, string[]> = {
  tab_dashboard: ["dashboard.today.read", "dashboard.analytics.read"],
  tab_intake: [
    "intake.explore.read",
    "intake.explore.scan",
    "intake.explore.create",
    "intake.vacancies_insights.read",
    "intake.vacancies_insights.update",
    "intake.scans.read",
    "intake.scans.create",
    "intake.scans.update",
    "intake.scans.delete",
    "intake.scans.run",
    "intake.portals.read",
    "intake.portals.update",
    "intake.portals.scan",
    "intake.workspace.read",
    "intake.workspace.execute",
  ],
  tab_pipeline: [
    "pipeline.tracker.read",
    "pipeline.tracker.create",
    "pipeline.tracker.update",
    "pipeline.tracker.delete",
    "pipeline.followups.read",
    "pipeline.followups.create",
    "pipeline.followups.update",
    "pipeline.followups.delete",
    "pipeline.apply.read",
    "pipeline.apply.execute",
  ],
  tab_docs: [
    "docs.cv.read",
    "docs.cv.create",
    "docs.cv.update",
    "docs.cv_studio.read",
    "docs.cv_studio.update",
    "docs.documents.read",
    "docs.preparation.read",
    "docs.preparation.update",
    "docs.templates.read",
    "docs.templates.create",
    "docs.templates.update",
    "docs.templates.delete",
  ],
  tab_setup: [
    "setup.ai_usage.read",
    "setup.apikeys.read",
    "setup.apikeys.update",
    "setup.providers.read",
    "setup.providers.create",
    "setup.providers.delete",
    "setup.models.read",
    "setup.models.create",
    "setup.models.delete",
    "setup.personalization.read",
    "setup.personalization.update",
    "setup.config.read",
    "setup.config.update",
    "setup.config.delete",
  ],
  tab_agent: ["agent.assistant.read", "agent.assistant.execute", "agent.assistant.delete", "agent.worker.run"],
  tab_scripts: ["scripts.cli.read"],
  tab_guide: [],
  admin_users: [
    "admin.users.read",
    "admin.users.create",
    "admin.users.update",
    "admin.users.delete",
    "admin.users.permission",
    "admin.users.detail_minimal",
    "admin.users.detail_full",
  ],
  admin_users_create: ["admin.users.read", "admin.users.create"],
  admin_users_detail: ["admin.users.read", "admin.users.detail_minimal"],
  admin_users_detail_minimalist: ["admin.users.read", "admin.users.detail_minimal"],
  admin_users_detail_full: ["admin.users.read", "admin.users.detail_full"],
  admin_users_edit: ["admin.users.read", "admin.users.update"],
  admin_users_role: ["admin.users.read", "admin.users.permission"],
  admin_users_deactivate: ["admin.users.read", "admin.users.permission"],
  admin_users_delete: ["admin.users.read", "admin.users.delete"],
  admin_roles: [
    "admin.roles.read",
    "admin.roles.create",
    "admin.roles.update",
    "admin.roles.delete",
    "admin.permissions.read",
    "admin.permissions.create",
    "admin.permissions.update",
    "admin.permissions.delete",
  ],
  admin_roles_create: ["admin.roles.read", "admin.roles.create", "admin.permissions.read", "admin.permissions.create"],
  admin_roles_edit: ["admin.roles.read", "admin.roles.update", "admin.permissions.read", "admin.permissions.update"],
  admin_roles_delete: ["admin.roles.read", "admin.roles.delete", "admin.permissions.read", "admin.permissions.delete"],
  admin_settings: ["admin.settings.read", "admin.settings.create", "admin.settings.update", "admin.settings.delete"],
  admin_settings_create: ["admin.settings.read", "admin.settings.create"],
  admin_settings_edit: ["admin.settings.read", "admin.settings.update"],
  admin_settings_delete: ["admin.settings.read", "admin.settings.delete"],
  admin_traffic: ["admin.traffic.read", "admin.traffic.delete"],
  admin_errors: ["admin.errors.read", "admin.errors.spool", "admin.errors.delete"],
  admin_users_traffic_logs: ["admin.traffic.read"],
  control_panel: [
    "files.manager.read",
    "files.manager.create",
    "files.manager.update",
    "files.manager.delete",
    "files.manager.export",
    "files.manager.execute",
  ],
  fm_view: ["files.manager.read"],
  fm_create: ["files.manager.read", "files.manager.create"],
  fm_edit: ["files.manager.read", "files.manager.update"],
  fm_upload: ["files.manager.read", "files.manager.execute"],
  fm_download: ["files.manager.read", "files.manager.export"],
  fm_download_zip: ["files.manager.read", "files.manager.export"],
  fm_extract: ["files.manager.read", "files.manager.execute"],
  fm_delete: ["files.manager.read", "files.manager.delete"],
  api_access: ["api.tokens.read"],
  api_tokens_manage: ["api.tokens.read", "api.tokens.create", "api.tokens.update", "api.tokens.delete", "api.tokens.permission"],
  api_tokens_create: ["api.tokens.read", "api.tokens.create"],
  api_tokens_edit: ["api.tokens.read", "api.tokens.update"],
  api_tokens_delete: ["api.tokens.read", "api.tokens.delete"],
  api_tokens_acl: ["api.tokens.read", "api.tokens.permission"],
  api_docs: ["api.docs.read"],
  "admin.docs.read": ["admin.api_docs.read"],
  api_tailored_cv: ["api.tailored_cv.execute"],
  my_traffic_logs: ["api.my_logs.read"],
};

export interface PermissionEntry {
  id: string;
  description: string;
  isSystem: boolean;
  canonicalId?: string;
}

export interface RolesDbData {
  roles: RoleRecord[];
  customPermissions: string[];
  permissionEntries?: PermissionEntry[];
  permissionAliases?: Record<string, string>;
}

export interface RoleRecord {
  id: string;
  name: string;
  description?: string;
  isSystem?: boolean;
  permissions: string[];
}

export interface UserRecord {
  username: string;
  displayName?: string;
  role: string;
  active?: boolean;
  salt: string;
  passwordHash: string;
  createdAt?: string;
  lastLoginAt?: string | null;
}

export interface AuthenticatedUser {
  username: string;
  displayName: string;
  role: string;
  roleName: string;
  permissions: string[];
  sid: string;
  dataDir: string;
  env: Record<string, string>;
}

export type ProviderFormat = "openai-compatible" | "gemini" | "anthropic" | "openrouter";
export type ProviderStatus = "active" | "draft";

export type ProviderQuotaMode = "none" | "openrouter_credits" | "openrouter_key" | "custom_endpoint" | "headers_only";
export type ProviderQuotaUnit = "USD" | "IDR" | "TOKENS" | "CREDITS";

export interface ProviderQuotaConfig {
  enabled: boolean;
  mode: ProviderQuotaMode;
  url?: string;
  method?: "GET" | "POST";
  authHeader?: string;
  authPrefix?: string;
  timeoutMs?: number;
  mapping?: {
    totalPath?: string;
    usedPath?: string;
    remainingPath?: string;
    resetAtPath?: string;
    unit?: ProviderQuotaUnit;
  };
}

export interface AiProviderEntry {
  id: string;
  name: string;
  baseUrl: string;
  apiFormat: ProviderFormat;
  envKey: string;
  status: ProviderStatus;
  isBuiltIn?: boolean;
  notes?: string;
  useStream?: boolean;
  quotaConfig?: ProviderQuotaConfig;
}

export interface AiModelEntry {
  id: string;
  provider: string;
  model: string;
  type: string;
  active: boolean;
  notes?: string;
}

export interface MasterConfig {
  enableLocalAiEngine: boolean;
  enableDirectAiApi: boolean;
  defaultProvider: string;
  defaultModel: string;
  allowCustomModel: boolean;
  maxAgentSteps: number;
  defaultMaxCvPages?: number;
  allowRegistration: boolean;
  defaultRole: string;
  systemPromptPrefix: string;
  models: Record<string, string[]>;
  aiProviders: AiProviderEntry[];
  aiModels: AiModelEntry[];
  enabledModes: string[];
}

export function isMultiUserEnabled(): boolean {
  return process.env.CAREER_OPS_MULTI_USER !== "0";
}

export function getCodeRoot(): string {
  return resolveCodeRoot(process.cwd(), process.env);
}

function dbPaths() {
  const root = getCodeRoot();
  return {
    root,
    usersRoot: path.join(root, "users"),
    usersDb: path.join(root, ".ui-users.json"),
    rolesDb: path.join(root, ".ui-roles.json"),
    sessionsDb: path.join(root, ".ui-sessions.json"),
    masterCfg: path.join(root, ".ui-master-config.json"),
    trafficLog: path.join(root, ".ui-traffic.log"),
    apiTokensDb: path.join(root, ".ui-api-tokens.json"),
  };
}

export function atomicWriteFile(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, content, "utf8");
  fs.renameSync(tmp, filePath);
}

export function migratePermissionList(
  perms: unknown,
  aliases: Record<string, string> = {},
): { permissions: string[]; changed: boolean } {
  if (!Array.isArray(perms)) return { permissions: [], changed: false };
  const reverseAliases: Record<string, string> = {};
  for (const [currentId, canonicalId] of Object.entries(aliases)) {
    reverseAliases[canonicalId] = currentId;
  }
  const out: string[] = [];
  let changed = false;
  for (const raw of perms) {
    const key = String(raw || "").trim();
    if (!key) {
      changed = true;
      continue;
    }
    if (key in LEGACY_PERMISSION_MIGRATION) {
      changed = true;
      for (const mapped of LEGACY_PERMISSION_MIGRATION[key]) {
        const target = reverseAliases[mapped] || mapped;
        if (!out.includes(target)) out.push(target);
      }
      continue;
    }
    if (!out.includes(key)) out.push(key);
  }
  return { permissions: out, changed };
}

export function getAllPermissionsList(rolesDb?: {
  customPermissions?: string[];
  permissionEntries?: PermissionEntry[];
  permissionAliases?: Record<string, string>;
}): string[] {
  if (Array.isArray(rolesDb?.permissionEntries) && rolesDb.permissionEntries.length > 0) {
    return rolesDb.permissionEntries.map((e) => e.id);
  }
  const custom = Array.isArray(rolesDb?.customPermissions) ? rolesDb.customPermissions : [];
  const reverseAliases: Record<string, string> = {};
  for (const [currentId, canonicalId] of Object.entries(rolesDb?.permissionAliases || {})) {
    reverseAliases[canonicalId] = currentId;
  }
  const base = ALL_PERMISSIONS.map((p) => reverseAliases[p] || p);
  return [...new Set([...base, ...custom])];
}

export function sanitizePermissionsList(
  perms: unknown,
  customPermissions: string[] = [],
  allowedPermissions?: string[],
): string[] {
  if (!Array.isArray(perms)) return [];
  const allowed = new Set<string>(allowedPermissions && allowedPermissions.length > 0 ? allowedPermissions : [...ALL_PERMISSIONS, ...customPermissions]);
  return [...new Set(perms.map((p) => String(p || "").trim()).filter((p) => allowed.has(p)))];
}

export function getDefaultRoles(): RoleRecord[] {
  return [
    {
      id: "admin",
      name: "Administrator",
      description: "Akses penuh seluruh kontrol workspace dan administrasi sistem",
      isSystem: true,
      permissions: [...ALL_PERMISSIONS],
    },
    {
      id: "operator",
      name: "Operator",
      description: "Akses penuh seluruh modul workspace kandidat",
      isSystem: false,
      permissions: [
        "dashboard.today.read",
        "dashboard.analytics.read",
        "intake.explore.read",
        "intake.explore.scan",
        "intake.explore.create",
        "intake.vacancies_insights.read",
        "intake.vacancies_insights.update",
        "intake.scans.read",
        "intake.scans.create",
        "intake.scans.update",
        "intake.scans.delete",
        "intake.scans.run",
        "intake.portals.read",
        "intake.portals.update",
        "intake.portals.scan",
        "portals.vault.read",
        "portals.vault.create",
        "portals.vault.update",
        "portals.vault.delete",
        "portals.vault.execute",
        "intake.workspace.read",
        "intake.workspace.execute",
        "pipeline.tracker.read",
        "pipeline.tracker.create",
        "pipeline.tracker.update",
        "pipeline.tracker.delete",
        "pipeline.followups.read",
        "pipeline.followups.create",
        "pipeline.followups.update",
        "pipeline.followups.delete",
        "pipeline.apply.read",
        "pipeline.apply.execute",
        "docs.cv.read",
        "docs.cv.create",
        "docs.cv.update",
        "docs.cv_studio.read",
        "docs.cv_studio.update",
        "docs.documents.read",
        "docs.preparation.read",
        "docs.preparation.update",
        "docs.templates.read",
        "docs.templates.create",
        "docs.templates.update",
        "docs.templates.delete",
        "setup.ai_usage.read",
        "setup.ai_usage.refresh",
        "setup.apikeys.read",
        "setup.apikeys.update",
        "setup.providers.read",
        "setup.providers.create",
        "setup.providers.delete",
        "setup.providers.test_quota",
        "setup.models.read",
        "setup.models.create",
        "setup.models.delete",
        "setup.personalization.read",
        "setup.personalization.update",
        "setup.config.read",
        "setup.config.update",
        "setup.prompts.read",
        "setup.prompts.create",
        "setup.prompts.update",
        "setup.prompts.delete",
        "prompts.playground.read",
        "prompts.playground.create",
        "prompts.playground.update",
        "prompts.playground.delete",
        "prompts.playground.execute",
        "prompts.playground.promote",
        "setup.prompt_guide.read",
        "setup.config.delete",
        "agent.assistant.read",
        "agent.assistant.execute",
        "agent.assistant.delete",
        "agent.worker.run",
        "scripts.cli.read",
      ],
    },
    {
      id: "tracker_only",
      name: "Tracker Only",
      description: "Akses Dashboard dan Pipeline Tracker",
      isSystem: false,
      permissions: [
        "dashboard.today.read",
        "dashboard.analytics.read",
        "pipeline.tracker.read",
        "pipeline.tracker.create",
        "pipeline.tracker.update",
      ],
    },
    {
      id: "scripts_only",
      name: "Scripts Only",
      description: "Akses Dashboard dan Scripts CLI",
      isSystem: false,
      permissions: ["dashboard.today.read", "scripts.cli.read"],
    },
  ];
}

const globalForCache = globalThis as typeof globalThis & {
  __coRolesCache?: { data: RolesDbData; ts: number };
  __coMasterCache?: { data: MasterConfig; ts: number };
  __coBootstrapped?: Promise<void>;
  __coUserEnvCache?: Map<string, { data: Record<string, string>; ts: number }>;
};
const CACHE_TTL_MS = 5000;

function parseJsonCol<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val === "string") {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return val as T;
}

async function migrateApiTokensToV2(aliases: Record<string, string>): Promise<void> {
  if (isMysqlEnabled()) {
    const pool = getMysqlPool();
    const [rows] = await pool.query("SELECT id, acls FROM co_api_tokens");
    const list = Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : [];
    for (const row of list) {
      const id = String(row.id || "");
      const acls = parseJsonCol<string[]>(row.acls, []);
      const migrated = migratePermissionList(acls, aliases);
      if (migrated.changed) {
        await pool.execute("UPDATE co_api_tokens SET acls = ? WHERE id = ?", [
          JSON.stringify(migrated.permissions),
          id,
        ]);
      }
    }
    return;
  }
  const db = loadApiTokensDbFile();
  let anyChanged = false;
  for (const tok of db.tokens) {
    const migrated = migratePermissionList(tok.acls, aliases);
    if (migrated.changed) {
      tok.acls = migrated.permissions;
      anyChanged = true;
    }
  }
  if (anyChanged) saveApiTokensDbFile(db);
}

function buildDefaultPermissionEntries(
  customPermissions: string[],
  existingEntries: PermissionEntry[] = [],
  aliases: Record<string, string> = {},
): PermissionEntry[] {
  const existingMap = new Map(existingEntries.map((e) => [e.id, e]));
  const reverseAliases: Record<string, string> = {};
  for (const [currentId, canonicalId] of Object.entries(aliases)) {
    reverseAliases[canonicalId] = currentId;
  }
  const entries: PermissionEntry[] = [];
  const seen = new Set<string>();
  for (const canonicalId of ALL_PERMISSIONS) {
    const currentId = reverseAliases[canonicalId] || canonicalId;
    const prev = existingMap.get(currentId);
    entries.push({
      id: currentId,
      description: prev?.description || DEFAULT_PERMISSION_DESCRIPTIONS[canonicalId] || "",
      isSystem: true,
      ...(currentId !== canonicalId ? { canonicalId } : {}),
    });
    seen.add(currentId);
  }
  for (const entry of existingEntries) {
    if (!seen.has(entry.id) && !entry.isSystem) {
      entries.push(entry);
      seen.add(entry.id);
    }
  }
  for (const c of customPermissions) {
    const clean = String(c || "").trim();
    if (clean && !seen.has(clean)) {
      entries.push({ id: clean, description: "", isSystem: false });
      seen.add(clean);
    }
  }
  return entries;
}

export async function loadRolesDb(): Promise<RolesDbData> {
  if (isMysqlEnabled()) {
    const cached = globalForCache.__coRolesCache;
    if (cached && Date.now() - cached.ts < CACHE_TTL_MS) return cached.data;
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const [roleRows] = await pool.query("SELECT id, name, description, is_system, permissions FROM co_roles");
    const [metaRows] = await pool.query(
      "SELECT meta_key, meta_value FROM co_meta WHERE meta_key IN ('custom_permissions', 'permission_aliases', 'perm_v2_migrated')",
    );
    const [permRows] = await pool.query("SELECT id, description, is_system FROM co_permissions ORDER BY is_system DESC, id ASC");
    const rows = Array.isArray(roleRows) ? (roleRows as Array<Record<string, unknown>>) : [];
    const metaMap = new Map<string, string>();
    if (Array.isArray(metaRows)) {
      for (const m of metaRows as Array<Record<string, unknown>>) {
        metaMap.set(String(m.meta_key), String(m.meta_value || ""));
      }
    }
    const metaCustom = parseJsonCol<string[]>(metaMap.get("custom_permissions"), []);
    const permissionAliases = parseJsonCol<Record<string, string>>(metaMap.get("permission_aliases"), {});
    const v2Migrated = metaMap.get("perm_v2_migrated") === "1";

    const rawPermRows = Array.isArray(permRows) ? (permRows as Array<Record<string, unknown>>) : [];
    const existingEntries: PermissionEntry[] = rawPermRows
      .filter((r) => {
        const id = String(r.id || "").trim();
        return id && !(id in LEGACY_PERMISSION_MIGRATION);
      })
      .map((r) => {
        const id = String(r.id || "").trim();
        const canonicalId = permissionAliases[id];
        return {
          id,
          description: r.description ? String(r.description) : "",
          isSystem: Boolean(r.is_system),
          ...(canonicalId ? { canonicalId } : {}),
        };
      });

    const cleanCustom = metaCustom.filter((c) => c && !(c in LEGACY_PERMISSION_MIGRATION));
    const permissionEntries = buildDefaultPermissionEntries(cleanCustom, existingEntries, permissionAliases);
    const customPermissions = permissionEntries.filter((e) => !e.isSystem).map((e) => e.id);

    if (!v2Migrated) {
      await pool.query("DELETE FROM co_permissions");
      for (const entry of permissionEntries) {
        await pool.execute("INSERT IGNORE INTO co_permissions (id, description, is_system) VALUES (?, ?, ?)", [
          entry.id,
          entry.description,
          entry.isSystem ? 1 : 0,
        ]);
      }
    } else {
      for (const entry of permissionEntries) {
        if (entry.isSystem && !rawPermRows.some((r) => String(r.id) === entry.id)) {
          await pool.execute("INSERT IGNORE INTO co_permissions (id, description, is_system) VALUES (?, ?, 1)", [
            entry.id,
            entry.description,
          ]);
        }
      }
    }

    if (rows.length > 0) {
      let rolesChanged = false;
      const roles: RoleRecord[] = rows.map((r) => {
        const rawPerms = parseJsonCol<string[]>(r.permissions, []);
        const migrated = migratePermissionList(rawPerms, permissionAliases);
        if (migrated.changed) rolesChanged = true;
        return {
          id: String(r.id),
          name: String(r.name),
          description: r.description ? String(r.description) : "",
          isSystem: Boolean(r.is_system),
          permissions: migrated.permissions,
        };
      });

      const out: RolesDbData = { roles, customPermissions, permissionEntries, permissionAliases };
      if (rolesChanged || !v2Migrated) {
        await saveRolesDb(out);
        await migrateApiTokensToV2(permissionAliases);
        await pool.execute(
          "INSERT INTO co_meta (meta_key, meta_value) VALUES ('perm_v2_migrated', '1') ON DUPLICATE KEY UPDATE meta_value = '1'",
        );
      }
      globalForCache.__coRolesCache = { data: out, ts: Date.now() };
      return out;
    }

    const initial: RolesDbData = {
      roles: getDefaultRoles(),
      customPermissions: [],
      permissionEntries: buildDefaultPermissionEntries([]),
      permissionAliases: {},
    };
    await saveRolesDb(initial);
    await pool.execute(
      "INSERT INTO co_meta (meta_key, meta_value) VALUES ('perm_v2_migrated', '1') ON DUPLICATE KEY UPDATE meta_value = '1'",
    );
    return initial;
  }

  const { rolesDb } = dbPaths();
  try {
    if (fs.existsSync(rolesDb)) {
      const parsed = JSON.parse(fs.readFileSync(rolesDb, "utf8"));
      if (parsed && Array.isArray(parsed.roles) && parsed.roles.length > 0) {
        const permissionAliases: Record<string, string> = parsed.permissionAliases || {};
        const rawCustom: string[] = Array.isArray(parsed.customPermissions) ? parsed.customPermissions : [];
        const customPermissions = rawCustom.filter((c) => c && !(c in LEGACY_PERMISSION_MIGRATION));
        let rolesChanged = false;
        const roles: RoleRecord[] = parsed.roles.map((r: RoleRecord) => {
          const migrated = migratePermissionList(r.permissions, permissionAliases);
          if (migrated.changed) rolesChanged = true;
          return { ...r, permissions: migrated.permissions };
        });
        const permissionEntries = buildDefaultPermissionEntries(
          customPermissions,
          Array.isArray(parsed.permissionEntries) ? parsed.permissionEntries : [],
          permissionAliases,
        );
        const out: RolesDbData = { roles, customPermissions, permissionEntries, permissionAliases };
        if (rolesChanged || !Array.isArray(parsed.permissionEntries)) {
          atomicWriteFile(rolesDb, JSON.stringify(out, null, 2));
          await migrateApiTokensToV2(permissionAliases);
        }
        return out;
      }
    }
  } catch {
  }
  const initial: RolesDbData = {
    roles: getDefaultRoles(),
    customPermissions: [],
    permissionEntries: buildDefaultPermissionEntries([]),
    permissionAliases: {},
  };
  atomicWriteFile(rolesDb, JSON.stringify(initial, null, 2));
  return initial;
}

export async function saveRolesDb(db: RolesDbData): Promise<void> {
  const permissionAliases = db.permissionAliases || {};
  const customPermissions = db.customPermissions || [];
  const permissionEntries =
    db.permissionEntries && db.permissionEntries.length > 0
      ? db.permissionEntries
      : buildDefaultPermissionEntries(customPermissions, [], permissionAliases);
  const payload: RolesDbData = {
    roles: db.roles,
    customPermissions: permissionEntries.filter((e) => !e.isSystem).map((e) => e.id),
    permissionEntries,
    permissionAliases,
  };
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query("DELETE FROM co_roles");
      for (const r of payload.roles) {
        await conn.execute(
          "INSERT INTO co_roles (id, name, description, is_system, permissions) VALUES (?, ?, ?, ?, ?)",
          [r.id, r.name, r.description || "", r.isSystem ? 1 : 0, JSON.stringify(r.permissions || [])],
        );
      }
      await conn.query("DELETE FROM co_permissions");
      for (const entry of permissionEntries) {
        await conn.execute("INSERT INTO co_permissions (id, description, is_system) VALUES (?, ?, ?)", [
          entry.id,
          entry.description || "",
          entry.isSystem ? 1 : 0,
        ]);
      }
      await conn.execute(
        "INSERT INTO co_meta (meta_key, meta_value) VALUES ('custom_permissions', ?) ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value)",
        [JSON.stringify(payload.customPermissions)],
      );
      await conn.execute(
        "INSERT INTO co_meta (meta_key, meta_value) VALUES ('permission_aliases', ?) ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value)",
        [JSON.stringify(permissionAliases)],
      );
      await conn.commit();
      globalForCache.__coRolesCache = { data: payload, ts: Date.now() };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
    return;
  }
  const { rolesDb } = dbPaths();
  atomicWriteFile(rolesDb, JSON.stringify(payload, null, 2));
}

export function buildModelsMap(aiModels: AiModelEntry[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const item of aiModels) {
    if (!item.active) continue;
    const p = item.provider.trim().toLowerCase();
    if (!p || !item.model.trim()) continue;
    if (!out[p]) out[p] = [];
    if (!out[p].includes(item.model.trim())) out[p].push(item.model.trim());
  }
  return out;
}

export function getDefaultAiProviders(): AiProviderEntry[] {
  return [
    {
      id: "gemini",
      name: "Google (Gemini)",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta",
      apiFormat: "gemini",
      envKey: "GEMINI_API_KEY",
      status: "active",
      isBuiltIn: true,
      notes: "Default Gemini API",
    },
    {
      id: "anthropic",
      name: "Anthropic (Claude)",
      baseUrl: "https://api.anthropic.com/v1",
      apiFormat: "anthropic",
      envKey: "ANTHROPIC_API_KEY",
      status: "active",
      isBuiltIn: true,
      notes: "",
    },
    {
      id: "openai",
      name: "OpenAI",
      baseUrl: "https://api.openai.com/v1",
      apiFormat: "openai-compatible",
      envKey: "OPENAI_API_KEY",
      status: "active",
      isBuiltIn: true,
      notes: "",
    },
    {
      id: "openrouter",
      name: "OpenRouter",
      baseUrl: "https://openrouter.ai/api/v1",
      apiFormat: "openrouter",
      envKey: "OPENROUTER_API_KEY",
      status: "active",
      isBuiltIn: true,
      notes: "",
    },
  ];
}

export function getDefaultMasterConfig(): MasterConfig {
  const aiProviders = getDefaultAiProviders();
  const aiModels: AiModelEntry[] = [
    { id: "gemini-2-5-flash", provider: "gemini", model: "gemini-2.5-flash", type: "fast", active: true, notes: "Default cepat dan hemat" },
    { id: "gemini-2-5-pro", provider: "gemini", model: "gemini-2.5-pro", type: "reasoning", active: true, notes: "Analisis mendalam" },
    { id: "openrouter-claude-sonnet-4", provider: "openrouter", model: "anthropic/claude-sonnet-4", type: "general", active: true, notes: "" },
    { id: "openai-gpt-4o-mini", provider: "openai", model: "gpt-4o-mini", type: "fast", active: true, notes: "" },
    { id: "anthropic-claude-sonnet-4", provider: "anthropic", model: "claude-sonnet-4-20250514", type: "general", active: true, notes: "" },
  ];
  return {
    enableLocalAiEngine: true,
    enableDirectAiApi: true,
    defaultProvider: "gemini",
    defaultModel: "gemini-2.5-flash",
    allowCustomModel: true,
    maxAgentSteps: 16,
    defaultMaxCvPages: 2,
    allowRegistration: false,
    defaultRole: "operator",
    systemPromptPrefix: "",
    models: buildModelsMap(aiModels),
    aiProviders,
    aiModels,
    enabledModes: ["oferta", "apply", "scan", "cv", "pipeline", "followup", "deep", "compare"],
  };
}

function normalizeMasterConfig(parsed: Partial<MasterConfig>): MasterConfig {
  const defaults = getDefaultMasterConfig();
  const aiProviders =
    Array.isArray(parsed.aiProviders) && parsed.aiProviders.length > 0
      ? parsed.aiProviders
      : defaults.aiProviders;
  const aiModels =
    Array.isArray(parsed.aiModels) && parsed.aiModels.length > 0
      ? parsed.aiModels
      : defaults.aiModels;
  const enableLocalAiEngine = typeof parsed.enableLocalAiEngine === "boolean" ? parsed.enableLocalAiEngine : defaults.enableLocalAiEngine;
  const rawDirect = typeof parsed.enableDirectAiApi === "boolean" ? parsed.enableDirectAiApi : defaults.enableDirectAiApi;
  const enableDirectAiApi = !enableLocalAiEngine && !rawDirect ? true : rawDirect;
  return {
    ...defaults,
    ...parsed,
    enableLocalAiEngine,
    enableDirectAiApi,
    defaultMaxCvPages: typeof parsed.defaultMaxCvPages === "number" && Number.isInteger(parsed.defaultMaxCvPages) && parsed.defaultMaxCvPages >= 1 && parsed.defaultMaxCvPages <= 20 ? parsed.defaultMaxCvPages : defaults.defaultMaxCvPages,
    aiProviders,
    aiModels,
    models: buildModelsMap(aiModels),
    enabledModes: Array.isArray(parsed.enabledModes) ? parsed.enabledModes : defaults.enabledModes,
  };
}

export function getCachedMasterConfig(): MasterConfig {
  if (globalForCache.__coMasterCache) return globalForCache.__coMasterCache.data;
  const { masterCfg } = dbPaths();
  try {
    if (fs.existsSync(masterCfg)) {
      return normalizeMasterConfig(JSON.parse(fs.readFileSync(masterCfg, "utf8")));
    }
  } catch {
  }
  return getDefaultMasterConfig();
}

export async function loadMasterConfig(): Promise<MasterConfig> {
  if (isMysqlEnabled()) {
    const cached = globalForCache.__coMasterCache;
    if (cached && Date.now() - cached.ts < CACHE_TTL_MS) return cached.data;
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const [rows] = await pool.query("SELECT meta_value FROM co_meta WHERE meta_key = 'master_config'");
    const row = Array.isArray(rows) ? (rows[0] as Record<string, unknown> | undefined) : undefined;
    if (row?.meta_value) {
      const cfg = normalizeMasterConfig(parseJsonCol<Partial<MasterConfig>>(row.meta_value, {}));
      globalForCache.__coMasterCache = { data: cfg, ts: Date.now() };
      return cfg;
    }
    const def = getDefaultMasterConfig();
    await saveMasterConfig(def);
    return def;
  }

  const { masterCfg } = dbPaths();
  try {
    if (fs.existsSync(masterCfg)) {
      const cfg = normalizeMasterConfig(JSON.parse(fs.readFileSync(masterCfg, "utf8")));
      globalForCache.__coMasterCache = { data: cfg, ts: Date.now() };
      return cfg;
    }
  } catch {
  }
  const def = getDefaultMasterConfig();
  atomicWriteFile(masterCfg, JSON.stringify(def, null, 2));
  globalForCache.__coMasterCache = { data: def, ts: Date.now() };
  return def;
}

export async function saveMasterConfig(cfg: MasterConfig): Promise<void> {
  const normalized = normalizeMasterConfig(cfg);
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    await pool.execute(
      "INSERT INTO co_meta (meta_key, meta_value) VALUES ('master_config', ?) ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value)",
      [JSON.stringify(normalized)],
    );
    globalForCache.__coMasterCache = { data: normalized, ts: Date.now() };
    return;
  }
  const { masterCfg } = dbPaths();
  atomicWriteFile(masterCfg, JSON.stringify(normalized, null, 2));
  globalForCache.__coMasterCache = { data: normalized, ts: Date.now() };
}

export async function appendTrafficLog(entry: {
  requestId?: string;
  username?: string;
  ip?: string;
  category?: string;
  method?: string;
  path?: string;
  status?: number;
  detail?: string;
  durationMs?: number;
  userAgent?: string;
  authType?: "session" | "api_token" | "anonymous";
  tokenId?: string;
  tokenName?: string;
}): Promise<void> {
  const record: Record<string, unknown> = {
    ts: new Date().toISOString(),
    username: entry.username || "anonymous",
    ip: entry.ip || "-",
    category: entry.category || "API",
    method: entry.method || "GET",
    path: String(entry.path || "/").slice(0, 300),
    status: entry.status || 200,
    detail: String(entry.detail || "").slice(0, 300),
  };
  if (entry.requestId) {
    record.requestId = String(entry.requestId).slice(0, 64);
  }
  if (typeof entry.durationMs === "number" && Number.isFinite(entry.durationMs)) {
    record.durationMs = Math.max(0, Math.round(entry.durationMs));
  }
  if (entry.userAgent) {
    record.userAgent = String(entry.userAgent).slice(0, 160);
  }
  if (entry.authType) {
    record.authType = entry.authType;
  }
  if (entry.tokenId) {
    record.tokenId = entry.tokenId;
  }
  if (entry.tokenName) {
    record.tokenName = entry.tokenName;
  }

  if (isMysqlEnabled()) {
    ensureMysqlSpoolWorker();
    const payload = {
      ts: String(record.ts),
      requestId: typeof record.requestId === "string" ? record.requestId : null,
      username: String(record.username),
      ip: String(record.ip),
      category: String(record.category),
      method: String(record.method),
      path: String(record.path),
      status: Number(record.status),
      detail: String(record.detail),
      durationMs: typeof record.durationMs === "number" ? record.durationMs : null,
      userAgent: typeof record.userAgent === "string" ? record.userAgent : null,
      authType: typeof record.authType === "string" ? record.authType : null,
      tokenId: typeof record.tokenId === "string" ? record.tokenId : null,
      tokenName: typeof record.tokenName === "string" ? record.tokenName : null,
    };
    try {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      await pool.execute(
        `INSERT INTO co_traffic_logs (ts, request_id, username, ip, category, method, path, status, detail, duration_ms, user_agent, auth_type, token_id, token_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          payload.ts,
          payload.requestId,
          payload.username,
          payload.ip,
          payload.category,
          payload.method,
          payload.path,
          payload.status,
          payload.detail,
          payload.durationMs,
          payload.userAgent,
          payload.authType,
          payload.tokenId,
          payload.tokenName,
        ],
      );
    } catch (err) {
      console.error("[traffic-log] MySQL insert failed, spooling locally:", err instanceof Error ? err.message : err);
      enqueueMysqlSpool({ type: "traffic_log", payload });
    }
    return;
  }

  const { trafficLog } = dbPaths();
  try {
    fs.appendFileSync(trafficLog, JSON.stringify(record) + "\n", "utf8");
    const stat = fs.statSync(trafficLog);
    if (stat.size > 5 * 1024 * 1024) {
      const lines = fs.readFileSync(trafficLog, "utf8").trim().split(/\r?\n/);
      atomicWriteFile(trafficLog, lines.slice(-5000).join("\n") + "\n");
    }
  } catch {
  }
}

function mapTrafficRow(r: Record<string, unknown>): Record<string, unknown> {
  return {
    ts: r.ts,
    ...(r.request_id ? { requestId: r.request_id } : {}),
    username: r.username,
    ip: r.ip,
    category: r.category,
    method: r.method,
    path: r.path,
    status: r.status,
    detail: r.detail,
    ...(typeof r.duration_ms === "number" ? { durationMs: r.duration_ms } : {}),
    ...(r.user_agent ? { userAgent: r.user_agent } : {}),
    ...(r.auth_type ? { authType: r.auth_type } : {}),
    ...(r.token_id ? { tokenId: r.token_id } : {}),
    ...(r.token_name ? { tokenName: r.token_name } : {}),
  };
}

export type TrafficLogQuery = {
  page?: number;
  pageSize?: number;
  q?: string;
  category?: string;
  method?: string;
};

export type TrafficLogPage = {
  logs: Array<Record<string, unknown>>;
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  categories: string[];
};

export async function readTrafficLogs(input: number | TrafficLogQuery = {}): Promise<TrafficLogPage> {
  const opts: TrafficLogQuery = typeof input === "number" ? { page: 1, pageSize: input } : input;
  const pageSize = Math.max(1, Math.min(200, Math.floor(opts.pageSize || 10)));
  const reqPage = Math.max(1, Math.floor(opts.page || 1));
  const q = String(opts.q || "").trim().toLowerCase();
  const category = String(opts.category || "").trim();
  const method = String(opts.method || "").trim().toUpperCase();

  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const where: string[] = [];
    const params: unknown[] = [];
    if (category && category !== "ALL") {
      where.push("category = ?");
      params.push(category);
    }
    if (method && method !== "ALL") {
      where.push("method = ?");
      params.push(method);
    }
    if (q) {
      const like = `%${q}%`;
      where.push("(LOWER(username) LIKE ? OR LOWER(ip) LIKE ? OR LOWER(path) LIKE ? OR LOWER(detail) LIKE ? OR LOWER(method) LIKE ?)");
      params.push(like, like, like, like, like);
    }
    const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const [countRows] = await pool.query(`SELECT COUNT(*) AS cnt FROM co_traffic_logs ${whereSql}`, params);
    const total = Array.isArray(countRows) && countRows[0] ? Number((countRows[0] as Record<string, unknown>).cnt || 0) : 0;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(reqPage, totalPages);
    const offset = (page - 1) * pageSize;

    const [rows] = await pool.query(
      `SELECT ts, request_id, username, ip, category, method, path, status, detail, duration_ms, user_agent, auth_type, token_id, token_name
       FROM co_traffic_logs ${whereSql} ORDER BY id DESC LIMIT ? OFFSET ?`,
      [...params, pageSize, offset],
    );
    const [catRows] = await pool.query("SELECT DISTINCT category FROM co_traffic_logs ORDER BY category ASC");
    const categories = Array.isArray(catRows)
      ? (catRows as Array<Record<string, unknown>>).map((r) => String(r.category || "")).filter(Boolean)
      : [];
    return {
      logs: Array.isArray(rows) ? (rows as Array<Record<string, unknown>>).map(mapTrafficRow) : [],
      total,
      page,
      pageSize,
      totalPages,
      categories,
    };
  }

  const { trafficLog } = dbPaths();
  if (!fs.existsSync(trafficLog)) {
    return { logs: [], total: 0, page: 1, pageSize, totalPages: 1, categories: [] };
  }
  const lines = fs.readFileSync(trafficLog, "utf8").trim().split(/\r?\n/).filter(Boolean);
  const allItems: Array<Record<string, unknown>> = [];
  const catSet = new Set<string>();
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const item = JSON.parse(lines[i]) as Record<string, unknown>;
      if (item.category) catSet.add(String(item.category));
      if (category && category !== "ALL" && String(item.category || "") !== category) continue;
      if (method && method !== "ALL" && String(item.method || "").toUpperCase() !== method) continue;
      if (q) {
        const hay = `${item.username || ""} ${item.ip || ""} ${item.path || ""} ${item.detail || ""} ${item.method || ""}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      allItems.push(item);
    } catch {
    }
  }
  const total = allItems.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(reqPage, totalPages);
  const start = (page - 1) * pageSize;
  return {
    logs: allItems.slice(start, start + pageSize),
    total,
    page,
    pageSize,
    totalPages,
    categories: Array.from(catSet).sort(),
  };
}

export type UserTrafficLogFilters = {
  source?: string;
  tokenId?: string;
  category?: string;
  method?: string;
  q?: string;
};

export type UserTrafficSummary = {
  total: number;
  session: number;
  apiToken: number;
  callback: number;
  categories: string[];
};

export async function readUserTrafficSummary(username: string): Promise<UserTrafficSummary> {
  const target = username.trim().toLowerCase();
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const [sumRows] = await pool.query(
      `SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN category = 'CALLBACK' THEN 1 ELSE 0 END) AS callback_count,
        SUM(CASE WHEN category NOT IN ('CALLBACK', 'WORKER') AND auth_type = 'api_token' THEN 1 ELSE 0 END) AS token_count,
        SUM(CASE WHEN category NOT IN ('CALLBACK', 'WORKER') AND (auth_type IS NULL OR auth_type = '' OR auth_type = 'session') THEN 1 ELSE 0 END) AS session_count
       FROM co_traffic_logs WHERE LOWER(username) = ?`,
      [target],
    );
    const [catRows] = await pool.query(
      "SELECT DISTINCT category FROM co_traffic_logs WHERE LOWER(username) = ? ORDER BY category ASC",
      [target],
    );
    const row = Array.isArray(sumRows) && sumRows[0] ? (sumRows[0] as Record<string, unknown>) : {};
    const categories = Array.isArray(catRows)
      ? (catRows as Array<Record<string, unknown>>).map((r) => String(r.category || "")).filter(Boolean)
      : [];
    return {
      total: Number(row.total || 0),
      session: Number(row.session_count || 0),
      apiToken: Number(row.token_count || 0),
      callback: Number(row.callback_count || 0),
      categories,
    };
  }
  const { trafficLog } = dbPaths();
  if (!fs.existsSync(trafficLog)) {
    return { total: 0, session: 0, apiToken: 0, callback: 0, categories: [] };
  }
  const lines = fs.readFileSync(trafficLog, "utf8").trim().split(/\r?\n/).filter(Boolean);
  let total = 0;
  let session = 0;
  let apiToken = 0;
  let callback = 0;
  const catSet = new Set<string>();
  for (let i = 0; i < lines.length; i++) {
    try {
      const parsed = JSON.parse(lines[i]) as Record<string, unknown>;
      if (String(parsed?.username || "").toLowerCase() !== target) continue;
      total += 1;
      const cat = String(parsed.category || "");
      if (cat) catSet.add(cat);
      if (cat === "CALLBACK") {
        callback += 1;
      } else if (cat !== "WORKER") {
        const auth = String(parsed.authType || "");
        if (auth === "api_token") apiToken += 1;
        else if (!auth || auth === "session") session += 1;
      }
    } catch {
    }
  }
  return { total, session, apiToken, callback, categories: Array.from(catSet).sort() };
}

export async function readUserTrafficLogs(
  username: string,
  limit = 500,
  filters: UserTrafficLogFilters = {},
): Promise<Array<Record<string, unknown>>> {
  const target = username.trim().toLowerCase();
  const source = String(filters.source || "").trim();
  const tokenId = String(filters.tokenId || "").trim();
  const category = String(filters.category || "").trim();
  const method = String(filters.method || "").trim().toUpperCase();
  const q = String(filters.q || "").trim().toLowerCase();

  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const safeLimit = Math.max(1, Math.min(2000, Math.floor(limit)));
    const where: string[] = ["LOWER(username) = ?"];
    const params: unknown[] = [target];
    if (source === "session") {
      where.push("category NOT IN ('CALLBACK', 'WORKER') AND (auth_type IS NULL OR auth_type = '' OR auth_type = 'session')");
    } else if (source === "api_token") {
      where.push("auth_type = 'api_token'");
    } else if (source === "callback") {
      where.push("category = 'CALLBACK'");
    }
    if (tokenId && tokenId !== "ALL") {
      where.push("token_id = ?");
      params.push(tokenId);
    }
    if (category && category !== "ALL") {
      where.push("category = ?");
      params.push(category);
    }
    if (method && method !== "ALL") {
      where.push("method = ?");
      params.push(method);
    }
    if (q) {
      const like = `%${q}%`;
      where.push("(LOWER(path) LIKE ? OR LOWER(detail) LIKE ? OR LOWER(ip) LIKE ? OR LOWER(COALESCE(token_name, '')) LIKE ?)");
      params.push(like, like, like, like);
    }
    const [rows] = await pool.query(
      `SELECT ts, request_id, username, ip, category, method, path, status, detail, duration_ms, user_agent, auth_type, token_id, token_name
       FROM co_traffic_logs WHERE ${where.join(" AND ")} ORDER BY id DESC LIMIT ?`,
      [...params, safeLimit],
    );
    return Array.isArray(rows) ? (rows as Array<Record<string, unknown>>).map(mapTrafficRow) : [];
  }
  const { trafficLog } = dbPaths();
  if (!fs.existsSync(trafficLog)) return [];
  const lines = fs.readFileSync(trafficLog, "utf8").trim().split(/\r?\n/).filter(Boolean);
  const items: Array<Record<string, unknown>> = [];
  for (let i = lines.length - 1; i >= 0 && items.length < limit; i--) {
    try {
      const parsed = JSON.parse(lines[i]) as Record<string, unknown>;
      if (String(parsed?.username || "").toLowerCase() !== target) continue;
      const cat = String(parsed.category || "");
      const auth = String(parsed.authType || "");
      if (source === "session" && (cat === "CALLBACK" || cat === "WORKER" || (auth && auth !== "session"))) continue;
      if (source === "api_token" && auth !== "api_token") continue;
      if (source === "callback" && cat !== "CALLBACK") continue;
      if (tokenId && tokenId !== "ALL" && String(parsed.tokenId || "") !== tokenId) continue;
      if (category && category !== "ALL" && cat !== category) continue;
      if (method && method !== "ALL" && String(parsed.method || "").toUpperCase() !== method) continue;
      if (q) {
        const hay = `${parsed.path || ""} ${parsed.detail || ""} ${parsed.ip || ""} ${parsed.tokenName || ""}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      items.push(parsed);
    } catch {
    }
  }
  return items;
}

export async function clearTrafficLogs(): Promise<void> {
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    await pool.query("TRUNCATE TABLE co_traffic_logs");
    return;
  }
  const { trafficLog } = dbPaths();
  atomicWriteFile(trafficLog, "");
}

export function hashPassword(password: string, salt = crypto.randomBytes(16).toString("hex")) {
  const derived = crypto.pbkdf2Sync(String(password), salt, 100000, 32, "sha256").toString("hex");
  return { salt, hash: derived };
}

export function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  if (!salt || !expectedHash) return false;
  const derived = crypto.pbkdf2Sync(String(password), salt, 100000, 32, "sha256").toString("hex");
  const a = Buffer.from(derived, "hex");
  const b = Buffer.from(expectedHash, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function loadUsersDb(): Promise<{ users: UserRecord[] }> {
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const [rows] = await pool.query(
      "SELECT username, display_name, role, active, salt, password_hash, created_at, last_login_at FROM co_users",
    );
    const list = Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : [];
    return {
      users: list.map((r) => ({
        username: String(r.username),
        displayName: String(r.display_name || r.username),
        role: String(r.role || "operator"),
        active: Boolean(r.active),
        salt: String(r.salt || ""),
        passwordHash: String(r.password_hash || ""),
        createdAt: r.created_at ? String(r.created_at) : undefined,
        lastLoginAt: r.last_login_at ? String(r.last_login_at) : null,
      })),
    };
  }
  const { usersDb } = dbPaths();
  try {
    if (fs.existsSync(usersDb)) {
      const parsed = JSON.parse(fs.readFileSync(usersDb, "utf8"));
      if (parsed && Array.isArray(parsed.users)) {
        return parsed;
      }
    }
  } catch {
  }
  return { users: [] };
}

export async function saveUsersDb(db: { users: UserRecord[] }): Promise<void> {
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query("DELETE FROM co_users");
      for (const u of db.users) {
        await conn.execute(
          `INSERT INTO co_users (username, display_name, role, active, salt, password_hash, created_at, last_login_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            u.username,
            u.displayName || u.username,
            u.role || "operator",
            u.active === false ? 0 : 1,
            u.salt || "",
            u.passwordHash || "",
            u.createdAt || null,
            u.lastLoginAt || null,
          ],
        );
      }
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
    return;
  }
  const { usersDb } = dbPaths();
  atomicWriteFile(usersDb, JSON.stringify(db, null, 2));
}

function expandPermissionAliases(perms: string[], aliases: Record<string, string> = {}): string[] {
  const out = [...perms];
  for (const p of perms) {
    const canonical = aliases[p];
    if (canonical && !out.includes(canonical)) {
      out.push(canonical);
    }
  }
  return out;
}

export function resolveUserRole(user: { role: string }, rolesDb: RolesDbData) {
  const allowed = getAllPermissionsList(rolesDb);
  const aliases = rolesDb.permissionAliases || {};
  const roleObj = rolesDb.roles.find((r) => r.id === user.role);
  if (roleObj) {
    const base = sanitizePermissionsList(roleObj.permissions, rolesDb.customPermissions || [], allowed);
    return {
      roleId: roleObj.id,
      roleName: roleObj.name,
      permissions: expandPermissionAliases(base, aliases),
    };
  }
  const fallback = rolesDb.roles.find((r) => r.id === "operator") || rolesDb.roles[0];
  const base = fallback ? sanitizePermissionsList(fallback.permissions, rolesDb.customPermissions || [], allowed) : [];
  return {
    roleId: fallback ? fallback.id : "operator",
    roleName: fallback ? fallback.name : "Operator",
    permissions: expandPermissionAliases(base, aliases),
  };
}

export function getUserDir(username: string): string {
  const safe = String(username || "").replace(/[^a-z0-9_-]/gi, "");
  if (!safe) throw new Error("Invalid username");
  return path.join(dbPaths().usersRoot, safe);
}

export function ensureUserWorkspace(username: string): string {
  const dir = getUserDir(username);
  const subdirs = ["config", "data", "reports", "output", "jds", "documents", "writing-samples"];
  for (const sub of subdirs) {
    fs.mkdirSync(path.join(dir, sub), { recursive: true });
  }
  const appsPath = path.join(dir, "data", "applications.md");
  if (!fs.existsSync(appsPath)) {
    fs.writeFileSync(
      appsPath,
      `# Applications Tracker\n\n${TRACKER_DEFAULT_HEADER}\n${TRACKER_DEFAULT_SEPARATOR}\n`,
      "utf8",
    );
  } else {
    try {
      ensureTrackerNotesColumn(appsPath);
    } catch {}
  }
  const pipePath = path.join(dir, "data", "pipeline.md");
  if (!fs.existsSync(pipePath)) {
    fs.writeFileSync(
      pipePath,
      "# Pipeline Inbox\n\n| URL | Company | Role | Date |\n|-----|---------|------|------|\n",
      "utf8",
    );
  }
  const portalsPath = path.join(dir, "portals.yml");
  if (!fs.existsSync(portalsPath)) {
    fs.writeFileSync(
      portalsPath,
      [
        "title_filter:",
        "  positive: []",
        "  negative: []",
        "",
        "location_filter:",
        "  allow: []",
        "  block: []",
        "  always_allow: []",
        "  block_hard: []",
        "",
        "tracked_companies: []",
        "",
      ].join("\n"),
      "utf8",
    );
  }
  return dir;
}

export function resetUserWorkspace(username: string, opts?: { includeEnv?: boolean }): string {
  const dir = getUserDir(username);
  if (fs.existsSync(dir)) {
    const entries = fs.readdirSync(dir);
    for (const entry of entries) {
      if (!opts?.includeEnv && entry === ".env") continue;
      const full = path.join(dir, entry);
      fs.rmSync(full, { recursive: true, force: true });
    }
  }
  return ensureUserWorkspace(username);
}

function loadUserEnvFile(username: string): Record<string, string> {
  const envPath = path.join(getUserDir(username), ".env");
  const out: Record<string, string> = {};
  if (!fs.existsSync(envPath)) return out;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key) out[key] = val;
  }
  return out;
}

function writeUserEnvFile(username: string, envMap: Record<string, string>): void {
  const dir = ensureUserWorkspace(username);
  const envPath = path.join(dir, ".env");
  const lines = Object.entries(envMap).map(([k, v]) => `${k}=${JSON.stringify(v)}`);
  atomicWriteFile(envPath, lines.join("\n") + (lines.length ? "\n" : ""));
}

export function loadUserEnv(username: string): Record<string, string> {
  const cache = globalForCache.__coUserEnvCache;
  const hit = cache?.get(username.toLowerCase());
  if (hit && Date.now() - hit.ts < CACHE_TTL_MS) return hit.data;
  return loadUserEnvFile(username);
}

export async function loadUserEnvAsync(username: string): Promise<Record<string, string>> {
  const target = username.trim().toLowerCase();
  if (!isMysqlEnabled()) return loadUserEnvFile(target);
  if (!globalForCache.__coUserEnvCache) globalForCache.__coUserEnvCache = new Map();
  const hit = globalForCache.__coUserEnvCache.get(target);
  if (hit && Date.now() - hit.ts < CACHE_TTL_MS) return hit.data;

  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const [rows] = await pool.query("SELECT env_key, env_value FROM co_user_env WHERE username = ?", [target]);
  const list = Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : [];
  if (list.length === 0) {
    const localEnv = loadUserEnvFile(target);
    const entries = Object.entries(localEnv);
    if (entries.length > 0) {
      for (const [k, v] of entries) {
        await pool.execute(
          "INSERT IGNORE INTO co_user_env (username, env_key, env_value) VALUES (?, ?, ?)",
          [target, k, v],
        );
      }
    }
    globalForCache.__coUserEnvCache.set(target, { data: localEnv, ts: Date.now() });
    return localEnv;
  }
  const out: Record<string, string> = {};
  for (const r of list) {
    const k = String(r.env_key || "").trim();
    if (k) out[k] = String(r.env_value ?? "");
  }
  globalForCache.__coUserEnvCache.set(target, { data: out, ts: Date.now() });
  writeUserEnvFile(target, out);
  return out;
}

export function saveUserEnv(username: string, updates: Record<string, string>): void {
  const current = loadUserEnvFile(username);
  for (const [k, v] of Object.entries(updates)) {
    const cleanKey = k.trim();
    if (!/^[A-Z0-9_]+$/.test(cleanKey)) continue;
    if (v === "") {
      delete current[cleanKey];
    } else {
      current[cleanKey] = String(v).replace(/[\r\n]/g, "");
    }
  }
  writeUserEnvFile(username, current);
}

export async function saveUserEnvAsync(username: string, updates: Record<string, string>): Promise<void> {
  const target = username.trim().toLowerCase();
  if (!isMysqlEnabled()) {
    saveUserEnv(target, updates);
    return;
  }
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const current = { ...(await loadUserEnvAsync(target)) };
  for (const [k, v] of Object.entries(updates)) {
    const cleanKey = k.trim();
    if (!/^[A-Z0-9_]+$/.test(cleanKey)) continue;
    if (v === "") {
      delete current[cleanKey];
      await pool.execute("DELETE FROM co_user_env WHERE username = ? AND env_key = ?", [target, cleanKey]);
    } else {
      const cleanVal = String(v).replace(/[\r\n]/g, "");
      current[cleanKey] = cleanVal;
      await pool.execute(
        "INSERT INTO co_user_env (username, env_key, env_value) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE env_value = VALUES(env_value)",
        [target, cleanKey, cleanVal],
      );
    }
  }
  if (!globalForCache.__coUserEnvCache) globalForCache.__coUserEnvCache = new Map();
  globalForCache.__coUserEnvCache.set(target, { data: current, ts: Date.now() });
  writeUserEnvFile(target, current);
}

export async function bootstrapRolesAndUsers(): Promise<void> {
  if (!globalForCache.__coBootstrapped) {
    globalForCache.__coBootstrapped = (async () => {
      const { usersRoot } = dbPaths();
      fs.mkdirSync(usersRoot, { recursive: true });
      await loadMasterConfig();
      await loadRolesDb();
      const db = await loadUsersDb();
      if (db.users.length === 0) {
        const initialPass = (process.env.CAREER_OPS_UI_PASS || "rahasia123").trim() || "rahasia123";
        const { salt, hash } = hashPassword(initialPass);
        db.users.push({
          username: "admin",
          displayName: "Administrator",
          role: "admin",
          active: true,
          salt,
          passwordHash: hash,
          createdAt: new Date().toISOString(),
          lastLoginAt: null,
        });
        await saveUsersDb(db);
        ensureUserWorkspace("admin");
      }
    })().catch((err) => {
      globalForCache.__coBootstrapped = undefined;
      throw err;
    });
  }
  await globalForCache.__coBootstrapped;
}

export function loadSessions(): Record<string, { username: string; createdAt: number }> {
  const { sessionsDb } = dbPaths();
  try {
    if (fs.existsSync(sessionsDb)) {
      const parsed = JSON.parse(fs.readFileSync(sessionsDb, "utf8"));
      if (parsed && typeof parsed === "object") return parsed;
    }
  } catch {
  }
  return {};
}

export function saveSessions(sessions: Record<string, { username: string; createdAt: number }>): void {
  const { sessionsDb } = dbPaths();
  atomicWriteFile(sessionsDb, JSON.stringify(sessions, null, 2));
}

export async function createSession(username: string): Promise<string> {
  const sid = crypto.randomBytes(24).toString("hex");
  const now = Date.now();
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    await pool.execute("INSERT INTO co_sessions (sid, username, created_at) VALUES (?, ?, ?)", [sid, username, now]);
    return sid;
  }
  const sessions = loadSessions();
  sessions[sid] = { username, createdAt: now };
  saveSessions(sessions);
  return sid;
}

export async function deleteSession(sid: string): Promise<void> {
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    await pool.execute("DELETE FROM co_sessions WHERE sid = ?", [sid]);
    return;
  }
  const sessions = loadSessions();
  if (sessions[sid]) {
    delete sessions[sid];
    saveSessions(sessions);
  }
}

export async function authenticateCookie(sid: string | undefined | null): Promise<AuthenticatedUser | null> {
  await bootstrapRolesAndUsers();
  if (!sid) return null;

  let sessionUsername: string | null = null;
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const [rows] = await pool.query("SELECT username FROM co_sessions WHERE sid = ? LIMIT 1", [sid]);
    const row = Array.isArray(rows) ? (rows[0] as Record<string, unknown> | undefined) : undefined;
    sessionUsername = row?.username ? String(row.username) : null;
  } else {
    const sessions = loadSessions();
    sessionUsername = sessions[sid]?.username || null;
  }

  if (!sessionUsername) return null;

  const db = await loadUsersDb();
  const user = db.users.find((u) => u.username === sessionUsername);
  if (!user || user.active === false) {
    await deleteSession(sid);
    return null;
  }

  const rolesDb = await loadRolesDb();
  const resolved = resolveUserRole(user, rolesDb);
  const dataDir = ensureUserWorkspace(user.username);
  await syncUserTextFilesWithMysql(user.username);
  await syncUserFilesWithU3(user.username);
  const env = await loadUserEnvAsync(user.username);

  return {
    username: user.username,
    displayName: user.displayName || user.username,
    role: resolved.roleId,
    roleName: resolved.roleName,
    permissions: resolved.permissions,
    sid,
    dataDir,
    env,
  };
}

export interface ApiTokenRecord {
  id: string;
  name: string;
  username: string;
  tokenHash: string;
  prefix: string;
  acls: string[];
  expiresAt: string | null;
  active: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface PublicApiToken {
  id: string;
  name: string;
  username: string;
  prefix: string;
  acls: string[];
  expiresAt: string | null;
  active: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

function hashApiToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

function loadApiTokensDbFile(): { tokens: ApiTokenRecord[] } {
  const { apiTokensDb } = dbPaths();
  if (!fs.existsSync(apiTokensDb)) return { tokens: [] };
  try {
    const parsed = JSON.parse(fs.readFileSync(apiTokensDb, "utf8"));
    return { tokens: Array.isArray(parsed?.tokens) ? parsed.tokens : [] };
  } catch {
    return { tokens: [] };
  }
}

function saveApiTokensDbFile(db: { tokens: ApiTokenRecord[] }): void {
  const { apiTokensDb } = dbPaths();
  atomicWriteFile(apiTokensDb, JSON.stringify(db, null, 2));
}

function toPublicToken(t: ApiTokenRecord): PublicApiToken {
  return {
    id: t.id,
    name: t.name,
    username: t.username,
    prefix: t.prefix,
    acls: Array.isArray(t.acls) ? t.acls : [],
    expiresAt: t.expiresAt || null,
    active: t.active !== false,
    createdAt: t.createdAt,
    lastUsedAt: t.lastUsedAt || null,
  };
}

function mapTokenRow(r: Record<string, unknown>): ApiTokenRecord {
  return {
    id: String(r.id),
    name: String(r.name),
    username: String(r.username),
    tokenHash: String(r.token_hash),
    prefix: String(r.prefix),
    acls: parseJsonCol<string[]>(r.acls, []),
    expiresAt: r.expires_at ? String(r.expires_at) : null,
    active: Boolean(r.active),
    createdAt: String(r.created_at),
    lastUsedAt: r.last_used_at ? String(r.last_used_at) : null,
  };
}

export async function listUserApiTokens(username: string): Promise<PublicApiToken[]> {
  const target = username.trim().toLowerCase();
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const [rows] = await pool.query(
      "SELECT id, name, username, token_hash, prefix, acls, expires_at, active, created_at, last_used_at FROM co_api_tokens WHERE username = ? AND deleted_at IS NULL ORDER BY created_at DESC",
      [target],
    );
    return Array.isArray(rows) ? (rows as Array<Record<string, unknown>>).map((r) => toPublicToken(mapTokenRow(r))) : [];
  }
  const db = loadApiTokensDbFile();
  return db.tokens.filter((t) => t.username === target).map(toPublicToken);
}

export async function createApiToken(input: {
  username: string;
  name: string;
  acls: string[];
  expiresAt: string | null;
}): Promise<{ token: PublicApiToken; rawToken: string }> {
  const rawToken = `cops_tok_${crypto.randomBytes(24).toString("hex")}`;
  const record: ApiTokenRecord = {
    id: crypto.randomUUID(),
    name: input.name.trim() || "API Token",
    username: input.username.trim().toLowerCase(),
    tokenHash: hashApiToken(rawToken),
    prefix: rawToken.slice(0, 16),
    acls: [...new Set(input.acls.map((a) => String(a).trim()).filter(Boolean))],
    expiresAt: input.expiresAt || null,
    active: true,
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
  };
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    await pool.execute(
      `INSERT INTO co_api_tokens (id, name, username, token_hash, prefix, acls, expires_at, active, created_at, last_used_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        record.id,
        record.name,
        record.username,
        record.tokenHash,
        record.prefix,
        JSON.stringify(record.acls),
        record.expiresAt,
        1,
        record.createdAt,
        null,
      ],
    );
    return { token: toPublicToken(record), rawToken };
  }
  const db = loadApiTokensDbFile();
  db.tokens.unshift(record);
  saveApiTokensDbFile(db);
  return { token: toPublicToken(record), rawToken };
}

export async function updateUserApiToken(
  username: string,
  id: string,
  patch: { name?: string; acls?: string[]; expiresAt?: string | null; active?: boolean },
): Promise<PublicApiToken | null> {
  const targetUser = username.trim().toLowerCase();
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const [rows] = await pool.query(
      "SELECT id, name, username, token_hash, prefix, acls, expires_at, active, created_at, last_used_at FROM co_api_tokens WHERE id = ? AND username = ? AND deleted_at IS NULL LIMIT 1",
      [id, targetUser],
    );
    const row = Array.isArray(rows) ? (rows[0] as Record<string, unknown> | undefined) : undefined;
    if (!row) return null;
    const item = mapTokenRow(row);
    if (typeof patch.name === "string" && patch.name.trim()) item.name = patch.name.trim();
    if (Array.isArray(patch.acls)) item.acls = [...new Set(patch.acls.map((a) => String(a).trim()).filter(Boolean))];
    if (patch.expiresAt !== undefined) item.expiresAt = patch.expiresAt || null;
    if (typeof patch.active === "boolean") item.active = patch.active;
    await pool.execute(
      "UPDATE co_api_tokens SET name = ?, acls = ?, expires_at = ?, active = ? WHERE id = ? AND username = ? AND deleted_at IS NULL",
      [item.name, JSON.stringify(item.acls), item.expiresAt, item.active ? 1 : 0, id, targetUser],
    );
    return toPublicToken(item);
  }
  const db = loadApiTokensDbFile();
  const item = db.tokens.find((t) => t.id === id && t.username === targetUser);
  if (!item) return null;
  if (typeof patch.name === "string" && patch.name.trim()) {
    item.name = patch.name.trim();
  }
  if (Array.isArray(patch.acls)) {
    item.acls = [...new Set(patch.acls.map((a) => String(a).trim()).filter(Boolean))];
  }
  if (patch.expiresAt !== undefined) {
    item.expiresAt = patch.expiresAt || null;
  }
  if (typeof patch.active === "boolean") {
    item.active = patch.active;
  }
  saveApiTokensDbFile(db);
  return toPublicToken(item);
}

export async function regenerateUserApiToken(
  username: string,
  id: string,
): Promise<{ token: PublicApiToken; rawToken: string } | null> {
  const targetUser = username.trim().toLowerCase();
  const rawToken = `cops_tok_${crypto.randomBytes(24).toString("hex")}`;
  const tokenHash = hashApiToken(rawToken);
  const prefix = rawToken.slice(0, 16);

  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const [rows] = await pool.query(
      "SELECT id, name, username, token_hash, prefix, acls, expires_at, active, created_at, last_used_at FROM co_api_tokens WHERE id = ? AND username = ? AND deleted_at IS NULL LIMIT 1",
      [id, targetUser],
    );
    const row = Array.isArray(rows) ? (rows[0] as Record<string, unknown> | undefined) : undefined;
    if (!row) return null;
    const item = mapTokenRow(row);
    item.tokenHash = tokenHash;
    item.prefix = prefix;
    await pool.execute(
      "UPDATE co_api_tokens SET token_hash = ?, prefix = ? WHERE id = ? AND username = ? AND deleted_at IS NULL",
      [tokenHash, prefix, id, targetUser],
    );
    return { token: toPublicToken(item), rawToken };
  }

  const db = loadApiTokensDbFile();
  const item = db.tokens.find((t) => t.id === id && t.username === targetUser);
  if (!item) return null;
  item.tokenHash = tokenHash;
  item.prefix = prefix;
  saveApiTokensDbFile(db);
  return { token: toPublicToken(item), rawToken };
}

export async function deleteUserApiToken(username: string, id: string): Promise<boolean> {
  const targetUser = username.trim().toLowerCase();
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const [res] = await pool.execute("UPDATE co_api_tokens SET deleted_at = NOW(), active = 0 WHERE id = ? AND username = ? AND deleted_at IS NULL", [id, targetUser]);
    return Number((res as { affectedRows?: number })?.affectedRows || 0) > 0;
  }
  const db = loadApiTokensDbFile();
  const before = db.tokens.length;
  db.tokens = db.tokens.filter((t) => !(t.id === id && t.username === targetUser));
  if (db.tokens.length === before) return false;
  saveApiTokensDbFile(db);
  return true;
}

export async function restoreUserApiToken(username: string, id: string): Promise<boolean> {
  const targetUser = username.trim().toLowerCase();
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const [res] = await pool.execute(
      "UPDATE co_api_tokens SET deleted_at = NULL, active = 1 WHERE id = ? AND username = ? AND deleted_at IS NOT NULL",
      [id, targetUser],
    );
    return Number((res as { affectedRows?: number })?.affectedRows || 0) > 0;
  }
  return false;
}

export async function authenticateApiToken(rawToken: string | undefined | null): Promise<{
  user: AuthenticatedUser;
  token: { id: string; name: string; prefix: string };
} | null> {
  await bootstrapRolesAndUsers();
  const clean = String(rawToken || "").trim();
  if (!clean || !clean.startsWith("cops_tok_")) return null;
  const hash = hashApiToken(clean);

  let tok: ApiTokenRecord | null = null;
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const [rows] = await pool.query(
      "SELECT id, name, username, token_hash, prefix, acls, expires_at, active, created_at, last_used_at FROM co_api_tokens WHERE token_hash = ? AND deleted_at IS NULL LIMIT 1",
      [hash],
    );
    const row = Array.isArray(rows) ? (rows[0] as Record<string, unknown> | undefined) : undefined;
    if (row) tok = mapTokenRow(row);
  } else {
    const db = loadApiTokensDbFile();
    tok = db.tokens.find((t) => t.tokenHash === hash) || null;
  }

  if (!tok || tok.active === false) return null;
  if (tok.expiresAt) {
    const exp = Date.parse(tok.expiresAt);
    if (!Number.isFinite(exp) || exp <= Date.now()) return null;
  }

  const usersDb = await loadUsersDb();
  const user = usersDb.users.find((u) => u.username === tok!.username);
  if (!user || user.active === false) return null;

  const rolesDb = await loadRolesDb();
  const resolved = resolveUserRole(user, rolesDb);
  const ownerUser = { role: resolved.roleId, permissions: resolved.permissions };
  const tokenAcls = Array.isArray(tok.acls) ? tok.acls : [];
  const expandedTokenAcls = expandPermissionAliases(tokenAcls, rolesDb.permissionAliases || {});
  const effectivePermissions = expandedTokenAcls.filter((perm) => hasPermission(ownerUser, perm));

  const nowIso = new Date().toISOString();
  if (!tok.lastUsedAt || Date.now() - Date.parse(tok.lastUsedAt) > 15_000) {
    if (isMysqlEnabled()) {
      const pool = getMysqlPool();
      void pool.execute("UPDATE co_api_tokens SET last_used_at = ? WHERE id = ?", [nowIso, tok.id]).catch(() => {});
    } else {
      const db = loadApiTokensDbFile();
      const targetTok = db.tokens.find((t) => t.id === tok!.id);
      if (targetTok) {
        targetTok.lastUsedAt = nowIso;
        saveApiTokensDbFile(db);
      }
    }
  }

  const dataDir = ensureUserWorkspace(user.username);
  await syncUserTextFilesWithMysql(user.username);
  await syncUserFilesWithU3(user.username);
  const env = await loadUserEnvAsync(user.username);

  return {
    user: {
      username: user.username,
      displayName: user.displayName || user.username,
      role: resolved.roleId === "admin" ? "api_token" : resolved.roleId,
      roleName: resolved.roleName,
      permissions: effectivePermissions,
      sid: `token:${tok.id}`,
      dataDir,
      env,
    },
    token: { id: tok.id, name: tok.name, prefix: tok.prefix },
  };
}

export function hasPermission(user: Pick<AuthenticatedUser, "role" | "permissions"> | null | undefined, perm: string): boolean {
  if (!user || !Array.isArray(user.permissions)) return false;
  const perms = user.permissions;
  if (perms.includes(perm)) return true;

  if (perm === "admin.panel.read") {
    return perms.some((p) => p.startsWith("admin."));
  }
  if (perm === "admin.users.detail_minimal") {
    return perms.includes("admin.users.detail_full") || perms.includes("admin.users.read");
  }
  return false;
}

export function mapRouteToPermission(pathname: string, method = "GET"): string | null {
  const m = method.toUpperCase();
  const isRead = m === "GET" || m === "HEAD";

  if (
    pathname === "/login" ||
    pathname.startsWith("/api/auth/") ||
    pathname === "/api/version" ||
    pathname === "/api/health"
  ) {
    return null;
  }

  if (pathname === "/admin/users" || pathname.startsWith("/admin/users/")) return "admin.users.read";
  if (pathname === "/admin/roles" || pathname.startsWith("/admin/roles/")) return "admin.roles.read";
  if (pathname === "/admin/settings" || pathname.startsWith("/admin/settings/")) return "admin.settings.read";
  if (pathname === "/admin/api-registry" || pathname.startsWith("/admin/api-registry/")) return "admin.api_docs.read";
  if (pathname.startsWith("/api/admin/api-registry")) return isRead ? "admin.api_docs.read" : "admin.settings.update";
  if (pathname === "/admin/prompts" || pathname.startsWith("/admin/prompts/")) return "admin.prompts.read";
  if (pathname === "/admin/prompt-guide" || pathname.startsWith("/admin/prompt-guide/")) return "admin.prompt_guide.read";
  if (pathname === "/admin/core-update" || pathname.startsWith("/admin/core-update/")) return "admin.core_update.read";
  if (pathname === "/admin/logs" || pathname.startsWith("/admin/logs/")) return "admin.traffic.read";
  if (pathname === "/admin/errors" || pathname.startsWith("/admin/errors/")) return "admin.errors.read";
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return "admin.panel.read";

  if (pathname.startsWith("/api/admin/users")) return isRead ? "admin.users.read" : "admin.users.update";
  if (pathname.startsWith("/api/admin/roles")) return isRead ? "admin.roles.read" : "admin.roles.update";
  if (pathname.startsWith("/api/admin/providers/test-quota")) return "admin.settings.test_quota";
  if (pathname.startsWith("/api/admin/self-heal")) return isRead ? "admin.settings_self_heal.read" : "admin.settings_self_heal.update";
  if (pathname.startsWith("/api/admin/storage-status")) return "admin.storage_telemetry.read";
  if (pathname.startsWith("/api/admin/mysql-backup")) return isRead ? "admin.storage_telemetry.read" : "admin.mysql_backup.sync";
  if (pathname.startsWith("/api/admin/server-control/logs")) return "admin.server_logs.read";
  if (pathname.startsWith("/api/admin/server-control/config")) return isRead ? "admin.server_panel.read" : "admin.server_master.manage";
  if (pathname.startsWith("/api/admin/server-control/commands")) return isRead ? "admin.server_panel.read" : "admin.server_scheduler.manage";
  if (pathname.startsWith("/api/admin/server-control/replication")) return isRead ? "admin.server_panel.read" : "admin.server_sync.execute";
  if (pathname.startsWith("/api/admin/server-control")) return "admin.server_panel.read";
  if (pathname.startsWith("/api/admin/log-sanitizer")) return isRead ? "admin.errors_sanitize.read" : "admin.errors_sanitize.update";
  if (pathname.startsWith("/api/admin/settings")) return isRead ? "admin.settings.read" : "admin.settings.update";
  if (pathname.startsWith("/api/admin/playground")) return isRead ? "admin.playground.read" : "admin.playground.update";
  if (pathname.startsWith("/api/admin/prompts")) return "admin.prompts.read";
  if (pathname.startsWith("/api/admin/prompt-guide")) return m === "POST" ? "admin.prompt_guide.create" : m === "DELETE" ? "admin.prompt_guide.delete" : isRead ? "admin.prompt_guide.read" : "admin.prompt_guide.update";
  if (pathname.startsWith("/api/admin/core-update/export")) return "admin.core_update.apply";
  if (pathname.startsWith("/api/admin/core-update/rules")) return isRead ? "admin.core_update.read" : "admin.core_update.apply";
  if (pathname.startsWith("/api/admin/core-update/history/") && m === "DELETE") return "admin.core_update.delete";
  if (pathname.startsWith("/api/admin/core-update")) return isRead ? "admin.core_update.read" : "admin.core_update.read";
  if (pathname.startsWith("/api/admin/logs")) return m === "DELETE" ? "admin.traffic.delete" : "admin.traffic.read";
  if (pathname.startsWith("/api/admin/errors")) return m === "DELETE" ? "admin.errors.delete" : m === "POST" ? "admin.errors.spool" : "admin.errors.read";

  if (pathname === "/api-docs" || pathname.startsWith("/api-docs/") || pathname.startsWith("/api/docs")) return "api.docs.read";
  if (pathname === "/api-tokens" || pathname.startsWith("/api-tokens/")) return "api.tokens.read";
  if (pathname.startsWith("/api/tokens")) {
    if (m === "POST") return "api.tokens.create";
    if (m === "PATCH" || m === "PUT") return "api.tokens.update";
    if (m === "DELETE") return "api.tokens.delete";
    return "api.tokens.read";
  }
  if (pathname === "/my-logs" || pathname.startsWith("/my-logs/") || pathname.startsWith("/api/my-logs")) return "api.my_logs.read";
  if (pathname.startsWith("/api/v1/tailored-cv") || pathname.startsWith("/api/v2/tailored-cv")) return "api.tailored_cv.execute";
  if (pathname.startsWith("/api/v1/application-kit") || pathname.startsWith("/api/v2/application-kit")) return "api.application_kit.execute";
  if (pathname.startsWith("/api/v1/cover-letter")) return "api.cover_letter.execute";
  if (pathname.startsWith("/api/v1/job-evaluation")) return "api.job_evaluation.execute";
  if (pathname.startsWith("/api/v1/form-answers")) return "api.form_answers.execute";
  if (pathname.startsWith("/api/v1/cv-ingest")) return "api.cv_ingest.execute";
  if (pathname.startsWith("/api/v1/cv-studio-rewrite")) return "api.cv_studio_rewrite.execute";
  if (pathname.startsWith("/api/v1/apply-prefill")) return "api.apply_prefill.execute";
  if (pathname.startsWith("/api/v1/assistant")) return "api.assistant.execute";
  if (pathname.startsWith("/api/v1/explore")) return "api.explore.execute";
  if (pathname.startsWith("/api/v1/portal-scan")) return "api.portal_scan.execute";
  if (pathname.startsWith("/api/v1/jobs")) return "api.jobs.read";

  if (pathname.startsWith("/files")) return "files.manager.read";
  if (pathname === "/api/fm" || pathname.startsWith("/api/fm/")) {
    return "files.manager.read";
  }

  if (pathname === "/" || pathname.startsWith("/api/stats") || pathname.startsWith("/api/whats-new") || pathname.startsWith("/api/usage")) {
    return "dashboard.today.read";
  }
  if (pathname.startsWith("/analytics")) {
    return "dashboard.analytics.read";
  }

  if (pathname.startsWith("/vacancies-insights")) return "intake.vacancies_insights.read";
  if (pathname.startsWith("/api/vacancies/insights")) return "intake.vacancies_insights.read";
  if (pathname.startsWith("/explore")) return "intake.explore.read";
  if (pathname.startsWith("/api/explore/add")) return "intake.explore.create";
  if (pathname.startsWith("/api/explore")) return "intake.explore.scan";

  if (pathname === "/webhook-profiles" || pathname.startsWith("/webhook-profiles/")) return "setup.webhook_profiles.read";
  if (pathname.startsWith("/api/webhook-types")) {
    if (m === "POST") return "setup.webhook_types.create";
    if (m === "PATCH" || m === "PUT") return "setup.webhook_types.update";
    if (m === "DELETE") return "setup.webhook_types.delete";
    return "setup.webhook_types.read";
  }
  if (pathname === "/api/webhook-profiles/preview") return "setup.webhook_profiles.read";
  if (pathname.startsWith("/api/webhook-profiles")) {
    if (m === "POST") return "setup.webhook_profiles.create";
    if (m === "PATCH" || m === "PUT") return "setup.webhook_profiles.update";
    if (m === "DELETE") return "setup.webhook_profiles.delete";
    return "setup.webhook_profiles.read";
  }
  if (pathname.startsWith("/scheduled-scans")) return "intake.scans.read";
  if (pathname.startsWith("/api/scheduled-jobs/") && pathname.endsWith("/run")) return "intake.scans.run";
  if (pathname.startsWith("/api/scheduled-jobs/queue")) return isRead ? "intake.scans.read" : "intake.scans.create";
  if (pathname.startsWith("/api/scheduled-jobs")) {
    if (m === "POST") return "intake.scans.create";
    if (m === "PATCH" || m === "PUT") return "intake.scans.update";
    if (m === "DELETE") return "intake.scans.delete";
    return "intake.scans.read";
  }
  if (pathname.startsWith("/api/scheduler")) return isRead ? "intake.scans.read" : "intake.scans.update";

  if (pathname.startsWith("/portals")) return "intake.portals.read";
  if (pathname.startsWith("/api/portals/vault/backoffice-config")) return isRead ? "portals.vault.read" : "portals.vault.update";
  if (pathname.startsWith("/api/portals/vault/") && pathname.endsWith("/action")) return "portals.vault.execute";
  if (pathname.startsWith("/api/portals/vault/")) {
    if (m === "DELETE") return "portals.vault.delete";
    return isRead ? "portals.vault.read" : "portals.vault.update";
  }
  if (pathname === "/api/portals/vault") return isRead ? "portals.vault.read" : "portals.vault.create";
  if (pathname.startsWith("/api/portals/scan")) return "intake.portals.scan";
  if (pathname.startsWith("/api/portals")) return isRead ? "intake.portals.read" : "intake.portals.update";

  if (pathname.startsWith("/workspace")) return "intake.workspace.read";
  if (pathname.startsWith("/api/application-kit")) return isRead ? "intake.workspace.read" : "intake.workspace.execute";
  if (pathname.startsWith("/api/jd") || pathname.startsWith("/api/inbox")) return "intake.workspace.execute";

  if (pathname.startsWith("/followups")) return "pipeline.followups.read";
  if (pathname.startsWith("/api/followups/log") || pathname.startsWith("/api/followups/override")) {
    return m === "DELETE" ? "pipeline.followups.delete" : m === "POST" ? "pipeline.followups.create" : "pipeline.followups.read";
  }
  if (pathname.startsWith("/api/followups/seed")) return "pipeline.followups.create";
  if (pathname.startsWith("/api/followups/cadence")) return isRead ? "pipeline.followups.read" : "pipeline.followups.update";
  if (pathname.startsWith("/api/followups")) return "pipeline.followups.read";

  if (pathname.startsWith("/apply") || pathname.endsWith("/apply")) return "pipeline.apply.read";
  if (pathname.startsWith("/api/apply")) return "pipeline.apply.execute";

  if (pathname.endsWith("/cv-studio")) return "docs.cv_studio.read";
  if (pathname.startsWith("/api/cv-studio")) return isRead ? "docs.cv_studio.read" : "docs.cv_studio.update";

  if (pathname.startsWith("/pipeline") || pathname.startsWith("/jobs")) return "pipeline.tracker.read";
  if (pathname.startsWith("/api/pipeline/capture")) return "pipeline.tracker.create";
  if (pathname.startsWith("/api/status") || pathname.startsWith("/api/role-change-radar")) return "pipeline.tracker.update";
  if (pathname.startsWith("/api/tracker/delete")) return "pipeline.tracker.delete";
  if (pathname.startsWith("/api/answers")) return isRead ? "pipeline.tracker.read" : "pipeline.tracker.update";
  if (
    pathname.startsWith("/api/pipeline") ||
    pathname.startsWith("/api/company-history") ||
    pathname.startsWith("/api/patterns") ||
    pathname.startsWith("/api/quiet-companies") ||
    pathname.startsWith("/api/report")
  ) {
    return "pipeline.tracker.read";
  }

  if (pathname.startsWith("/cv")) return "docs.cv.read";
  if (pathname.startsWith("/api/cv/ingest") || pathname.startsWith("/api/pdf-ready")) return "docs.cv.create";
  if (
    pathname.startsWith("/api/cv") ||
    pathname.startsWith("/api/cover-pdf") ||
    pathname.startsWith("/api/page-format") ||
    pathname.startsWith("/api/logo")
  ) {
    return isRead ? "docs.cv.read" : "docs.cv.update";
  }
  if (pathname.startsWith("/documents") || pathname.startsWith("/api/documents")) return "docs.documents.read";
  if (pathname.startsWith("/output")) return "docs.preparation.read";
  if (pathname.startsWith("/api/prep-progress")) return isRead ? "docs.preparation.read" : "docs.preparation.update";
  if (pathname.startsWith("/api/output") || pathname.startsWith("/api/upskill")) return "docs.preparation.read";
  if (pathname.startsWith("/templates")) return "docs.templates.read";
  if (pathname.startsWith("/api/templates/duplicate")) return "docs.templates.create";
  if (pathname.startsWith("/api/templates/delete")) return "docs.templates.delete";
  if (
    pathname.startsWith("/api/templates/file") ||
    pathname.startsWith("/api/templates/default") ||
    pathname.startsWith("/api/templates/rename")
  ) {
    return isRead ? "docs.templates.read" : "docs.templates.update";
  }
  if (pathname.startsWith("/api/templates")) return isRead ? "docs.templates.read" : "docs.templates.update";

  if (pathname.startsWith("/ai-settings") || pathname.startsWith("/api/ai-usage")) return "setup.ai_usage.read";
  if (pathname.startsWith("/prompts")) return "setup.prompts.read";
  if (pathname.startsWith("/api/prompts/guide")) return "setup.prompt_guide.read";
  if (pathname.startsWith("/api/prompts/playground/run")) return "prompts.playground.execute";
  if (pathname.startsWith("/api/prompts/playground/")) return isRead ? "prompts.playground.read" : m === "DELETE" ? "prompts.playground.delete" : "prompts.playground.update";
  if (pathname.startsWith("/api/prompts/playground")) return m === "POST" ? "prompts.playground.create" : "prompts.playground.read";
  if (pathname.startsWith("/api/prompts/compare")) return isRead ? "setup.prompts.read" : "setup.prompts.update";
  if (pathname.startsWith("/api/prompts")) return "setup.prompts.read";
  if (pathname.startsWith("/api/setup/apikeys")) return isRead ? "setup.apikeys.read" : "setup.apikeys.update";
  if (pathname.startsWith("/api/providers/test-quota")) return "setup.providers.test_quota";
  if (pathname.startsWith("/api/providers")) {
    if (m === "POST") return "setup.providers.create";
    if (m === "DELETE") return "setup.providers.delete";
    return "setup.providers.read";
  }
  if (pathname.startsWith("/api/models")) {
    if (m === "POST") return "setup.models.create";
    if (m === "DELETE") return "setup.models.delete";
    return "setup.models.read";
  }
  if (pathname.startsWith("/personalization")) return "setup.personalization.read";
  if (pathname.startsWith("/api/personalization") || pathname.startsWith("/api/memory") || pathname.startsWith("/api/linkedin-import")) {
    return isRead ? "setup.personalization.read" : "setup.personalization.update";
  }
  if (pathname.startsWith("/config")) return "setup.config.read";
  if (pathname.startsWith("/api/workspace/reset")) return "setup.config.delete";
  if (pathname.startsWith("/api/profile") || pathname.startsWith("/api/appearance")) {
    return isRead ? "setup.config.read" : "setup.config.update";
  }
  if (pathname.startsWith("/api/setup")) return isRead ? "setup.config.read" : "setup.config.update";

  if (pathname.startsWith("/api/assistant/chats")) {
    if (m === "DELETE") return "agent.assistant.delete";
    if (m === "PUT" || m === "POST") return "agent.assistant.execute";
    return "agent.assistant.read";
  }
  if (pathname.startsWith("/api/assistant")) return isRead ? "agent.assistant.read" : "agent.assistant.execute";
  if (pathname.startsWith("/api/run")) return "agent.worker.run";

  if (pathname.startsWith("/api/doctor") || pathname.startsWith("/api/clis") || pathname.startsWith("/api/keyword-match")) {
    return "scripts.cli.read";
  }

  return "dashboard.today.read";
}
