import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const webRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

test("pullUserFileFromU3 ignores NoSuchKey/404 instead of logging fake 500 errors", () => {
  const src = readFileSync(join(webRoot, "src/lib/u3-storage.ts"), "utf8");
  assert.match(src, /function isU3NotFoundError\(/);
  assert.match(src, /e\.name === "NoSuchKey"/);
  assert.match(src, /httpStatusCode === 404/);
  assert.match(src, /if \(!isU3NotFoundError\(err\)\)/);
});
