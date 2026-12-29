import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(here, "..");

test("mysql-backup-sync defines all Group A and Group B tables", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/lib/mysql-backup-sync.ts"), "utf8");
  const expectedA = [
    "co_users",
    "co_roles",
    "co_permissions",
    "co_api_tokens",
    "co_api_endpoint_settings",
    "co_user_ai_config",
    "co_user_env",
    "co_user_templates",
    "co_user_text_files",
    "co_prompt_guide_items",
    "co_portal_credentials",
    "co_portal_sessions",
    "co_portal_discovered_jobs",
    "co_portal_extractions",
    "co_core_update_rules",
    "co_core_update_history",
  ];
  const expectedB = [
    "co_job_runs",
    "co_job_queue",
    "co_scheduler_heartbeat",
    "co_sessions",
    "co_meta",
    "co_ai_usage",
    "co_ai_usage_models",
    "co_user_provider_quota_cache",
    "co_error_logs",
    "co_traffic_logs",
  ];
  for (const t of [...expectedA, ...expectedB]) {
    assert.ok(src.includes(`"${t}"`), `Missing table ${t} in mysql-backup-sync.ts`);
  }
  assert.ok(src.includes("INFORMATION_SCHEMA.COLUMNS"), "Must intersect target columns on restore");
  assert.ok(src.includes("mode: 0o600"), "Must write local backup files with 0o600 permissions");
});

test("webhook-profiles-store hydrates from U3 or local when MySQL returns 0 rows", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/lib/webhook-profiles-store.ts"), "utf8");
  assert.ok(src.includes("if (mysqlProfiles.length > 0)"), "Must guard local snapshot overwrite on empty MySQL");
  assert.ok(src.includes("hydrate_mysql_from_backup"), "Must log errors when hydrating MySQL from backup");
  assert.ok(src.includes("recoveredSource = \"u3\""), "Must try U3 backup first");
  assert.ok(src.includes("recoveredSource = \"local\""), "Must fallback to local backup");
});

test("admin mysql-backup route enforces RBAC permissions", () => {
  const route = fs.readFileSync(path.join(webRoot, "src/app/api/admin/mysql-backup/route.ts"), "utf8");
  assert.ok(route.includes("admin.storage_telemetry.read"), "GET must require admin.storage_telemetry.read");
  assert.ok(route.includes("admin.mysql_backup.sync"), "POST must require admin.mysql_backup.sync");
  const rbac = fs.readFileSync(path.join(webRoot, "src/lib/auth-rbac.ts"), "utf8");
  assert.ok(rbac.includes('"/api/admin/mysql-backup"'), "Route ACL mapping must include /api/admin/mysql-backup");
});
