import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WEB_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(WEB_ROOT, rel), "utf8");

test("ACL keys follow 3-segment dot convention and map to admin API routes", () => {
  const rbac = read("src/lib/auth-rbac.ts");
  for (const key of [
    "admin.settings_self_heal.read",
    "admin.settings_self_heal.update",
    "admin.errors_sanitize.read",
    "admin.errors_sanitize.update",
  ]) {
    assert.ok(rbac.includes(`"${key}"`), `Missing ACL key: ${key}`);
    assert.equal(key.split(".").length, 3, `ACL key must have 3 dot segments: ${key}`);
  }
  assert.ok(rbac.includes('pathname.startsWith("/api/admin/self-heal")'));
  assert.ok(rbac.includes('pathname.startsWith("/api/admin/log-sanitizer")'));
});

test("ai-self-heal module covers required error categories and truncated report envelope", () => {
  const src = read("src/lib/ai-self-heal.ts");
  for (const cat of [
    "rate_limit",
    "transient_network",
    "truncated_envelope",
    "malformed_output",
    "context_length",
    "model_unavailable",
    "auth_error",
    "invalid_input",
  ]) {
    assert.ok(src.includes(`"${cat}"`), `Missing category: ${cat}`);
  }
  assert.ok(src.includes("clampInt(obj.maxAttempts, 0, 5"));
  assert.ok(src.includes("isReportEnvelopeTruncated"));
  assert.ok(src.includes("buildReportContinuationPrompt"));
  assert.ok(src.includes("recordSelfHealTrace"));
});

test("error-logger delegates redaction to dynamic log-sanitizer rules", () => {
  const logger = read("src/lib/error-logger.ts");
  assert.ok(logger.includes('from "@/lib/log-sanitizer"'));
  assert.ok(logger.includes("applySanitizerRules("));
  assert.ok(logger.includes("await getLogSanitizerConfig()"));
  assert.ok(logger.includes('enqueueMysqlSpool({ type: "error_log", payload })'));
});

test("api/run integrates self-healing continuation for unclosed <<report-md>> envelope", () => {
  const route = read("src/app/api/run/route.ts");
  assert.ok(route.includes("getSelfHealConfig()"));
  assert.ok(route.includes("isReportEnvelopeTruncated("));
  assert.ok(route.includes("buildReportContinuationPrompt("));
  assert.ok(route.includes("recordSelfHealTrace("));
});

test("admin-dashboard mounts SelfHealPanel and LogSanitizerPanel in agreed menus", () => {
  const dash = read("src/components/admin/admin-dashboard.tsx");
  assert.ok(dash.includes('import { SelfHealPanel } from "@/components/admin/self-heal-panel"'));
  assert.ok(dash.includes('import { LogSanitizerPanel } from "@/components/admin/log-sanitizer-panel"'));
  assert.ok(dash.includes("<SelfHealPanel canRead={canSelfHealRead} canUpdate={canSelfHealUpdate} />"));
  assert.ok(dash.includes("<LogSanitizerPanel canRead={canErrorsSanitizeRead} canUpdate={canErrorsSanitizeUpdate} />"));
});
