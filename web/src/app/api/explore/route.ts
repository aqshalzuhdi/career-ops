import { withApiAuth } from "@/lib/user-context";
import { NextRequest } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { employerRequest, CHINA_PRESET } from "@/lib/employer-preset.mjs";
import { runEmployerDiscovery } from "@/lib/core/employer-discovery.mjs";
import { runMyPortalsDiscovery } from "@/lib/core/my-portals-scan.mjs";
import { runDiscovery } from "@/lib/core/scan";
import { careerOpsRoot, portalsConfigPath, rootScript, userChildEnv } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { parseExplorePatch, DEFAULT_FILTERS, type DiscoveredOffer, type ScanEvent } from "@/lib/explore";
import { scannerMissingBody, SCANNER_MISSING_STATUS } from "@/lib/explore-error.mjs";
import { readJsonObject } from "@/lib/json-body";
import { recordErrorLog } from "@/lib/error-logger";
import { appendTrafficLog, type AuthenticatedUser } from "@/lib/auth-rbac";

const UNCATEGORIZED_COMPANY = "Company Uncategorized";

function isGenericExploreSource(value: unknown): boolean {
  const s = String(value || "").trim().toLowerCase();
  return !s || /^(generic([_-]web([_-]api)?)?|scheduled([_-]?\s*scans?)?|unknown|default|career-ops|local-parser|.+-api)$/i.test(s);
}

function normalizeExploreOffers(offers: DiscoveredOffer[]): DiscoveredOffer[] {
  return offers.map((o) => {
    const rawCompany = String(o.company || "").trim();
    const rawSource = String((o as Record<string, unknown>).source || "").trim();
    const company = !isGenericExploreSource(rawCompany) ? rawCompany : UNCATEGORIZED_COMPANY;
    const source = !isGenericExploreSource(rawSource) ? rawSource : company;
    return { ...o, company, source } as DiscoveredOffer;
  });
}

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

function sortOffersNewestFirst(offers: DiscoveredOffer[]): DiscoveredOffer[] {
  return [...offers].sort((a, b) => {
    const da = a.postedAt ? Date.parse(`${a.postedAt.slice(0, 10)}T00:00:00Z`) : 0;
    const db = b.postedAt ? Date.parse(`${b.postedAt.slice(0, 10)}T00:00:00Z`) : 0;
    const va = Number.isFinite(da) ? da : 0;
    const vb = Number.isFinite(db) ? db : 0;
    return vb - va;
  });
}

async function _POSTImpl(req: NextRequest, user: AuthenticatedUser | null) {
  const startedAt = Date.now();
  const owner = user?.username || req.headers.get("x-career-ops-user")?.trim() || "default";
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "-";
  const body = (await readJsonObject(req)) ?? {};

  const employer = body.preset === CHINA_PRESET;
  const myPortals = body.preset === "my-portals";

  if (body.preset && !employer && !myPortals) {
    return Response.json({ error: "Unknown discovery preset." }, { status: 400 });
  }
  if (employer) {
    try {
      employerRequest(body);
    } catch (e) {
      return Response.json({ error: e instanceof Error ? e.message : "Invalid sources" }, { status: 400 });
    }
  }
  const filters = parseExplorePatch(body, DEFAULT_FILTERS);

  if (!myPortals && !fs.existsSync(rootScript(employer ? "scan" : "scan-ats-full"))) {
    return Response.json(scannerMissingBody(), { status: SCANNER_MISSING_STATUS });
  }

  const abort = new AbortController();
  req.signal.addEventListener("abort", () => abort.abort(), { once: true });
  if (req.signal.aborted) abort.abort();
  const encoder = new TextEncoder();
  const root = careerOpsRoot();
  const portalsPath = portalsConfigPath(root);
  const codeRoot = resolveCodeRoot(process.cwd(), process.env);

  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: unknown) => {
        try {
          controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
        } catch {
          
        }
      };
      send({
        kind: "start",
        ats: myPortals ? ["portals.yml"] : employer ? filters.employers ?? [] : filters.ats,
        sinceDays: employer ? 0 : filters.sinceDays,
        limit: employer || myPortals ? 0 : filters.limitPerAts,
        free: true,
      } satisfies ScanEvent);
      let offers: DiscoveredOffer[] = [];
      try {
        if (myPortals) {
          offers = (await runMyPortalsDiscovery(filters, {
            portalsPath,
            codeRoot,
            geminiApiKey: userChildEnv().GEMINI_API_KEY || "",
            signal: abort.signal,
            onEvent: (e: ScanEvent) => send(e),
          })) as DiscoveredOffer[];
        } else if (employer) {
          offers = await runEmployerDiscovery(body, {
            codeRoot: path.dirname(rootScript("scan")),
            signal: abort.signal,
            onEvent: (e: ScanEvent) => send(e),
          });
        } else {
          offers = await runDiscovery(filters, (e: ScanEvent) => send(e));
        }
      } catch (err) {
        void recordErrorLog({
          username: owner,
          ip,
          source: "explore-api",
          method: "POST",
          path: "/api/explore",
          status: 500,
          error: err,
        });
        send({ kind: "error", message: err instanceof Error ? err.message : "discovery failed" } satisfies ScanEvent);
      }
      const sortedOffers = sortOffersNewestFirst(normalizeExploreOffers(offers));
      void appendTrafficLog({
        username: owner,
        ip,
        category: "explore",
        method: "POST",
        path: "/api/explore",
        status: 200,
        detail: `preset=${myPortals ? "my-portals" : employer ? CHINA_PRESET : "ats"} offers=${sortedOffers.length}`,
        durationMs: Date.now() - startedAt,
      });
      send({ kind: "done", count: sortedOffers.length, offers: sortedOffers, cost: { tokens: 0, usd: 0 } } satisfies ScanEvent);
      controller.close();
    },
    cancel() {
      abort.abort();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, (user) => _POSTImpl(req as any, user));
}
