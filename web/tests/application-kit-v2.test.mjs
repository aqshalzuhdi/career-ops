import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WEB_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO_ROOT = path.resolve(WEB_ROOT, "..");
const read = (rel) => fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");

test("v1 application-kit sends Deprecation and successor Link headers", () => {
  const src = read("web/src/app/api/v1/application-kit/route.ts");
  assert.ok(src.includes('Deprecation: "true"'));
  assert.ok(src.includes('</api/v2/application-kit>; rel="successor-version"'));
});

test("v2 application-kit uses same 3-segment ACL and enforces API Registry sync mode 422", () => {
  const src = read("web/src/app/api/v2/application-kit/route.ts");
  assert.ok(src.includes('"api.application_kit.execute"'));
  assert.ok(src.includes("allowSyncMode === false"));
  assert.ok(src.includes("status: 422"));
  assert.ok(src.includes("SYNC_MODE_DISABLED"));
  assert.ok(src.includes('"application_kit_v2"'));
});

test("application-kit-v2 helper falls back language to English and outputs PDF metadata shape", () => {
  const src = read("web/src/lib/application-kit-v2.ts");
  assert.ok(src.includes('"en"'));
  assert.ok(src.includes('mimeType: "application/pdf"'));
  assert.ok(src.includes("sizeBytes: buf.byteLength"));
  assert.ok(src.includes("pageCount"));
  assert.ok(src.includes("APPLICATION_KIT_TONE_EXAMPLES"));
});

test("API Registry seeds v1 deprecated and v2 async-only by default with custom 422 message", () => {
  const reg = read("web/src/lib/api-registry.ts");
  assert.ok(reg.includes("ensureDefaultApiRegistrySeeds"));
  assert.ok(reg.includes("INSERT IGNORE INTO co_api_endpoint_settings"));
  assert.ok(reg.includes('"POST /api/v1/application-kit"'));
  assert.ok(reg.includes('"POST /api/v2/application-kit"'));
  assert.ok(reg.includes("allow_sync_mode"));
  assert.ok(reg.includes("sync_disabled_message"));
  const panel = read("web/src/components/admin/api-registry-panel.tsx");
  assert.ok(panel.includes("Izinkan Mode Sinkronus (async: false)"));
  assert.ok(panel.includes("Async Only (422)"));
});

test("mysql-queue-worker hydrates user templates from U3 for application_kit_v2 PDF jobs", () => {
  const src = read("scripts/mysql-queue-worker.mjs");
  assert.ok(src.includes('"application_kit_v2"'));
  assert.ok(src.includes('return "/api/v2/application-kit"'));
  assert.ok(src.includes("parsedPayload.tailoredCv?.generatePdf || parsedPayload.coverLetter?.generatePdf"));
});

test("public-api-worker handles application_kit_v2 with PDF base64 output", () => {
  const src = read("web/scripts/public-api-worker.mjs");
  assert.ok(src.includes('if (jobType === "application_kit_v2")'));
  assert.ok(src.includes("renderWorkerPdfBase64"));
  assert.ok(src.includes('mimeType: "application/pdf"'));
});

test("OpenAPI spec marks v1 deprecated and documents v2 with tone examples and 422", () => {
  const spec = read("web/src/lib/openapi-spec.ts");
  assert.ok(spec.includes('path: "/api/v2/application-kit"'));
  assert.ok(spec.includes("formal professional"));
  assert.ok(spec.includes("warm and concise"));
  assert.ok(spec.includes("technical direct"));
  const resp = read("web/src/lib/openapi-responses.ts");
  assert.ok(resp.includes('"POST /api/v2/application-kit"'));
  assert.ok(resp.includes('"422":'));
});

test("Public API v2 docs and error messages do not leak internal admin/API Registry wording", () => {
  const spec = read("web/src/lib/openapi-spec.ts");
  const resp = read("web/src/lib/openapi-responses.ts");
  const helper = read("web/src/lib/application-kit-v2.ts");
  assert.ok(!/di API Registry/i.test(spec));
  assert.ok(!/oleh administrator/i.test(helper));
  assert.ok(!/di API Registry/i.test(resp));
  assert.ok(!/kapasitas VPS/i.test(helper));
});
