CREATE TABLE IF NOT EXISTS co_users (
  username VARCHAR(64) NOT NULL PRIMARY KEY,
  display_name VARCHAR(128) NOT NULL DEFAULT '',
  role VARCHAR(64) NOT NULL DEFAULT 'operator',
  active TINYINT(1) NOT NULL DEFAULT 1,
  salt VARCHAR(128) NOT NULL,
  password_hash VARCHAR(256) NOT NULL,
  created_at VARCHAR(64) NULL,
  last_login_at VARCHAR(64) NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS co_roles (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  name VARCHAR(128) NOT NULL,
  description TEXT NULL,
  is_system TINYINT(1) NOT NULL DEFAULT 0,
  permissions JSON NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS co_meta (
  meta_key VARCHAR(64) NOT NULL PRIMARY KEY,
  meta_value JSON NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS co_sessions (
  sid VARCHAR(128) NOT NULL PRIMARY KEY,
  username VARCHAR(64) NOT NULL,
  created_at BIGINT NOT NULL,
  INDEX idx_co_sessions_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS co_api_tokens (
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
  UNIQUE KEY uq_co_api_tokens_hash (token_hash),
  INDEX idx_co_api_tokens_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS co_traffic_logs (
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
  INDEX idx_co_traffic_ts (ts),
  INDEX idx_co_traffic_user_ts (username, ts)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS co_permissions (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  description VARCHAR(255) NOT NULL DEFAULT '',
  is_system TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS co_user_env (
  username VARCHAR(64) NOT NULL,
  env_key VARCHAR(64) NOT NULL,
  env_value TEXT NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (username, env_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS co_user_ai_config (
  username VARCHAR(64) NOT NULL PRIMARY KEY,
  providers JSON NOT NULL,
  models JSON NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS co_user_text_files (
  username VARCHAR(64) NOT NULL,
  rel_path VARCHAR(255) NOT NULL,
  content MEDIUMTEXT NOT NULL,
  updated_at_ms BIGINT NOT NULL,
  PRIMARY KEY (username, rel_path)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS co_scheduled_jobs (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS co_job_queue (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS co_job_runs (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
