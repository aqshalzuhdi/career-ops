import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  classifyPortalError,
  computeJobHash,
  decryptVaultSecret,
  encryptVaultSecret,
  maskSecretValue,
  sanitizeMockFixture,
  validateExtractedJobs,
  validateSafeExternalUrl,
} from "../src/lib/portal-vault-crypto.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, "..");

test("Vault crypto: AES-256-GCM roundtrip & tamper protection", () => {
  const env = { CAREER_OPS_VAULT_KEY: crypto.randomBytes(32).toString("hex") };
  const secret = "p@ssword-super-secret-123";
  const enc = encryptVaultSecret(secret, env);
  assert.ok(enc.startsWith("enc:v1:"));
  assert.notEqual(enc, secret);
  assert.equal(enc.includes(secret), false);
  assert.equal(decryptVaultSecret(enc, env), secret);

  const tampered = enc.slice(0, -2) + (enc.endsWith("AA") ? "BB" : "AA");
  assert.throws(() => decryptVaultSecret(tampered, env));
});

test("Vault crypto: fails closed when CAREER_OPS_VAULT_KEY is missing", () => {
  assert.throws(() => encryptVaultSecret("abc", {}), /CAREER_OPS_VAULT_KEY/);
  assert.throws(() => decryptVaultSecret("enc:v1:a:b:c", {}), /CAREER_OPS_VAULT_KEY/);
});

test("SSRF guard: blocks unsafe schemes, loopback, private IP, metadata, and embedded creds", () => {
  assert.equal(validateSafeExternalUrl("https://career.example.com/api/jobs").ok, true);
  assert.equal(validateSafeExternalUrl("http://career.example.com/api/jobs").ok, false);
  assert.equal(validateSafeExternalUrl("javascript:alert(1)").ok, false);
  assert.equal(validateSafeExternalUrl("https://localhost/api").ok, false);
  assert.equal(validateSafeExternalUrl("https://127.0.0.1/api").ok, false);
  assert.equal(validateSafeExternalUrl("https://10.0.0.5/api").ok, false);
  assert.equal(validateSafeExternalUrl("https://192.168.1.10/api").ok, false);
  assert.equal(validateSafeExternalUrl("https://169.254.169.254/latest/meta-data").ok, false);
  assert.equal(validateSafeExternalUrl("https://metadata.google.internal/").ok, false);
  assert.equal(validateSafeExternalUrl("https://user:pass@example.com/").ok, false);
});

test("Dedup hash: ignores tracking params, hash fragment, and trailing slash", () => {
  const h1 = computeJobHash({ applyUrl: "https://example.com/jobs/123?utm_source=linkedin&ref=abc#top" });
  const h2 = computeJobHash({ applyUrl: "https://example.com/jobs/123/" });
  assert.equal(h1, h2);
  const h3 = computeJobHash({ applyUrl: "", company: "PT Contoh", title: "Software Engineer" });
  const h4 = computeJobHash({ applyUrl: "", company: "  pt contoh ", title: "software  engineer" });
  assert.equal(h3, h4);
});

test("Error classifier: separates OTP/CAPTCHA, WAF/429, 401 session expired, and schema drift", () => {
  assert.equal(classifyPortalError({ status: 200, bodyText: "Please verify reCAPTCHA" }).type, "NEEDS_MANUAL_AUTH");
  assert.equal(classifyPortalError({ status: 200, bodyText: "Enter OTP code" }).shouldRelogin, false);
  assert.equal(classifyPortalError({ status: 429, bodyText: "Too many requests" }).type, "BLOCKED");
  assert.equal(classifyPortalError({ status: 403, bodyText: "Cloudflare challenge" }).shouldRelogin, false);
  assert.equal(classifyPortalError({ status: 401, bodyText: "Unauthorized" }).type, "SESSION_EXPIRED");
  assert.equal(classifyPortalError({ status: 401, bodyText: "Unauthorized" }).shouldRelogin, true);
  assert.equal(classifyPortalError({ errorMessage: "unexpected token < in JSON" }).type, "SCHEMA_CHANGED");
});

test("Mock fixture sanitizer strips secrets and emails", () => {
  const dirty = {
    title: "Backend Engineer",
    description: "Send CV to hr@example.com",
    contactEmail: "hr@example.com",
    cookie: "sid=secret",
    token: "abc",
    nested: { authorization: "Bearer xyz123", password: "pw" },
  };
  const clean = sanitizeMockFixture(dirty);
  assert.equal(clean.title, "Backend Engineer");
  assert.equal(clean.description, "[REDACTED_EMAIL]");
  assert.equal(clean.contactEmail, "[REDACTED]");
  assert.equal(clean.cookie, "[REDACTED]");
  assert.equal(clean.token, "[REDACTED]");
  assert.equal(clean.nested.authorization, "[REDACTED]");
  assert.equal(clean.nested.password, "[REDACTED]");
});

test("Extracted job validator rejects empty or non-https records", () => {
  assert.equal(validateExtractedJobs([]).valid, false);
  assert.equal(validateExtractedJobs([{ title: "Dev", applyUrl: "http://bad.example/1" }]).valid, false);
  const res = validateExtractedJobs([
    { title: "Backend Dev", company: "Acme", applyUrl: "https://jobs.example.com/1" },
    { title: "", applyUrl: "https://jobs.example.com/2" },
  ]);
  assert.equal(res.valid, true);
  assert.equal(res.jobs.length, 1);
  assert.equal(maskSecretValue("cops_tok_1234567890"), "cop••••890");
});

test("RBAC & observability contracts: 3-segment ACLs, Error Trace, automation_error webhook, Traffic Log, no hardcoded backoffice URL", () => {
  const rbacSrc = fs.readFileSync(path.join(WEB_ROOT, "src/lib/auth-rbac.ts"), "utf8");
  for (const perm of [
    '"portals.vault.read"',
    '"portals.vault.create"',
    '"portals.vault.update"',
    '"portals.vault.delete"',
    '"portals.vault.execute"',
  ]) {
    assert.equal(rbacSrc.includes(perm), true, `Missing ACL ${perm}`);
  }
  const vaultSrc = fs.readFileSync(path.join(WEB_ROOT, "src/lib/portal-vault.ts"), "utf8");
  assert.equal(vaultSrc.includes("recordErrorLog"), true);
  assert.equal(vaultSrc.includes("appendTrafficLog"), true);
  assert.equal(vaultSrc.includes('event: "automation_error"'), true);
  assert.equal(vaultSrc.includes('event: "job_discovered"'), true);
  assert.equal(vaultSrc.includes("backoffice.asal.my.id"), false, "Must not hardcode backoffice.asal.my.id");
});

test("Relational contract: co_user_portals & user_portal_id ownership enforced", () => {
  const mysqlSrc = fs.readFileSync(path.join(WEB_ROOT, "src/lib/mysql-db.ts"), "utf8");
  assert.equal(mysqlSrc.includes("CREATE TABLE IF NOT EXISTS co_user_portals"), true);
  assert.equal(mysqlSrc.includes("user_portal_id VARCHAR(64) NULL"), true);

  const vaultSrc = fs.readFileSync(path.join(WEB_ROOT, "src/lib/portal-vault.ts"), "utf8");
  assert.equal(vaultSrc.includes("FROM co_user_portals WHERE id = ? AND owner_username = ?"), true);
  assert.equal(vaultSrc.includes("syncUserPortalsToMysql"), true);

  const routeSrc = fs.readFileSync(path.join(WEB_ROOT, "src/app/api/portals/vault/route.ts"), "utf8");
  assert.equal(routeSrc.includes("userPortals"), true);
  assert.equal(routeSrc.includes("userPortalId"), true);
});

test("Portal verify contract: matches em-dash/en-dash/hyphen, passes CAREER_OPS_PORTALS, and logs Error Trace", () => {
  const verifySrc = fs.readFileSync(path.join(WEB_ROOT, "src/app/api/portals/verify/route.ts"), "utf8");
  assert.equal(verifySrc.includes("CAREER_OPS_PORTALS: portalsFile"), true);
  assert.equal(verifySrc.includes("recordErrorLog"), true);
  const re = /^\s*(✅|🟡|❌|➖)\s+(.+?)\s+[—–-]\s+(.*)$/;
  assert.equal(re.test("  ✅ Acme Corp — 200 OK (12 jobs)"), true);
  assert.equal(re.test("  ❌ Broken Co – 404 Not Found"), true);
  assert.equal(re.test("  🟡 Quiet Co - 0 jobs"), true);
});
