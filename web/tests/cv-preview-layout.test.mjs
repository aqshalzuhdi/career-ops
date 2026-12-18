import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WEB_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(WEB_ROOT, "src/components/cv-studio/cv-preview.tsx"), "utf8");

test("CvPreview renders centered padded paper frame with comfortable margin", () => {
  assert.ok(src.includes("PAGE_GUTTER_X"));
  assert.ok(src.includes("mx-auto"));
  assert.ok(src.includes("p-4 sm:p-5"));
  assert.ok(src.includes("shadow-sm"));
});

test("CvPreview renders page break dividers for multi-page CVs without extra iframes", () => {
  assert.ok(src.includes("data-page-break"));
  assert.ok(src.includes("PREVIEW_PAGE_PX * scale"));
  assert.ok(src.includes("const sheetHeight = pages > 1 ? Math.max(frameHeight, pages * PREVIEW_PAGE_PX) : frameHeight;"));
  assert.ok(src.includes('title="Tailored CV preview"'));
  assert.equal((src.match(/<iframe/g) || []).length, 1);
});

test("CvPreview preserves live preview header label contract", () => {
  assert.ok(src.includes('aria-label="Live preview"'));
  assert.ok(src.includes("<span>Live preview</span>"));
  assert.ok(src.includes('{pages} page{pages === 1 ? "" : "s"} (estimate)'));
});
