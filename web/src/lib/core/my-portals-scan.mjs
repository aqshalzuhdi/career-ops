import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as yaml from "js-yaml";

function matchesAny(text, keywords) {
  if (!keywords || keywords.length === 0) return false;
  const lower = String(text || "").toLowerCase();
  return keywords.some((k) => k && lower.includes(String(k).toLowerCase()));
}

function passesTitleFilter(title, filters) {
  const pos = filters.positive ?? [];
  const neg = filters.negative ?? [];
  if (pos.length > 0 && !matchesAny(title, pos)) return false;
  if (neg.length > 0 && matchesAny(title, neg)) return false;
  return true;
}

function passesLocationFilter(location, filters) {
  const loc = String(location || "").trim();
  const blockHard = filters.blockHard ?? [];
  const alwaysAllow = filters.alwaysAllow ?? [];
  const block = filters.block ?? [];
  const allow = filters.allow ?? [];

  if (blockHard.length > 0 && matchesAny(loc, blockHard)) return false;
  if (alwaysAllow.length > 0 && matchesAny(loc, alwaysAllow)) return true;
  if (block.length > 0 && matchesAny(loc, block)) return false;
  if (allow.length > 0) {
    if (!loc) return false;
    return matchesAny(loc, allow);
  }
  return true;
}

function passesFreshness(postedAt, sinceDays) {
  const days = Number(sinceDays);
  if (!Number.isFinite(days) || days <= 0) return true;
  if (!postedAt || typeof postedAt !== "string") return true;
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(postedAt.trim());
  if (!m) return true;
  const ts = Date.parse(`${m[1]}T00:00:00Z`);
  if (!Number.isFinite(ts)) return true;
  const cutoff = Date.now() - days * 86_400_000;
  return ts >= cutoff;
}

function compareOffersNewestFirst(a, b) {
  const da = a?.postedAt ? Date.parse(`${a.postedAt.slice(0, 10)}T00:00:00Z`) : 0;
  const db = b?.postedAt ? Date.parse(`${b.postedAt.slice(0, 10)}T00:00:00Z`) : 0;
  const va = Number.isFinite(da) ? da : 0;
  const vb = Number.isFinite(db) ? db : 0;
  if (vb !== va) return vb - va;
  return String(a?.company || "").localeCompare(String(b?.company || ""));
}

function firstMatchedKeyword(title, positives) {
  const lower = String(title || "").toLowerCase();
  for (const k of positives || []) {
    if (k && lower.includes(String(k).toLowerCase())) return k;
  }
  return undefined;
}

export async function runMyPortalsDiscovery(
  filters,
  { portalsPath, codeRoot, geminiApiKey, signal, onEvent },
) {
  if (!fs.existsSync(portalsPath)) {
    onEvent({ kind: "error", message: "portals.yml belum ada. Tambahkan portal di menu Portals terlebih dahulu." });
    return [];
  }

  let doc;
  try {
    doc = yaml.load(fs.readFileSync(portalsPath, "utf8"));
  } catch (err) {
    onEvent({ kind: "error", message: `Gagal membaca portals.yml: ${err instanceof Error ? err.message : String(err)}` });
    return [];
  }

  const list = Array.isArray(doc?.tracked_companies) ? doc.tracked_companies : [];
  const enabledCompanies = list.filter((c) => c && typeof c === "object" && c.enabled !== false && c.name);

  if (enabledCompanies.length === 0) {
    onEvent({ kind: "error", message: "Belum ada portal aktif di portals.yml. Tambahkan portal perusahaan di menu Portals terlebih dahulu." });
    return [];
  }

  const registryUrl = pathToFileURL(path.join(codeRoot, "providers", "_registry.mjs")).href;
  const httpUrl = pathToFileURL(path.join(codeRoot, "providers", "_http.mjs")).href;
  const { loadProviders, resolveProvider } = await import(/* webpackIgnore: true */ registryUrl);
  const { fetchJson, fetchText, fetchResponse, makeHttpCtx } = await import(/* webpackIgnore: true */ httpUrl);

  const providers = await loadProviders(path.join(codeRoot, "providers"));
  const baseCtx = {
    ...(typeof makeHttpCtx === "function" ? makeHttpCtx() : {}),
    fetchJson,
    fetchText,
    fetchResponse,
    signal,
    geminiApiKey: geminiApiKey || "",
    titleWanted: (title) => passesTitleFilter(title, filters),
  };

  const allOffers = [];
  let scannedCount = 0;
  let unreachableCount = 0;
  let droppedStale = 0;

  for (const company of enabledCompanies) {
    if (signal?.aborted) break;
    const companyName = String(company.name).trim();
    onEvent({ kind: "atsStart", ats: companyName, companies: 1 });

    const resolved = resolveProvider(company, providers, { skipIds: ["local-parser"] });
    if (!resolved || !("provider" in resolved)) {
      unreachableCount += 1;
      onEvent({ kind: "atsDone", ats: companyName, unreachable: 1 });
      continue;
    }

    try {
      const jobs = await resolved.provider.fetch(company, baseCtx);
      const rows = Array.isArray(jobs) ? jobs : [];
      scannedCount += 1;

      for (const job of rows) {
        const title = String(job?.title || "").trim();
        const url = String(job?.url || job?.absolute_url || "").trim();
        if (!title || !url) continue;
        if (!passesTitleFilter(title, filters)) continue;
        const location = String(job?.location || "").trim();
        if (!passesLocationFilter(location, filters)) continue;
        const postedAt = typeof job?.postedAt === "string" ? job.postedAt.slice(0, 10) : "";
        if (!passesFreshness(postedAt, filters?.sinceDays)) {
          droppedStale += 1;
          continue;
        }

        const offer = {
          url,
          company: companyName,
          title,
          location,
          postedAt,
          ats: String(resolved.provider?.id || company.provider || "portal"),
          source: "portals.yml",
          matchedKeyword: firstMatchedKeyword(title, filters.positive),
        };
        allOffers.push(offer);
        onEvent({ kind: "offer", offer });
      }
      onEvent({ kind: "atsDone", ats: companyName, unreachable: 0 });
    } catch {
      unreachableCount += 1;
      onEvent({ kind: "atsDone", ats: companyName, unreachable: 1 });
    }
  }

  allOffers.sort(compareOffersNewestFirst);

  onEvent({
    kind: "summary",
    companiesScanned: scannedCount,
    matches: allOffers.length,
    unreachable: unreachableCount,
    droppedStale,
  });

  return allOffers;
}
