import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { readActivePrimaryDatabaseProfile } from "@/lib/server-control-active";

const globalForMysql = globalThis as typeof globalThis & {
  __coMysqlPool?: mysql.Pool;
  __coMysqlPoolKey?: string;
  __coMysqlSchemaReady?: Promise<void>;
  __coMysqlEnvLoaded?: boolean;
};

function loadMysqlEnvOnce(): void {
  if (globalForMysql.__coMysqlEnvLoaded) return;
  globalForMysql.__coMysqlEnvLoaded = true;
  try {
    const root = resolveCodeRoot(process.cwd(), process.env);
    const envPath = path.join(root, ".env.mysql");
    if (!fs.existsSync(envPath)) return;
    for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, "");
      if (k && !(k in process.env)) {
        process.env[k] = v;
      }
    }
  } catch {
  }
}

export function isMysqlEnabled(): boolean {
  loadMysqlEnvOnce();
  if (process.env.CAREER_OPS_STORAGE === "file") return false;
  if (process.env.CAREER_OPS_STORAGE === "mysql") return true;
  if (readActivePrimaryDatabaseProfile()) return true;
  return Boolean(process.env.MYSQL_URL || process.env.CAREER_OPS_MYSQL_URL || process.env.MYSQL_HOST);
}

export function getActiveMysqlSource(): {
  source: "profile" | "env";
  profileId: string | null;
  host: string;
  database: string;
  sslMode: string;
} {
  loadMysqlEnvOnce();
  const active = readActivePrimaryDatabaseProfile();
  if (active) {
    return {
      source: "profile",
      profileId: active.id,
      host: active.host,
      database: active.database,
      sslMode: active.sslMode,
    };
  }
  const envOpts = buildPoolOptions();
  return {
    source: "env",
    profileId: null,
    host: String(envOpts.host || "127.0.0.1"),
    database: String(envOpts.database || "career_ops"),
    sslMode: (process.env.MYSQL_SSL || "env").trim().toLowerCase() || "env",
  };
}

function buildPoolOptions(): mysql.PoolOptions {
  const rawUrl = (process.env.MYSQL_URL || process.env.CAREER_OPS_MYSQL_URL || "").trim();
  let host = process.env.MYSQL_HOST || "127.0.0.1";
  let port = Number(process.env.MYSQL_PORT || "3306");
  let user = process.env.MYSQL_USER || "career_ops";
  let password = process.env.MYSQL_PASSWORD || "";
  let database = process.env.MYSQL_DATABASE || "career_ops";
  let sslMode = (process.env.MYSQL_SSL || "").trim().toUpperCase();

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
    } catch {
    }
  }

  const opts: mysql.PoolOptions = {
    host,
    port,
    user,
    password,
    database,
    waitForConnections: true,
    connectionLimit: Number(process.env.MYSQL_POOL_SIZE || "5"),
    enableKeepAlive: true,
    connectTimeout: 10_000,
    timezone: "Z",
  };

  const caPath = (process.env.MYSQL_SSL_CA || "").trim();
  if (caPath && fs.existsSync(caPath)) {
    opts.ssl = { ca: fs.readFileSync(caPath, "utf8"), rejectUnauthorized: true };
  } else if (sslMode === "REQUIRED" || sslMode === "TRUE" || sslMode === "1") {
    opts.ssl = { rejectUnauthorized: false };
  } else if (sslMode === "VERIFY_CA" || sslMode === "VERIFY_IDENTITY") {
    opts.ssl = { rejectUnauthorized: true };
  }

  return opts;
}

export function getMysqlPool(): mysql.Pool {
  loadMysqlEnvOnce();
  const active = readActivePrimaryDatabaseProfile();
  const nextKey = active ? active.signature : "env:default";
  if (!globalForMysql.__coMysqlPool || globalForMysql.__coMysqlPoolKey !== nextKey) {
    const prevPool = globalForMysql.__coMysqlPool;
    const poolOpts: mysql.PoolOptions = active
      ? {
          host: active.host,
          port: active.port,
          user: active.user,
          password: active.password,
          database: active.database,
          waitForConnections: true,
          connectionLimit: active.poolSize,
          enableKeepAlive: true,
          connectTimeout: 10_000,
          timezone: "Z",
          ...(active.ssl ? { ssl: active.ssl } : {}),
        }
      : buildPoolOptions();
    globalForMysql.__coMysqlPool = mysql.createPool(poolOpts);
    globalForMysql.__coMysqlPoolKey = nextKey;
    globalForMysql.__coMysqlSchemaReady = undefined;
    if (prevPool) {
      void prevPool.end().catch(() => {});
    }
  }
  return globalForMysql.__coMysqlPool;
}

export async function ensureMysqlSchema(): Promise<void> {
  if (!globalForMysql.__coMysqlSchemaReady) {
    globalForMysql.__coMysqlSchemaReady = (async () => {
      const pool = getMysqlPool();
      const stmts = [
        `CREATE TABLE IF NOT EXISTS co_users (
          username VARCHAR(64) NOT NULL PRIMARY KEY,
          display_name VARCHAR(128) NOT NULL DEFAULT '',
          role VARCHAR(64) NOT NULL DEFAULT 'operator',
          active TINYINT(1) NOT NULL DEFAULT 1,
          salt VARCHAR(128) NOT NULL,
          password_hash VARCHAR(256) NOT NULL,
          created_at VARCHAR(64) NULL,
          last_login_at VARCHAR(64) NULL,
          deleted_at TIMESTAMP NULL DEFAULT NULL,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_roles (
          id VARCHAR(64) NOT NULL PRIMARY KEY,
          name VARCHAR(128) NOT NULL,
          description TEXT NULL,
          is_system TINYINT(1) NOT NULL DEFAULT 0,
          permissions JSON NOT NULL,
          deleted_at TIMESTAMP NULL DEFAULT NULL,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_meta (
          meta_key VARCHAR(64) NOT NULL PRIMARY KEY,
          meta_value JSON NOT NULL,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_sessions (
          sid VARCHAR(128) NOT NULL PRIMARY KEY,
          username VARCHAR(64) NOT NULL,
          created_at BIGINT NOT NULL,
          INDEX idx_co_sessions_username (username)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_api_tokens (
          id VARCHAR(64) NOT NULL PRIMARY KEY,
          name VARCHAR(128) NOT NULL,
          username VARCHAR(64) NOT NULL,
          token_hash VARCHAR(128) NOT NULL,
          prefix VARCHAR(32) NOT NULL,
          acls JSON NOT NULL,
          expires_at VARCHAR(64) NULL,
          active TINYINT(1) NOT NULL DEFAULT 1,
          created_at VARCHAR(64) NOT NULL,
          last_used_at VARCHAR(64) NULL,
          deleted_at TIMESTAMP NULL DEFAULT NULL,
          UNIQUE KEY uq_co_api_tokens_hash (token_hash),
          INDEX idx_co_api_tokens_username (username)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_traffic_logs (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          ts VARCHAR(64) NOT NULL,
          username VARCHAR(64) NOT NULL,
          ip VARCHAR(128) NOT NULL DEFAULT '-',
          category VARCHAR(32) NOT NULL DEFAULT 'API',
          method VARCHAR(16) NOT NULL DEFAULT 'GET',
          path VARCHAR(300) NOT NULL DEFAULT '/',
          status INT NOT NULL DEFAULT 200,
          detail VARCHAR(300) NOT NULL DEFAULT '',
          duration_ms INT NULL,
          user_agent VARCHAR(160) NULL,
          auth_type VARCHAR(32) NULL,
          token_id VARCHAR(64) NULL,
          token_name VARCHAR(128) NULL,
          request_id VARCHAR(64) NULL,
          INDEX idx_co_traffic_ts (ts),
          INDEX idx_co_traffic_user_ts (username, ts),
          INDEX idx_co_traffic_req (request_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_error_logs (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          ts VARCHAR(64) NOT NULL,
          request_id VARCHAR(64) NULL,
          username VARCHAR(64) NOT NULL DEFAULT 'system',
          ip VARCHAR(128) NOT NULL DEFAULT '-',
          source VARCHAR(32) NOT NULL DEFAULT 'api',
          method VARCHAR(16) NOT NULL DEFAULT 'GET',
          path VARCHAR(300) NOT NULL DEFAULT '/',
          status INT NOT NULL DEFAULT 500,
          error_name VARCHAR(128) NOT NULL DEFAULT 'Error',
          error_message VARCHAR(1000) NOT NULL DEFAULT '',
          file_name VARCHAR(300) NULL,
          line_number INT NULL,
          column_number INT NULL,
          function_name VARCHAR(160) NULL,
          stack_trace MEDIUMTEXT NULL,
          context_json MEDIUMTEXT NULL,
          INDEX idx_co_err_ts (ts),
          INDEX idx_co_err_req (request_id),
          INDEX idx_co_err_user_ts (username, ts)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_permissions (
          id VARCHAR(64) NOT NULL PRIMARY KEY,
          description VARCHAR(255) NOT NULL DEFAULT '',
          is_system TINYINT(1) NOT NULL DEFAULT 0,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_user_env (
          username VARCHAR(64) NOT NULL,
          env_key VARCHAR(64) NOT NULL,
          env_value TEXT NOT NULL,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          PRIMARY KEY (username, env_key)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_user_ai_config (
          username VARCHAR(64) NOT NULL PRIMARY KEY,
          providers JSON NOT NULL,
          models JSON NOT NULL,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_user_templates (
          username VARCHAR(64) NOT NULL,
          kind VARCHAR(16) NOT NULL,
          name VARCHAR(64) NOT NULL,
          rel_path VARCHAR(255) NOT NULL,
          is_default TINYINT(1) NOT NULL DEFAULT 0,
          size_bytes INT NOT NULL DEFAULT 0,
          updated_at_ms BIGINT NOT NULL,
          PRIMARY KEY (username, kind, name)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_user_text_files (
          username VARCHAR(64) NOT NULL,
          rel_path VARCHAR(255) NOT NULL,
          content MEDIUMTEXT NOT NULL,
          updated_at_ms BIGINT NOT NULL,
          PRIMARY KEY (username, rel_path)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_webhook_profiles (
          id VARCHAR(64) NOT NULL PRIMARY KEY,
          username VARCHAR(64) NOT NULL,
          name VARCHAR(120) NOT NULL,
          callback_url TEXT NOT NULL,
          callback_token_encrypted TEXT NULL,
          has_callback_token TINYINT(1) NOT NULL DEFAULT 0,
          delivery_mode VARCHAR(16) NOT NULL DEFAULT 'per_run',
          match_policy VARCHAR(16) NOT NULL DEFAULT 'new_only',
          notify_on_empty TINYINT(1) NOT NULL DEFAULT 0,
          transform_json JSON NULL,
          module_tags JSON NULL,
          is_active TINYINT(1) NOT NULL DEFAULT 1,
          sync_version BIGINT NOT NULL DEFAULT 0,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          INDEX idx_co_wh_prof_user (username, is_active)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_webhook_types (
          id VARCHAR(64) NOT NULL PRIMARY KEY,
          username VARCHAR(64) NOT NULL,
          type_group VARCHAR(16) NOT NULL,
          code VARCHAR(64) NOT NULL,
          label VARCHAR(120) NOT NULL,
          description VARCHAR(255) NOT NULL DEFAULT '',
          is_active TINYINT(1) NOT NULL DEFAULT 1,
          is_system TINYINT(1) NOT NULL DEFAULT 0,
          display_order INT NOT NULL DEFAULT 0,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          UNIQUE KEY uq_co_wh_types_user_group_code (username, type_group, code),
          INDEX idx_co_wh_types_user_group (username, type_group, display_order)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_scheduled_jobs (
          id VARCHAR(64) NOT NULL PRIMARY KEY,
          username VARCHAR(64) NOT NULL,
          name VARCHAR(120) NOT NULL,
          engine VARCHAR(32) NOT NULL DEFAULT 'full',
          status VARCHAR(32) NOT NULL DEFAULT 'active',
          every_val INT NOT NULL DEFAULT 1,
          unit VARCHAR(16) NOT NULL DEFAULT 'hours',
          timezone VARCHAR(80) NOT NULL DEFAULT 'UTC',
          start_at VARCHAR(64) NOT NULL,
          next_run_at VARCHAR(64) NULL,
          last_run_at VARCHAR(64) NULL,
          payload JSON NOT NULL,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          INDEX idx_co_sched_user (username, status),
          INDEX idx_co_sched_next (status, next_run_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_job_queue (
          id VARCHAR(64) NOT NULL PRIMARY KEY,
          job_id VARCHAR(64) NOT NULL,
          username VARCHAR(64) NOT NULL,
          status VARCHAR(32) NOT NULL DEFAULT 'pending',
          attempts INT NOT NULL DEFAULT 0,
          max_attempts INT NOT NULL DEFAULT 3,
          worker_host VARCHAR(128) NULL,
          payload JSON NOT NULL,
          last_error TEXT NULL,
          available_at BIGINT NOT NULL,
          reserved_at BIGINT NULL,
          finished_at BIGINT NULL,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_co_queue_status_avail (status, available_at),
          INDEX idx_co_queue_job (job_id, status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_ai_usage (
          username VARCHAR(64) NOT NULL PRIMARY KEY,
          total_tokens BIGINT NOT NULL DEFAULT 0,
          input_tokens BIGINT NOT NULL DEFAULT 0,
          output_tokens BIGINT NOT NULL DEFAULT 0,
          total_usd DOUBLE NOT NULL DEFAULT 0,
          total_idr DOUBLE NOT NULL DEFAULT 0,
          requests BIGINT NOT NULL DEFAULT 0,
          last_provider VARCHAR(64) NOT NULL DEFAULT '',
          last_model VARCHAR(128) NOT NULL DEFAULT '',
          updated_at VARCHAR(40) DEFAULT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_ai_usage_models (
          username VARCHAR(64) NOT NULL,
          provider VARCHAR(64) NOT NULL,
          model VARCHAR(128) NOT NULL,
          total_tokens BIGINT NOT NULL DEFAULT 0,
          input_tokens BIGINT NOT NULL DEFAULT 0,
          output_tokens BIGINT NOT NULL DEFAULT 0,
          total_usd DOUBLE NOT NULL DEFAULT 0,
          total_idr DOUBLE NOT NULL DEFAULT 0,
          requests BIGINT NOT NULL DEFAULT 0,
          cost_source VARCHAR(16) NOT NULL DEFAULT 'estimated',
          updated_at VARCHAR(40) DEFAULT NULL,
          PRIMARY KEY (username, provider, model),
          INDEX idx_co_ai_models_user (username, total_tokens)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_job_runs (
          id VARCHAR(64) NOT NULL PRIMARY KEY,
          queue_id VARCHAR(64) NULL,
          job_id VARCHAR(64) NOT NULL,
          username VARCHAR(64) NOT NULL,
          worker_host VARCHAR(128) NOT NULL DEFAULT '',
          status VARCHAR(32) NOT NULL DEFAULT 'running',
          roles_found INT NOT NULL DEFAULT 0,
          attempt INT NOT NULL DEFAULT 1,
          duration_ms INT NULL,
          stdout_tail MEDIUMTEXT NULL,
          error_message TEXT NULL,
          started_at VARCHAR(64) NOT NULL,
          finished_at VARCHAR(64) NULL,
          INDEX idx_co_runs_user_started (username, started_at),
          INDEX idx_co_runs_job (job_id, started_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_scheduler_heartbeat (
          worker_host VARCHAR(128) NOT NULL PRIMARY KEY,
          last_tick_at BIGINT NOT NULL,
          last_tick_iso VARCHAR(40) NOT NULL,
          status VARCHAR(32) NOT NULL DEFAULT 'ok',
          last_error TEXT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_user_provider_quota_cache (
          username VARCHAR(64) NOT NULL,
          provider_id VARCHAR(64) NOT NULL,
          source_mode VARCHAR(32) NOT NULL DEFAULT 'none',
          status VARCHAR(24) NOT NULL DEFAULT 'ok',
          unit VARCHAR(16) NOT NULL DEFAULT 'TOKENS',
          total_value DECIMAL(18,6) NULL,
          used_value DECIMAL(18,6) NULL,
          remaining_value DECIMAL(18,6) NULL,
          percent_used DECIMAL(6,2) NULL,
          reset_at VARCHAR(64) NULL,
          raw_meta_json JSON NULL,
          error_message VARCHAR(255) NULL,
          fetched_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          expires_at TIMESTAMP NOT NULL,
          PRIMARY KEY (username, provider_id),
          INDEX idx_co_quota_expires (expires_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_api_endpoint_settings (
          endpoint_key VARCHAR(191) NOT NULL PRIMARY KEY,
          enabled TINYINT(1) NOT NULL DEFAULT 1,
          allow_token_access TINYINT(1) NOT NULL DEFAULT 1,
          show_in_docs TINYINT(1) NOT NULL DEFAULT 1,
          deprecated TINYINT(1) NOT NULL DEFAULT 0,
          deprecation_message TEXT NULL,
          sunset_at VARCHAR(64) NULL,
          successor_path VARCHAR(191) NULL,
          custom_summary VARCHAR(255) NULL,
          custom_description TEXT NULL,
          custom_request_body LONGTEXT NULL,
          custom_responses LONGTEXT NULL,
          custom_parameters LONGTEXT NULL,
          allow_sync_mode TINYINT(1) NOT NULL DEFAULT 1,
          sync_disabled_message TEXT NULL,
          updated_by VARCHAR(120) NULL,
          updated_at BIGINT NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_portal_extractions (
          id VARCHAR(191) NOT NULL PRIMARY KEY,
          owner_username VARCHAR(120) NOT NULL,
          portal_id VARCHAR(80) NOT NULL,
          portal_name VARCHAR(160) NOT NULL,
          careers_url TEXT NOT NULL,
          provider VARCHAR(64) NOT NULL DEFAULT 'generic-web',
          enabled TINYINT(1) NOT NULL DEFAULT 1,
          extraction_mode VARCHAR(32) NOT NULL DEFAULT 'schema',
          extraction_version INT NOT NULL DEFAULT 1,
          extraction_json LONGTEXT NOT NULL,
          updated_at BIGINT NOT NULL,
          UNIQUE KEY uq_co_portal_ext_owner_portal (owner_username, portal_id),
          INDEX idx_co_portal_ext_owner (owner_username)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_prompt_guide_items (
          id VARCHAR(64) NOT NULL PRIMARY KEY,
          tab_key VARCHAR(40) NOT NULL,
          tab_label VARCHAR(80) NOT NULL,
          item_type VARCHAR(20) NOT NULL DEFAULT 'card',
          title VARCHAR(200) NOT NULL,
          content_md LONGTEXT NULL,
          meta_json LONGTEXT NULL,
          sort_order INT NOT NULL DEFAULT 0,
          is_published TINYINT(1) NOT NULL DEFAULT 1,
          updated_by VARCHAR(120) NULL,
          updated_at BIGINT NOT NULL,
          INDEX idx_co_prompt_guide_tab (tab_key, sort_order)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_core_update_history (
          id VARCHAR(64) NOT NULL PRIMARY KEY,
          local_version VARCHAR(40) NOT NULL,
          upstream_version VARCHAR(40) NOT NULL,
          upstream_sha VARCHAR(64) NULL,
          selected_files_json LONGTEXT NOT NULL,
          stats_json LONGTEXT NULL,
          patch_filename VARCHAR(191) NOT NULL,
          u3_key VARCHAR(255) NULL,
          patch_size_bytes INT NULL,
          created_by VARCHAR(120) NULL,
          created_at BIGINT NOT NULL,
          INDEX idx_co_core_upd_created (created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_core_update_rules (
          pattern VARCHAR(191) NOT NULL PRIMARY KEY,
          rule_type VARCHAR(16) NOT NULL,
          note VARCHAR(255) NULL,
          updated_by VARCHAR(120) NULL,
          updated_at BIGINT NOT NULL,
          INDEX idx_co_core_upd_rules_type (rule_type)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_user_portals (
          id VARCHAR(64) NOT NULL PRIMARY KEY,
          owner_username VARCHAR(120) NOT NULL,
          portal_key VARCHAR(64) NOT NULL,
          display_name VARCHAR(120) NOT NULL,
          careers_url TEXT NOT NULL,
          provider VARCHAR(64) NOT NULL DEFAULT '',
          enabled TINYINT(1) NOT NULL DEFAULT 1,
          synced_at BIGINT NOT NULL,
          UNIQUE KEY uq_co_user_portal_owner_key (owner_username, portal_key),
          INDEX idx_co_user_portal_owner (owner_username)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_user_portals_config (
          owner_username VARCHAR(120) NOT NULL PRIMARY KEY,
          yaml_content MEDIUMTEXT NOT NULL,
          content_hash VARCHAR(64) NOT NULL,
          updated_at BIGINT NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_portal_credentials (
          id VARCHAR(64) NOT NULL PRIMARY KEY,
          owner_username VARCHAR(120) NOT NULL,
          user_portal_id VARCHAR(64) NULL,
          portal_key VARCHAR(64) NOT NULL,
          display_name VARCHAR(120) NOT NULL,
          login_url TEXT NOT NULL,
          explore_url TEXT NOT NULL,
          auth_type VARCHAR(32) NOT NULL DEFAULT 'none',
          username VARCHAR(180) NOT NULL DEFAULT '',
          encrypted_password TEXT NULL,
          strategy VARCHAR(32) NOT NULL DEFAULT 'api_replay',
          title_keywords_json TEXT NULL,
          location_keywords_json TEXT NULL,
          health_status VARCHAR(32) NOT NULL DEFAULT 'STALE',
          enabled TINYINT(1) NOT NULL DEFAULT 1,
          explore_interval_minutes INT NOT NULL DEFAULT 360,
          next_explore_at BIGINT NULL,
          last_success_at BIGINT NULL,
          created_at BIGINT NOT NULL,
          updated_at BIGINT NOT NULL,
          UNIQUE KEY uq_co_portal_owner_key (owner_username, portal_key),
          INDEX idx_co_portal_owner_status (owner_username, health_status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_portal_sessions (
          portal_id VARCHAR(64) NOT NULL PRIMARY KEY,
          owner_username VARCHAR(120) NOT NULL,
          encrypted_storage_state LONGTEXT NULL,
          captured_endpoints_json TEXT NULL,
          headers_template_json TEXT NULL,
          field_mapping_json TEXT NULL,
          previous_config_json LONGTEXT NULL,
          mock_fixture_json LONGTEXT NULL,
          expires_at BIGINT NULL,
          last_verified_at BIGINT NULL,
          last_login_at BIGINT NULL,
          last_error_type VARCHAR(64) NULL,
          last_error_message TEXT NULL,
          consecutive_failures INT NOT NULL DEFAULT 0,
          cooldown_until BIGINT NULL,
          jobs_found_last_run INT NOT NULL DEFAULT 0,
          updated_at BIGINT NOT NULL,
          INDEX idx_co_portal_sess_owner (owner_username)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_portal_discovered_jobs (
          id VARCHAR(64) NOT NULL PRIMARY KEY,
          owner_username VARCHAR(120) NOT NULL,
          portal_id VARCHAR(64) NOT NULL,
          portal_key VARCHAR(64) NOT NULL,
          job_hash CHAR(64) NOT NULL,
          title VARCHAR(240) NOT NULL,
          company VARCHAR(180) NOT NULL DEFAULT '',
          location VARCHAR(180) NOT NULL DEFAULT '',
          apply_url TEXT NOT NULL,
          description_text LONGTEXT NULL,
          internal_status VARCHAR(32) NOT NULL DEFAULT 'NEW',
          backoffice_check_status VARCHAR(32) NOT NULL DEFAULT 'SKIPPED',
          evaluate_queue_id VARCHAR(64) NULL,
          webhook_status VARCHAR(32) NOT NULL DEFAULT 'SKIPPED',
          created_at BIGINT NOT NULL,
          updated_at BIGINT NOT NULL,
          UNIQUE KEY uq_co_portal_job_owner_hash (owner_username, job_hash),
          INDEX idx_co_portal_job_owner_created (owner_username, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        // co_user_backoffice_config retired in 0.141.34 (unified into co_webhook_profiles)
        `CREATE TABLE IF NOT EXISTS co_scheduled_scan_breakdowns (
          id BIGINT AUTO_INCREMENT PRIMARY KEY,
          run_id VARCHAR(120) NOT NULL,
          job_id VARCHAR(120) NOT NULL,
          username VARCHAR(64) NOT NULL,
          company VARCHAR(255) NOT NULL DEFAULT '',
          title VARCHAR(500) NOT NULL DEFAULT '',
          location VARCHAR(255) NOT NULL DEFAULT '',
          portal VARCHAR(255) NOT NULL DEFAULT '',
          url TEXT NULL,
          status VARCHAR(32) NOT NULL DEFAULT 'skipped_title',
          reason VARCHAR(255) NOT NULL DEFAULT '',
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_scan_bd_run_status (run_id, status),
          INDEX idx_scan_bd_user_job (username, job_id, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_offer_snapshots (
          job_hash VARCHAR(64) NOT NULL,
          username VARCHAR(64) NOT NULL,
          portal VARCHAR(255) NOT NULL DEFAULT '',
          company VARCHAR(255) NOT NULL DEFAULT '',
          title VARCHAR(500) NOT NULL DEFAULT '',
          url TEXT NULL,
          payload_json LONGTEXT NOT NULL,
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          PRIMARY KEY (username, job_hash),
          INDEX idx_offer_snap_user_updated (username, updated_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_scan_history (
          id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
          username VARCHAR(64) NOT NULL,
          url_hash CHAR(64) NOT NULL,
          url TEXT NOT NULL,
          first_seen VARCHAR(32) NOT NULL DEFAULT '',
          portal VARCHAR(255) NOT NULL DEFAULT '',
          title VARCHAR(500) NOT NULL DEFAULT '',
          company VARCHAR(255) NOT NULL DEFAULT '',
          status VARCHAR(64) NOT NULL DEFAULT 'added',
          location VARCHAR(255) NOT NULL DEFAULT '',
          language VARCHAR(32) NOT NULL DEFAULT '',
          listing_key VARCHAR(255) NOT NULL DEFAULT '',
          closes_at VARCHAR(32) NOT NULL DEFAULT '',
          raw_line MEDIUMTEXT NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at BIGINT NOT NULL,
          UNIQUE KEY uniq_scan_hist_user_url (username, url_hash),
          INDEX idx_scan_hist_user_portal (username, portal),
          INDEX idx_scan_hist_user_seen (username, first_seen),
          INDEX idx_scan_hist_user_listing (username, listing_key),
          INDEX idx_scan_hist_user_status (username, status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_pipeline_entries (
          id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
          username VARCHAR(64) NOT NULL,
          entry_hash CHAR(64) NOT NULL,
          url TEXT NOT NULL,
          section VARCHAR(64) NOT NULL DEFAULT 'Pending',
          done TINYINT(1) NOT NULL DEFAULT 0,
          company VARCHAR(255) NOT NULL DEFAULT '',
          title VARCHAR(500) NOT NULL DEFAULT '',
          location VARCHAR(255) NOT NULL DEFAULT '',
          raw_line MEDIUMTEXT NOT NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at BIGINT NOT NULL,
          UNIQUE KEY uniq_pipe_user_entry (username, entry_hash),
          INDEX idx_pipe_user_done_sec (username, done, section),
          INDEX idx_pipe_user_updated (username, updated_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      ];
      for (const s of stmts) {
        await pool.query(s);
      }
      try {
        const [cols] = await pool.query("SHOW COLUMNS FROM co_traffic_logs LIKE 'request_id'");
        if (Array.isArray(cols) && cols.length === 0) {
          await pool.query("ALTER TABLE co_traffic_logs ADD COLUMN request_id VARCHAR(64) NULL AFTER ts, ADD INDEX idx_co_traffic_req (request_id)");
        }
      } catch {
      }
      try {
        const [paramCols] = await pool.query("SHOW COLUMNS FROM co_api_endpoint_settings LIKE 'custom_parameters'");
        if (Array.isArray(paramCols) && paramCols.length === 0) {
          await pool.query("ALTER TABLE co_api_endpoint_settings ADD COLUMN custom_parameters LONGTEXT NULL AFTER custom_responses");
        }
      } catch {
      }
      try {
        const [ivCols] = await pool.query("SHOW COLUMNS FROM co_portal_credentials LIKE 'explore_interval_minutes'");
        if (Array.isArray(ivCols) && ivCols.length === 0) {
          await pool.query("ALTER TABLE co_portal_credentials ADD COLUMN explore_interval_minutes INT NOT NULL DEFAULT 360 AFTER enabled, ADD COLUMN next_explore_at BIGINT NULL AFTER explore_interval_minutes");
        }
      } catch {
      }
      try {
        const [upCols] = await pool.query("SHOW COLUMNS FROM co_portal_credentials LIKE 'user_portal_id'");
        if (Array.isArray(upCols) && upCols.length === 0) {
          await pool.query("ALTER TABLE co_portal_credentials ADD COLUMN user_portal_id VARCHAR(64) NULL AFTER owner_username, ADD INDEX idx_co_portal_user_portal (user_portal_id)");
        }
      } catch {
      }
      try {
        const [syncCols] = await pool.query("SHOW COLUMNS FROM co_api_endpoint_settings LIKE 'allow_sync_mode'");
        if (Array.isArray(syncCols) && syncCols.length === 0) {
          await pool.query("ALTER TABLE co_api_endpoint_settings ADD COLUMN allow_sync_mode TINYINT(1) NOT NULL DEFAULT 1 AFTER custom_parameters, ADD COLUMN sync_disabled_message TEXT NULL AFTER allow_sync_mode");
        }
      } catch {
      }
      try {
        const [u3Cols] = await pool.query("SHOW COLUMNS FROM co_core_update_history LIKE 'u3_key'");
        if (Array.isArray(u3Cols) && u3Cols.length === 0) {
          await pool.query("ALTER TABLE co_core_update_history ADD COLUMN u3_key VARCHAR(255) NULL AFTER patch_filename, ADD COLUMN patch_size_bytes INT NULL AFTER u3_key");
        }
      } catch {
      }
      // Soft delete migration: add deleted_at TIMESTAMP NULL to core entity tables
      try {
        await pool.execute("ALTER TABLE co_webhook_profiles ADD COLUMN module_tags JSON NULL AFTER transform_json");
      } catch {
        // Column already exists or table just created.
      }
      for (const tbl of ["co_users", "co_roles", "co_api_tokens", "co_user_templates", "co_scheduled_jobs"]) {
        try {
          const [dcols] = await pool.query(`SHOW COLUMNS FROM ${tbl} LIKE 'deleted_at'`);
          if (Array.isArray(dcols) && dcols.length === 0) {
            await pool.query(`ALTER TABLE ${tbl} ADD COLUMN deleted_at TIMESTAMP NULL DEFAULT NULL`);
          }
        } catch {
        }
      }
    })();
  }
  await globalForMysql.__coMysqlSchemaReady;
}
