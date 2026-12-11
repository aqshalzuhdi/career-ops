import { pathToFileURL } from "node:url";
import { rootScript } from "@/lib/career-ops";

export type AggregatorRule = {
  isAggregatorUrl: (raw: string) => boolean;
  aggregatorPostingId: (raw: string) => { domain: string; id: string } | null;
};

const modCache = new Map<string, AggregatorRule>();

let warned = false;

export async function getAggregatorRule(): Promise<AggregatorRule | null> {
  const file = rootScript("url-key");
  const hit = modCache.get(file);
  if (hit) return hit;
  try {
    const mod = (await import(/* webpackIgnore: true */ pathToFileURL(file).href)) as Partial<AggregatorRule>;
    if (typeof mod.isAggregatorUrl === "function" && typeof mod.aggregatorPostingId === "function") {
      const rule = { isAggregatorUrl: mod.isAggregatorUrl, aggregatorPostingId: mod.aggregatorPostingId };
      modCache.set(file, rule);
      return rule;
    }
    if (!warned) {
      warned = true;
      console.warn(
        `[career-ops] ${file} has no isAggregatorUrl/aggregatorPostingId export - What's New compares aggregator URLs by host only. Update career-ops to tell aggregator postings apart by posting id.`,
      );
    }
  } catch {
    if (!warned) {
      warned = true;
      console.warn(
        `[career-ops] could not load ${file} - What's New compares aggregator URLs by host only. Update career-ops to tell aggregator postings apart by posting id.`,
      );
    }
  }
  return null;
}
