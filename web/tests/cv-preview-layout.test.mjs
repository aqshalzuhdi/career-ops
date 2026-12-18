import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WEB_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(WEB_ROOT, "src/components/cv-studio/cv-preview.tsx"), "utf8");

test("CvPreview detects A4/Letter paper format and probes template --page-margin", () => {
  assert.ok(src.includes("PAPER_A4"));
  assert.ok(src.includes("PAPER_LETTER"));
  assert.ok(src.includes("readTemplateMargins(doc)"));
  assert.ok(src.includes("var(--page-margin, 0.6in)"));
  assert.ok(src.includes("printableW"));
  assert.ok(src.includes("printableH"));
});

test("CvPreview renders separate PDF-style page sheets without ugly dashed cut-lines", () => {
  assert.ok(src.includes("data-preview-page={pageIdx + 1}"));
  assert.ok(src.includes("translateY(-${offsetY}px)"));
  assert.ok(src.includes("flex flex-col items-center gap-4"));
  assert.ok(!src.includes("border-dashed"));
  assert.ok(!src.includes("Page {pageNum + 1} break"));
  assert.ok(src.includes('title={isFirst ? "Tailored CV preview"'));
});

test("CvPreview preserves live preview header label contract", () => {
  assert.ok(src.includes('aria-label="Live preview"'));
  assert.ok(src.includes("<span>Live preview</span>"));
  assert.ok(src.includes('{pages} page{pages === 1 ? "" : "s"} (estimate)'));
});
