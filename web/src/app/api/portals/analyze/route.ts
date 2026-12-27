import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import { NextResponse, type NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { appendTrafficLog, type AuthenticatedUser } from "@/lib/auth-rbac";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { readJsonObject } from "@/lib/json-body";
import { recordErrorLog } from "@/lib/error-logger";
import { resolvePortalCookieHeader } from "@/lib/portal-vault";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function resolveOwnerUsername(req: NextRequest, user: AuthenticatedUser | null): string {
  if (user?.username) return user.username;
  return req.headers.get("x-career-ops-user")?.trim() || "default";
}

function resolveIp(req: NextRequest): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "-";
}

async function _POST(req: NextRequest, user: AuthenticatedUser | null) {
  const startedAt = Date.now();
  const requestId = req.headers.get("x-request-id") || crypto.randomUUID();
  const username = resolveOwnerUsername(req, user);
  const ip = resolveIp(req);

  try {
    const body = (await readJsonObject<Record<string, unknown>>(req)) || {};
    const startUrl = String(body.startUrl || "").trim();
    const portalId = body.portalId ? String(body.portalId).trim() : undefined;
    const engine = ["auto", "http", "playwright", "http_json"].includes(String(body.engine || "auto"))
      ? String(body.engine || "auto")
      : "auto";

    if (!startUrl) {
      return NextResponse.json({ error: "startUrl is required." }, { status: 400 });
    }

    const codeRoot = resolveCodeRoot(process.cwd(), process.env);

    if (engine === "http_json") {
      const jsonModPath = path.join(codeRoot, "lib", "extraction", "http-json-engine.mjs");
      const runnerModPath = path.join(codeRoot, "lib", "extraction", "extraction-runner.mjs");
      const jsonMod = (await import(/* webpackIgnore: true */ pathToFileURL(jsonModPath).href)) as {
        fetchHttpJsonPayload: (url: string, extraction: Record<string, unknown>, opts: Record<string, unknown>) => Promise<{ json: unknown; method: string; url: string }>;
        unwrapJsonPayload: (rawJson: unknown, cfg: Record<string, unknown>) => { segmentCount: number; segmentSummaries?: Array<{ index: number; keys: string[]; arrays: Array<{ key: string; length: number }> }>; items: Array<Record<string, unknown>> };
        getByDotPath: (obj: unknown, dotPath: string) => unknown;
        formatJsonExtractedValue: (val: unknown, fieldHint?: string) => string;
        collectJsonCandidatePaths: (items: unknown[], opts?: { maxDepth?: number | null; maxPaths?: number }) => string[];
      };
      const runnerMod = (await import(/* webpackIgnore: true */ pathToFileURL(runnerModPath).href)) as {
        validateExtractionUrl: (url: string) => void;
      };

      const reqIn = body.request && typeof body.request === "object" && !Array.isArray(body.request)
        ? (body.request as Record<string, unknown>)
        : {};
      const unwrapIn = body.response_unwrap && typeof body.response_unwrap === "object" && !Array.isArray(body.response_unwrap)
        ? (body.response_unwrap as Record<string, unknown>)
        : {};

      const rawHeaders = reqIn.headers && typeof reqIn.headers === "object" && !Array.isArray(reqIn.headers)
        ? { ...(reqIn.headers as Record<string, string>) }
        : {};
      const hasCookieHeader = Object.keys(rawHeaders).some((k) => k.toLowerCase() === "cookie");
      if (!hasCookieHeader) {
        const vaultCookie = await resolvePortalCookieHeader(username, {
          userPortalId: portalId,
          url: String(reqIn.url || startUrl).trim(),
        });
        if (vaultCookie) {
          rawHeaders.Cookie = vaultCookie;
        }
      }
      const requestCfg = {
        method: String(reqIn.method || "POST").toUpperCase() === "GET" ? "GET" : "POST",
        url: String(reqIn.url || startUrl).trim(),
        page_size: Math.max(1, Math.min(200, Number(reqIn.page_size) || 20)),
        body_template: typeof reqIn.body_template === "string" ? reqIn.body_template : "",
        headers: rawHeaders,
      };
      const unwrapCfg = {
        root_path: String(unwrapIn.root_path || "").trim(),
        split_delimiter: typeof unwrapIn.split_delimiter === "string" ? unwrapIn.split_delimiter : "",
        ...(unwrapIn.segment_index !== undefined && unwrapIn.segment_index !== null && unwrapIn.segment_index !== ""
          ? { segment_index: Math.max(0, Math.min(20, Number(unwrapIn.segment_index) || 0)) }
          : {}),
        items_path: String(unwrapIn.items_path || "").trim(),
      };
      const rawMaxDepth = body.maxDepth ?? unwrapIn.max_depth;
      const maxDepth =
        rawMaxDepth === undefined || rawMaxDepth === null || String(rawMaxDepth).trim() === ""
          ? null
          : Number.isFinite(Number(rawMaxDepth)) && Number(rawMaxDepth) > 0
            ? Math.min(12, Math.floor(Number(rawMaxDepth)))
            : null;

      const fetched = await jsonMod.fetchHttpJsonPayload(
        requestCfg.url,
        { request: requestCfg, response_unwrap: unwrapCfg, limits: { timeout_ms: 25000 } },
        { pageNum: 1, pageSize: requestCfg.page_size, validateUrlFn: runnerMod.validateExtractionUrl },
      );
      const unwrapped = jsonMod.unwrapJsonPayload(fetched.json, unwrapCfg);
      const detectedKeys = jsonMod.collectJsonCandidatePaths(unwrapped.items, { maxDepth, maxPaths: 200 });

      const guessTarget = (k: string): string => {
        const l = k.toLowerCase();
        if (l.includes("title") || l.includes("position") || l.includes("jobname")) return "title";
        if (l.includes("url") || l.includes("link")) return "url";
        if (l.includes("city") || l.includes("location") || l.includes("lokasi")) return "location";
        if (l.includes("desc")) return "description";
        if (l.includes("date") || l.includes("posted")) return "postedAt";
        if (l.includes("company") || l.includes("org")) return "company";
        return "custom";
      };

      const candidateFields = detectedKeys.map((key) => {
        const samples = unwrapped.items
          .slice(0, 3)
          .map((it) => {
            if (!it || typeof it !== "object") return "";
            const rawVal = jsonMod.getByDotPath(it, key);
            return jsonMod.formatJsonExtractedValue(rawVal, key);
          })
          .filter(Boolean)
          .map((s) => s.slice(0, 120));
        return {
          key,
          label: key,
          selector: key,
          dataType: /desc/i.test(key) ? "html_to_text" : "string",
          sampleValues: samples,
          matchCount: samples.length,
          confidence: samples.length > 0 ? 0.9 : 0.4,
          suggestedTarget: guessTarget(key),
        };
      });

      const report = {
        analysisId: crypto.randomUUID(),
        status: "ok",
        page: {
          requestedUrl: startUrl,
          url: requestCfg.url,
          title: `JSON API (${requestCfg.method}) — ${unwrapped.items.length} items`,
          httpStatus: 200,
          engine: "http_json",
          renderDurationMs: Date.now() - startedAt,
          pageType: "json_api",
          confidence: unwrapped.items.length > 0 ? 0.95 : 0.4,
          evidence: [
            `Unwrapped ${unwrapped.segmentCount} segment(s)`,
            `Detected ${unwrapped.items.length} item(s), ${detectedKeys.length} key(s)`,
            ...((unwrapped.segmentSummaries || []).map((s) =>
              `Segment ${s.index}: ${s.arrays.length ? s.arrays.map((a) => `${a.key}(${a.length})`).join(", ") : s.keys.slice(0, 6).join(", ") || "empty"}`
            )),
          ],
          accessStatus: "ok",
        },
        candidateContainers: [
          {
            suggestedSelector: unwrapCfg.items_path || "(auto array)",
            matchCount: unwrapped.items.length,
            candidateLinkCount: 0,
            sampleText: detectedKeys.slice(0, 8).join(", ") || "No object keys detected",
            confidence: unwrapped.items.length > 0 ? 0.95 : 0.3,
            confidenceLabel: unwrapped.items.length > 0 ? "High" : "Low",
          },
        ],
        candidateFields,
        actions: [],
        warnings: unwrapped.items.length === 0
          ? [
              "Array lowongan belum terdeteksi — cek daftar Segment di Evidence di bawah lalu isi Segment Index / Items Path.",
            ]
          : [],
        httpJsonMeta: {
          request: requestCfg,
          response_unwrap: unwrapCfg,
          segmentCount: unwrapped.segmentCount,
          detectedKeys,
        },
      };

      appendTrafficLog({
        requestId,
        username,
        ip,
        durationMs: Date.now() - startedAt,
        category: "API",
        method: requestCfg.method,
        path: "/api/portals/analyze",
        status: 200,
        detail: `http_json analysis (${unwrapped.items.length} items, ${unwrapped.segmentCount} segments)`,
      });
      return NextResponse.json(report);
    }

    const modPath = path.join(codeRoot, "lib", "extraction", "url-analyzer.mjs");
    const mod = (await import(/* webpackIgnore: true */ pathToFileURL(modPath).href)) as {
      analyzePortalUrl: (params: {
        startUrl: string;
        portalId?: string;
        engine?: string;
      }) => Promise<Record<string, unknown>>;
    };
    const report = await mod.analyzePortalUrl({ startUrl, portalId, engine });

    appendTrafficLog({
      requestId,
      username,
      ip,
      durationMs: Date.now() - startedAt,
      category: "API",
      method: "POST",
      path: "/api/portals/analyze",
      status: 200,
      detail: `URL analysis ${String((report.page as { pageType?: string } | undefined)?.pageType || "unknown")}`,
    });

    return NextResponse.json(report);
  } catch (err) {
    const errObj = err && typeof err === "object" ? (err as { code?: unknown; upstreamStatus?: unknown }) : {};
    const code = "code" in errObj ? String(errObj.code || "") : "";
    const upstreamStatus = typeof errObj.upstreamStatus === "number" ? errObj.upstreamStatus : undefined;
    const isUpstream4xx = upstreamStatus !== undefined && upstreamStatus >= 400 && upstreamStatus < 500;
    const status = code === "SOURCE_URL_INVALID" ? 400 : isUpstream4xx ? 422 : 502;
    await recordErrorLog({
      requestId,
      username,
      ip,
      source: "portals-analyze",
      method: "POST",
      path: "/api/portals/analyze",
      status,
      error: err instanceof Error ? err : new Error(String(err)),
    });
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "URL analysis failed.",
        ...(upstreamStatus !== undefined ? { upstreamStatus } : {}),
      },
      { status }
    );
  }
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, (user) => _POST(req, user));
}
