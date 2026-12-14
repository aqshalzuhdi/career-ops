import fs from "node:fs";
import type { NextRequest } from "next/server";
import * as yaml from "js-yaml";
import { withApiAuth } from "@/lib/user-context";
import { careerOpsRoot, portalsConfigPath, userChildEnv } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { runMyPortalsDiscovery } from "@/lib/core/my-portals-scan.mjs";
import { callDirectAiWithUsage, hasConfiguredAiKey, type DirectAiUsage } from "@/lib/direct-ai";
import { recordUserAiUsage } from "@/lib/ai-usage-ledger";
import { readJsonObject } from "@/lib/json-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

type TrackedPortal = {
  name: string;
  careers_url: string;
  provider?: string;
};

type ScannedOffer = {
  url: string;
  company: string;
  title: string;
  location: string;
  postedAt: string;
  ats: string;
  source: string;
  why?: string;
};

type PortalScanMeta = {
  name: string;
  careers_url: string;
  provider: string;
  httpStatus: number | null;
  liveMatches: number;
  pageTitle: string;
  excerpt: string;
};

function cleanStrings(v: unknown): string[] {
  return Array.isArray(v) ? v.map((x) => String(x || "").trim()).filter(Boolean) : [];
}

async function fetchPortalSnapshot(pt: TrackedPortal): Promise<{ httpStatus: number | null; pageTitle: string; excerpt: string }> {
  try {
    const res = await fetch(pt.careers_url, {
      method: "GET",
      redirect: "follow",
      cache: "no-store",
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; career-ops/1.0)",
        Accept: "text/html,application/xhtml+xml,application/json",
      },
      signal: AbortSignal.timeout(5000),
    });
    const raw = await res.text();
    const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw);
    const pageTitle = titleMatch ? titleMatch[1].replace(/\s+/g, " ").trim().slice(0, 120) : "";
    const cleaned = raw
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return { httpStatus: res.status, pageTitle, excerpt: cleaned.slice(0, 1600) };
  } catch {
    return { httpStatus: null, pageTitle: "", excerpt: "" };
  }
}

function parseAiPortalOutput(raw: string): { summary: string; offers: ScannedOffer[] } {
  const offers: ScannedOffer[] = [];
  const keptLines: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const m = /^\s*<<offer:(\{.*\})>>\s*$/.exec(line);
    if (m) {
      try {
        const obj = JSON.parse(m[1]) as Record<string, unknown>;
        const url = typeof obj.url === "string" ? obj.url.trim() : "";
        const title = typeof obj.title === "string" ? obj.title.trim() : "";
        const company = typeof obj.company === "string" ? obj.company.trim() : "";
        if (/^https?:\/\//i.test(url) && title) {
          offers.push({
            url,
            company: company || "Portal",
            title,
            location: typeof obj.location === "string" ? obj.location.trim() : "",
            postedAt: typeof obj.postedAt === "string" ? obj.postedAt.trim().slice(0, 10) : "",
            ats: typeof obj.ats === "string" && obj.ats.trim() ? obj.ats.trim() : "ai-portal",
            source: "portals-ai",
            why: typeof obj.why === "string" ? obj.why.trim() : undefined,
          });
        }
      } catch {
        continue;
      }
      continue;
    }
    keptLines.push(line);
  }
  return { summary: keptLines.join("\n").trim(), offers };
}

async function _POSTImpl(req: Request) {
  const body = (await readJsonObject<{
    useAi?: boolean;
    aiProvider?: string;
    aiModel?: string;
    query?: string;
    sinceDays?: number;
  }>(req)) ?? {};

  const dataRoot = careerOpsRoot();
  const portalsPath = portalsConfigPath(dataRoot);
  if (!fs.existsSync(portalsPath)) {
    return Response.json(
      {
        code: "PORTALS_MISSING",
        error: "portals.yml belum ada. Tambahkan minimal 1 portal perusahaan aktif terlebih dahulu.",
      },
      { status: 400 },
    );
  }

  let doc: Record<string, unknown> | null = null;
  try {
    const parsed = yaml.load(fs.readFileSync(portalsPath, "utf8"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      doc = parsed as Record<string, unknown>;
    }
  } catch {
    doc = null;
  }

  const rawTracked = Array.isArray(doc?.tracked_companies) ? doc.tracked_companies : [];
  const enabledPortals: TrackedPortal[] = [];
  for (const item of rawTracked) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    if (rec.enabled === false) continue;
    const name = typeof rec.name === "string" ? rec.name.trim() : "";
    const careersUrl = typeof rec.careers_url === "string" ? rec.careers_url.trim() : "";
    const provider = typeof rec.provider === "string" ? rec.provider.trim() : "";
    if (!name || !/^https?:\/\//i.test(careersUrl)) continue;
    enabledPortals.push({ name, careers_url: careersUrl, provider: provider || undefined });
  }

  if (enabledPortals.length === 0) {
    return Response.json(
      {
        code: "PORTALS_MISSING",
        error: "Belum ada portal aktif di portals.yml. Tambahkan atau aktifkan minimal 1 portal terlebih dahulu.",
      },
      { status: 400 },
    );
  }

  const tf = (doc?.title_filter && typeof doc.title_filter === "object" ? doc.title_filter : {}) as Record<string, unknown>;
  const lf = (doc?.location_filter && typeof doc.location_filter === "object" ? doc.location_filter : {}) as Record<string, unknown>;
  const sinceDays = typeof body.sinceDays === "number" && Number.isFinite(body.sinceDays) ? body.sinceDays : 30;
  const filters = {
    positive: cleanStrings(tf.positive),
    negative: cleanStrings(tf.negative),
    allow: cleanStrings(lf.allow),
    alwaysAllow: cleanStrings(lf.always_allow),
    block: cleanStrings(lf.block),
    blockHard: cleanStrings(lf.block_hard),
    sinceDays,
  };

  const childEnv = userChildEnv(process.env);
  const codeRoot = resolveCodeRoot(process.cwd(), process.env);
  const liveOffers = (await runMyPortalsDiscovery(filters, {
    portalsPath,
    codeRoot,
    geminiApiKey: childEnv.GEMINI_API_KEY || "",
    signal: req.signal,
    onEvent: () => {},
  })) as ScannedOffer[];

  const countByCompany = new Map<string, number>();
  for (const o of liveOffers) {
    const key = String(o.company || "").toLowerCase();
    countByCompany.set(key, (countByCompany.get(key) || 0) + 1);
  }

  const snapshots = await Promise.all(
    enabledPortals.slice(0, 8).map(async (pt): Promise<PortalScanMeta> => {
      const snap = await fetchPortalSnapshot(pt);
      return {
        name: pt.name,
        careers_url: pt.careers_url,
        provider: pt.provider || "auto",
        httpStatus: snap.httpStatus,
        liveMatches: countByCompany.get(pt.name.toLowerCase()) || 0,
        pageTitle: snap.pageTitle,
        excerpt: snap.excerpt,
      };
    }),
  );

  const today = new Date().toISOString().slice(0, 10);
  const useAi = body.useAi !== false;
  let aiSummary = "";
  let aiOffers: ScannedOffer[] = [];
  let aiError: string | null = null;
  let usage: DirectAiUsage | null = null;

  if (useAi) {
    if (!hasConfiguredAiKey(childEnv) && !body.aiProvider) {
      aiError = "Belum ada API Key AI yang terpasang untuk provider aktif. Isi API key di menu AI & Usage.";
    } else {
      const focus = typeof body.query === "string" && body.query.trim() ? body.query.trim() : "lowongan terbaru yang relevan";
      const portalContext = snapshots
        .map(
          (s, idx) =>
            `${idx + 1}. ${s.name} (${s.careers_url}) | provider: ${s.provider} | HTTP: ${s.httpStatus ?? "timeout"} | ATS matches: ${s.liveMatches}${s.pageTitle ? ` | Title: ${s.pageTitle}` : ""}\nExcerpt: ${s.excerpt || "(no text)"}`,
        )
        .join("\n\n");
      const atsOfferText = liveOffers
        .slice(0, 40)
        .map((o) => `- [${o.company}] ${o.title} | ${o.location || "unspecified"} | posted: ${o.postedAt || "recent"} | ${o.url}`)
        .join("\n");

      const prompt = [
        `Today is ${today}.`,
        `You are scanning the user's configured company career portals to provide the LATEST up-to-date status and open job vacancies as of ${today}.`,
        `User focus: ${focus}`,
        `Configured filters -> title positive: [${filters.positive.join(", ")}], location allow: [${filters.allow.join(", ")}]`,
        "",
        "--- LIVE PORTAL SNAPSHOTS ---",
        portalContext,
        atsOfferText ? `\n--- LIVE ATS VACANCIES FETCHED TODAY (${today}) ---\n${atsOfferText}` : "",
        "",
        "INSTRUCTIONS:",
        "1. Write a concise summary in Indonesian covering the latest status and hiring focus of each configured portal based strictly on the live snapshots above (and live web search if available).",
        "2. For any additional fresh open job postings found from those portals (not invented), emit one JSON line per role in exact format:",
        '<<offer:{"url":"https://...","title":"...","company":"...","location":"...","postedAt":"YYYY-MM-DD","ats":"ai-portal","why":"..."}>>',
        "3. Never invent or guess URLs.",
      ].join("\n");

      try {
        const res = await callDirectAiWithUsage(prompt, childEnv, {
          webSearch: true,
          providerOverride: body.aiProvider,
          modelOverride: body.aiModel,
        });
        usage = res.usage;
        recordUserAiUsage(dataRoot, res.usage);
        const parsed = parseAiPortalOutput(res.text);
        aiSummary = parsed.summary;
        const existingUrls = new Set(liveOffers.map((o) => o.url));
        aiOffers = parsed.offers.filter((o) => !existingUrls.has(o.url));
      } catch (err) {
        aiError = err instanceof Error ? err.message : "AI portal scan failed";
      }
    }
  }

  return Response.json({
    ok: true,
    today,
    scannedPortals: snapshots.map(({ excerpt: _excerpt, ...rest }) => rest),
    offers: [...liveOffers, ...aiOffers],
    aiSummary,
    aiError,
    usage,
  });
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, () => _POSTImpl(req as any));
}
