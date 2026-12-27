import { getDateKeyInTimeZone } from "@/lib/datetime-format";
import { resolveEffectiveTimezone } from "@/lib/timezone-settings-store";
import fs from "node:fs";
import path from "node:path";
import type { NextRequest } from "next/server";
import * as yaml from "js-yaml";
import { withApiAuth } from "@/lib/user-context";
import { careerOpsRoot, portalsConfigPath, userChildEnv } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { atomicWriteWithBackup } from "@/lib/core/safe-write";
import { getProfilePath } from "@/lib/core/profile-path.mjs";
import { loadPortalsDocument, readPortalsState } from "@/lib/portals-config.mjs";
import { callDirectAiWithUsage, hasConfiguredAiKey } from "@/lib/direct-ai";
import { preparePromptWithPipeline } from "@/lib/ai-pipeline-runtime";
import { readJsonObject } from "@/lib/json-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

type CandidatePortal = {
  name: string;
  careers_url: string;
  provider?: string;
  reason?: string;
};

type AddedPortalResult = CandidatePortal & {
  httpStatus: number | null;
};

function cleanStrings(v: unknown): string[] {
  return Array.isArray(v) ? v.map((x) => String(x || "").trim()).filter(Boolean) : [];
}

function emptyPortalsDoc(): Record<string, unknown> {
  return {
    title_filter: { positive: [], negative: [] },
    location_filter: { allow: [], block: [], always_allow: [], block_hard: [] },
    tracked_companies: [],
  };
}

function normalizeUrlKey(raw: string): string {
  try {
    const u = new URL(raw.trim());
    return `${u.hostname.replace(/^www\./, "").toLowerCase()}${u.pathname.replace(/\/+$/, "").toLowerCase()}`;
  } catch {
    return raw.trim().toLowerCase();
  }
}

async function verifyPortalUrl(rawUrl: string): Promise<{ ok: boolean; status: number | null }> {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { ok: false, status: null };
    }
    const res = await fetch(parsed.href, {
      method: "GET",
      redirect: "follow",
      cache: "no-store",
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; career-ops/1.0)",
        Accept: "text/html,application/xhtml+xml,application/json",
      },
      signal: AbortSignal.timeout(5000),
    });
    if (res.status === 404 || res.status === 410 || res.status >= 500) {
      return { ok: false, status: res.status };
    }
    return { ok: true, status: res.status };
  } catch {
    return { ok: false, status: null };
  }
}

function parseAiDiscoveredPortals(raw: string): { summary: string; portals: CandidatePortal[] } {
  const portals: CandidatePortal[] = [];
  const summaryLines: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const m = /^\s*<<portal:(\{.*\})>>\s*$/.exec(line);
    if (m) {
      try {
        const obj = JSON.parse(m[1]) as Record<string, unknown>;
        const name = typeof obj.name === "string" ? obj.name.trim() : "";
        const careersUrl = typeof obj.careers_url === "string" ? obj.careers_url.trim() : "";
        const provider = typeof obj.provider === "string" ? obj.provider.trim() : "";
        const reason = typeof obj.reason === "string" ? obj.reason.trim() : "";
        if (name && /^https?:\/\//i.test(careersUrl)) {
          portals.push({
            name,
            careers_url: careersUrl,
            provider: provider || undefined,
            reason: reason || undefined,
          });
        }
      } catch {
        continue;
      }
      continue;
    }
    summaryLines.push(line);
  }
  return { summary: summaryLines.join("\n").trim(), portals };
}

async function _POSTImpl(req: Request, actorUsername = "local") {
  const body = (await readJsonObject<{
    aiProvider?: string;
    aiModel?: string;
    presetId?: string;
    promptId?: string;
    query?: string;
    allow?: string[];
    always_allow?: string[];
    block?: string[];
    positive?: string[];
    negative?: string[];
  }>(req)) ?? {};

  const dataRoot = careerOpsRoot();
  const portalsPath = portalsConfigPath(dataRoot);
  const template = path.join(resolveCodeRoot(process.cwd(), process.env), "templates", "portals.example.yml");

  let doc: Record<string, unknown>;
  if (!fs.existsSync(portalsPath)) {
    doc = emptyPortalsDoc();
  } else {
    const loaded = loadPortalsDocument(portalsPath, template);
    doc = loaded.doc;
  }

  const tf = (doc.title_filter && typeof doc.title_filter === "object" ? doc.title_filter : {}) as Record<string, unknown>;
  const lf = (doc.location_filter && typeof doc.location_filter === "object" ? doc.location_filter : {}) as Record<string, unknown>;

  const allow = Array.isArray(body.allow) ? cleanStrings(body.allow) : cleanStrings(lf.allow);
  const alwaysAllow = Array.isArray(body.always_allow) ? cleanStrings(body.always_allow) : cleanStrings(lf.always_allow);
  const block = Array.isArray(body.block) ? cleanStrings(body.block) : cleanStrings(lf.block);
  const blockHard = cleanStrings(lf.block_hard);
  const positive = Array.isArray(body.positive) ? cleanStrings(body.positive) : cleanStrings(tf.positive);
  const negative = Array.isArray(body.negative) ? cleanStrings(body.negative) : cleanStrings(tf.negative);

  const hasFilters = allow.length > 0 || alwaysAllow.length > 0 || positive.length > 0 || Boolean(body.query?.trim());
  if (!hasFilters) {
    return Response.json(
      {
        error: "Isi minimal salah satu filter Lokasi yang Dikunci (Allow) atau Filter Role (Positive), atau tulis fokus pencarian terlebih dahulu.",
      },
      { status: 400 },
    );
  }

  const childEnv = userChildEnv(process.env);
  if (!hasConfiguredAiKey(childEnv) && !body.aiProvider) {
    return Response.json(
      {
        error: "Belum ada API Key AI yang terpasang untuk provider aktif. Isi API key di menu AI & Usage atau pilih model AI.",
      },
      { status: 400 },
    );
  }

  let cvExcerpt = "";
  try {
    cvExcerpt = fs.readFileSync(path.join(dataRoot, "cv.md"), "utf8").trim().slice(0, 2000);
  } catch {
    cvExcerpt = "";
  }
  let profileExcerpt = "";
  try {
    profileExcerpt = fs.readFileSync(getProfilePath(dataRoot), "utf8").trim().slice(0, 1200);
  } catch {
    profileExcerpt = "";
  }

  const tracked = Array.isArray(doc.tracked_companies) ? [...doc.tracked_companies] : [];
  const existingNames = new Set<string>();
  const existingUrls = new Set<string>();
  const existingListText: string[] = [];
  for (const item of tracked) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const n = typeof rec.name === "string" ? rec.name.trim() : "";
    const u = typeof rec.careers_url === "string" ? rec.careers_url.trim() : "";
    if (n) existingNames.add(n.toLowerCase());
    if (u) existingUrls.add(normalizeUrlKey(u));
    if (n || u) existingListText.push(`- ${n} (${u})`);
  }

  const effectiveTz = await resolveEffectiveTimezone();
  const today = getDateKeyInTimeZone(new Date(), effectiveTz);
  const prompt = [
    `Today is ${today}.`,
    "You are a career portal discovery agent. Your job is NOT to list individual job postings, but to find REAL, ACTIVE company career portals / ATS boards that match the user's locked location & role filters.",
    "",
    "--- LOCKED FILTERS (portals.yml) ---",
    `Location Allow: ${allow.join(", ") || "(any)"}`,
    `Location Always Allow: ${alwaysAllow.join(", ") || "(none)"}`,
    `Location Block: ${[...block, ...blockHard].join(", ") || "(none)"}`,
    `Target Roles (Positive): ${positive.join(", ") || "(any)"}`,
    `Excluded Roles (Negative): ${negative.join(", ") || "(none)"}`,
    body.query?.trim() ? `Extra Focus: ${body.query.trim()}` : "",
    profileExcerpt ? `\n--- USER PROFILE ---\n${profileExcerpt}` : "",
    cvExcerpt ? `\n--- USER CV EXCERPT ---\n${cvExcerpt}` : "",
    existingListText.length ? `\n--- ALREADY REGISTERED PORTALS (DO NOT REPEAT THESE) ---\n${existingListText.join("\n")}` : "",
    "",
    "INSTRUCTIONS:",
    "1. Use live web search to find 5 to 12 currently active company career portals or ATS job boards (Greenhouse, Lever, Ashby, Workday, SmartRecruiters, Workable, Kalibrr, or official company career pages) that hire for the Target Roles in the Allowed Locations as of " + today + ".",
    "2. Prefer direct ATS URLs (e.g. https://boards.greenhouse.io/company, https://jobs.lever.co/company, https://jobs.ashbyhq.com/company) or official verified careers URLs.",
    "3. Emit EACH discovered portal on its own line in this exact JSON format:",
    '<<portal:{"name":"Company Name","careers_url":"https://...","provider":"greenhouse|lever|ashby|workday|workable|smartrecruiters|kalibrr|generic-web|","reason":"short reason in Indonesian"}>>',
    "4. Leave provider as empty string if unsure so the scanner auto-detects.",
    "5. Also write a short Indonesian summary explaining the discovered portals and their current hiring relevance.",
    "6. Never invent URLs or repeat portals already registered above.",
  ]
    .filter(Boolean)
    .join("\n");

  const prepared = await preparePromptWithPipeline({
    username: actorUsername,
    slot: "portal_scan",
    rawPrompt: prompt,
    untrustedText: body.query?.trim() || "",
    variables: {
      query: body.query?.trim() || "",
      profile: profileExcerpt,
      cv_excerpt: cvExcerpt,
    },
    presetIdOverride: body.presetId,
    templateIdOverride: body.promptId,
  });
  if (prepared.guardrailBlocked) {
    return Response.json({ error: prepared.guardrailReason || "Input diblokir oleh Guardrails." }, { status: 400 });
  }

  let rawAiText = "";
  let usage = null;
  try {
    const res = await callDirectAiWithUsage(prepared.prompt, childEnv, {
      webSearch: true,
      providerOverride: body.aiProvider,
      modelOverride: body.aiModel,
      temperature: prepared.preset.temperature,
    });
    rawAiText = res.text;
    usage = res.usage;
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "AI portal scan failed" },
      { status: 500 },
    );
  }

  const parsed = parseAiDiscoveredPortals(rawAiText);
  const uniqueCandidates: CandidatePortal[] = [];
  for (const p of parsed.portals) {
    const nameKey = p.name.toLowerCase();
    const urlKey = normalizeUrlKey(p.careers_url);
    if (existingNames.has(nameKey) || existingUrls.has(urlKey)) continue;
    existingNames.add(nameKey);
    existingUrls.add(urlKey);
    uniqueCandidates.push(p);
  }

  const checks = await Promise.all(
    uniqueCandidates.map(async (c) => ({
      candidate: c,
      check: await verifyPortalUrl(c.careers_url),
    })),
  );

  const addedPortals: AddedPortalResult[] = [];
  const rejectedPortals: Array<{ name: string; careers_url: string; status: number | null }> = [];

  for (const { candidate, check } of checks) {
    if (!check.ok) {
      rejectedPortals.push({ name: candidate.name, careers_url: candidate.careers_url, status: check.status });
      continue;
    }
    const entry: Record<string, unknown> = {
      name: candidate.name,
      careers_url: candidate.careers_url,
      enabled: true,
    };
    if (candidate.provider) entry.provider = candidate.provider;
    tracked.push(entry);
    addedPortals.push({ ...candidate, httpStatus: check.status });
  }

  if (addedPortals.length > 0) {
    doc.tracked_companies = tracked;
    atomicWriteWithBackup(portalsPath, yaml.dump(doc, { lineWidth: 100, noRefs: true }));
  }

  return Response.json({
    ok: true,
    today,
    addedCount: addedPortals.length,
    addedPortals,
    rejectedPortals,
    companies: readPortalsState(doc).companies,
    aiSummary: parsed.summary,
    usage,
  });
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, (actor) => _POSTImpl(req as any, actor?.username || "local"));
}
