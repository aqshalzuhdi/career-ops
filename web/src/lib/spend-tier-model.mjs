
import fs from "node:fs";
import * as yaml from "js-yaml";
import { getProfilePath } from "./core/profile-path.mjs";

export const CLAUDE_TIER_MODELS = Object.freeze({
  economy: "claude-haiku-5-5",
  standard: "claude-sonnet-5-5",
  premium: "claude-opus-5-5",
});

export function spendTierFrom(profileText) {
  if (!profileText) return "standard";
  const parsed = yaml.load(profileText);
  const raw = parsed && typeof parsed === "object" ?  (parsed).spend_tier : undefined;
  const tier = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return tier === "economy" || tier === "premium" ? tier : "standard";
}

export function withSpendTierModel(cliId, options) {
  if (cliId !== "claude") return options;
  const env = options?.env ?? process.env;
  if (env.ANTHROPIC_MODEL?.trim()) return options;
  const root = typeof options?.cwd === "string" ? options.cwd : null;
  if (!root) return options;
  const file = getProfilePath(root, { env });
  let tier;
  try {
    tier = spendTierFrom(fs.readFileSync(file, "utf8"));
  } catch (err) {
    if ( (err)?.code !== "ENOENT") {
      const message = err instanceof Error ? err.message : "could not read the profile";
      throw new Error(`spend_tier: ${file}: ${message}`);
    }
    tier = "standard";
  }
  return { ...options, env: { ...env, ANTHROPIC_MODEL: CLAUDE_TIER_MODELS[tier] } };
}
