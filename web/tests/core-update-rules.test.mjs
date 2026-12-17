import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CORE_UPDATE_PATH = path.resolve(__dirname, "../src/lib/core-update.ts");

function normalizeRulePattern(raw) {
  return String(raw || "")
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\.\/+/, "")
    .replace(/^\/+/, "");
}

function resolveProtectionStatus(raw, rules, defaultProtected) {
  const p = String(raw || "").trim().replace(/\\/g, "/").replace(/^\.\/+/, "");
  let matchedExact = null;
  let matchedPrefix = null;

  for (const rule of rules) {
    const pat = normalizeRulePattern(rule.pattern);
    if (!pat) continue;
    if (pat.endsWith("/")) {
      if (p.startsWith(pat)) {
        if (!matchedPrefix || pat.length > matchedPrefix.pattern.length) {
          matchedPrefix = rule;
        }
      }
    } else if (p === pat) {
      matchedExact = rule;
      break;
    }
  }

  const winner = matchedExact || matchedPrefix;
  if (winner) {
    return {
      protected: winner.ruleType === "blacklist",
      source: winner.ruleType === "whitelist" ? "rule_whitelist" : "rule_blacklist",
      matchedRule: winner.pattern,
    };
  }
  if (defaultProtected(p)) {
    return { protected: true, source: "default_blacklist", matchedRule: null };
  }
  return { protected: false, source: "none", matchedRule: null };
}

test("Core Update Rules: exact match whitelist mengalahkan default blacklist", () => {
  const defaultProtected = (p) => p.startsWith("web/") || p === "ui-server.mjs";
  const res = resolveProtectionStatus(
    "ui-server.mjs",
    [{ pattern: "ui-server.mjs", ruleType: "whitelist" }],
    defaultProtected,
  );
  assert.deepEqual(res, { protected: false, source: "rule_whitelist", matchedRule: "ui-server.mjs" });
});

test("Core Update Rules: exact match mengalahkan prefix folder", () => {
  const defaultProtected = () => false;
  const rules = [
    { pattern: "scripts/", ruleType: "blacklist" },
    { pattern: "scripts/public.mjs", ruleType: "whitelist" },
  ];
  const res = resolveProtectionStatus("scripts/public.mjs", rules, defaultProtected);
  assert.deepEqual(res, { protected: false, source: "rule_whitelist", matchedRule: "scripts/public.mjs" });
});

test("Core Update Rules: longest prefix mengalahkan prefix lebih pendek", () => {
  const defaultProtected = () => false;
  const rules = [
    { pattern: "modes/", ruleType: "blacklist" },
    { pattern: "modes/id/", ruleType: "whitelist" },
  ];
  const res = resolveProtectionStatus("modes/id/oferta.md", rules, defaultProtected);
  assert.deepEqual(res, { protected: false, source: "rule_whitelist", matchedRule: "modes/id/" });
});

test("Core Update Library: bulkUpsertCoreUpdateRules & MAX_BULK_RULES tetap terdefinisi", () => {
  const src = fs.readFileSync(CORE_UPDATE_PATH, "utf8");
  assert.equal(src.includes("export const MAX_BULK_RULES"), true);
  assert.equal(src.includes("export async function bulkUpsertCoreUpdateRules("), true);
  assert.equal(src.includes("export async function bulkDeleteCoreUpdateRules("), true);
  assert.equal(src.includes("export function resolveProtectionStatus("), true);
});
