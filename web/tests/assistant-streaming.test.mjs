import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WEB_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(WEB_ROOT, rel), "utf8");

test("direct-ai exports streamDirectAi with SSE parsing for Gemini, Anthropic, and OpenAI-compatible", () => {
  const src = read("src/lib/direct-ai.ts");
  assert.ok(src.includes("export async function streamDirectAi("));
  assert.ok(src.includes(":streamGenerateContent?alt=sse"));
  assert.ok(src.includes("stream: true"));
  assert.ok(src.includes("consumeSseLines("));
});

test("assistant API route streams chunks via streamDirectAi", () => {
  const src = read("src/app/api/assistant/route.ts");
  assert.ok(src.includes("streamDirectAi("));
  assert.ok(src.includes('"X-Accel-Buffering": "no"'));
  assert.ok(src.includes("new ReadableStream<Uint8Array>({"));
});

test("assistant-console starts fetch optimistically without blocking on flushChat", () => {
  const src = read("src/components/assistant-console.tsx");
  assert.ok(src.includes("const savePromise = flushChat().catch(() => undefined);"));
  assert.ok(src.includes("await savePromise;"));
});

test("assistant API route always closes directStream via finally closeSafe()", () => {
  const src = read("src/app/api/assistant/route.ts");
  assert.ok(src.includes("finally {\n          closeSafe();\n        }"));
});

test("streamDirectAi does not leak delta.reasoning_content before delta.content", () => {
  const src = read("src/lib/direct-ai.ts");
  assert.ok(!src.includes("else if (!fullText && typeof delta?.reasoning_content === \"string\" && delta.reasoning_content)"));
  assert.ok(src.includes("let reasoningFallback = \"\";"));
});
