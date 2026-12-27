import { NextRequest, NextResponse } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { hasPermission, type AuthenticatedUser } from "@/lib/auth-rbac";
import fs from "node:fs";
import * as yaml from "js-yaml";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import { recordErrorLog } from "@/lib/error-logger";
import { careerOpsRoot, portalsConfigPath } from "@/lib/career-ops";
import { loadPortalsYamlFromMysql } from "@/lib/portals-mysql-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RawBreakdownRow = {
  id: number;
  run_id: string;
  job_id: string;
  company: string;
  title: string;
  location: string;
  portal: string;
  url: string | null;
  status: string;
  reason: string;
  created_at: string | Date;
};

type GroupedJob = {
  groupKey: string;
  id: number;
  runId: string;
  jobId: string;
  sourceType: "scheduled" | "explore_manual";
  company: string;
  title: string;
  location: string;
  portal: string;
  url: string;
  status: string;
  reason: string;
  createdAt: string;
  dateKey: string;
  seenCount: number;
};

type PaginatedResult<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

const STOPWORDS = new Set([
  "dan", "atau", "yang", "untuk", "di", "ke", "dari", "pada", "dengan", "ini", "itu",
  "the", "and", "for", "with", "from", "our", "you", "your", "are", "all", "new",
  "pt", "tbk", "cv", "inc", "ltd", "corp", "indonesia", "area", "region", "staff",
  "junior", "senior", "lead", "head", "mgr", "manager", "officer", "specialist",
  "intern", "internship", "fresh", "graduate", "full", "time", "part", "contract",
  "remote", "hybrid", "onsite", "wfh", "wfo", "urgent", "hiring", "lowongan",
]);

function isGenericLabel(value: string): boolean {
  const s = String(value || "").trim().toLowerCase();
  return !s || /^(generic([_-]web([_-]api)?)?|scheduled([_-]?\s*scans?)?|unknown|default|career-ops|local-parser|.+-api)$/i.test(s);
}

function normalizeUrlKey(rawUrl: string): string {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) return "";
  try {
    const u = new URL(trimmed);
    u.hash = "";
    const hostPath = `${u.origin}${u.pathname}`.toLowerCase().replace(/\/+$/, "");
    const idParam = u.searchParams.get("id") || u.searchParams.get("job_id") || u.searchParams.get("gh_jid") || "";
    return idParam ? `${hostPath}?id=${idParam.toLowerCase()}` : hostPath;
  } catch {
    return trimmed.toLowerCase().replace(/\/+$/, "");
  }
}

function buildGroupKey(row: RawBreakdownRow): string {
  const urlKey = normalizeUrlKey(String(row.url || ""));
  if (urlKey) return `u:${urlKey}`;
  const comp = String(row.company || "").trim().toLowerCase();
  const title = String(row.title || "").trim().toLowerCase().replace(/\s+/g, " ");
  const loc = String(row.location || "").trim().toLowerCase().replace(/\s+/g, " ");
  return `t:${comp}|${title}|${loc}`;
}

function toIsoStringSafe(value: string | Date): string {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? new Date(0).toISOString() : value.toISOString();
  const s = String(value || "").trim();
  if (!s) return new Date(0).toISOString();
  const normalized = s.includes("T") ? s : `${s.replace(" ", "T")}Z`;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : s;
}

function extractTitleTokens(title: string): string[] {
  const cleaned = String(title || "")
    .toLowerCase()
    .replace(/[^a-z0-9+#.\s/-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return [];
  const words = cleaned
    .split(/[\s/-]+/)
    .map((w) => w.replace(/^[.]+|[.]+$/g, ""))
    .filter((w) => w.length >= 2 && !/^\d+$/.test(w) && !STOPWORDS.has(w));
  const tokens = new Set<string>();
  for (const w of words) {
    tokens.add(w);
  }
  for (let i = 0; i < words.length - 1; i += 1) {
    tokens.add(`${words[i]} ${words[i + 1]}`);
  }
  return Array.from(tokens);
}

function parsePositiveInt(raw: string | null, fallback: number, min: number, max: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function paginate<T>(list: T[], page: number, pageSize: number): PaginatedResult<T> {
  const total = list.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.max(1, Math.min(page, totalPages));
  const start = (safePage - 1) * pageSize;
  return {
    items: list.slice(start, start + pageSize),
    total,
    page: safePage,
    pageSize,
    totalPages,
  };
}

function roundPct(num: number, den: number): number {
  if (!den || den <= 0) return 0;
  return Math.round((num / den) * 1000) / 10;
}

function resolveIp(req: NextRequest): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "-";
}

async function _GETImpl(req: NextRequest, user: AuthenticatedUser | null) {
  const username = user?.username || req.headers.get("x-career-ops-user")?.trim() || "default";
  const permissions = {
    canRead: !user || hasPermission(user, "intake.vacancies_insights.read"),
    canUpdate: !user || hasPermission(user, "intake.vacancies_insights.update"),
  };
  const sp = req.nextUrl.searchParams;
  const rawDays = Number(sp.get("days") || 30);
  const days = [7, 14, 30, 90].includes(rawDays) ? rawDays : 30;
  const portalFilter = String(sp.get("portal") || "").trim().toLowerCase();
  const sourceFilter = String(sp.get("source") || "all").trim().toLowerCase();

  const locQ = String(sp.get("locQ") || "").trim().toLowerCase();
  const locPage = parsePositiveInt(sp.get("locPage"), 1, 1, 500);
  const locPageSize = parsePositiveInt(sp.get("locPageSize"), 8, 5, 50);

  const tokQ = String(sp.get("tokQ") || "").trim().toLowerCase();
  const tokPage = parsePositiveInt(sp.get("tokPage"), 1, 1, 500);
  const tokPageSize = parsePositiveInt(sp.get("tokPageSize"), 8, 5, 50);

  const portalQ = String(sp.get("portalQ") || "").trim().toLowerCase();
  const portalPage = parsePositiveInt(sp.get("portalPage"), 1, 1, 500);
  const portalPageSize = parsePositiveInt(sp.get("portalPageSize"), 10, 5, 50);

  const isDetailMode = sp.get("detail") === "1";
  const detailPortal = String(sp.get("detailPortal") || "").trim().toLowerCase();
  const detailCompany = String(sp.get("detailCompany") || "").trim().toLowerCase();
  const detailMetricRaw = String(sp.get("detailMetric") || "unique").trim().toLowerCase();
  const detailMetric = ["unique", "added", "skipped_location", "empty_location", "skipped_title", "skipped_dup"].includes(detailMetricRaw)
    ? detailMetricRaw
    : "unique";
  const detailQ = String(sp.get("detailQ") || "").trim().toLowerCase();
  const detailPage = parsePositiveInt(sp.get("detailPage"), 1, 1, 500);
  const detailPageSize = parsePositiveInt(sp.get("detailPageSize"), 10, 5, 50);

  const emptyPaginated = <T,>(pageSize: number): PaginatedResult<T> => ({
    items: [],
    total: 0,
    page: 1,
    pageSize,
    totalPages: 1,
  });

  if (!isMysqlEnabled()) {
    if (isDetailMode) {
      return NextResponse.json({
        enabled: false,
        detail: {
          metric: detailMetric,
          portal: detailPortal,
          company: detailCompany,
          ...emptyPaginated(detailPageSize),
        },
      });
    }
    return NextResponse.json({
      enabled: false,
      days,
      permissions,
      summary: {
        totalUniqueJobs: 0,
        totalRawEvents: 0,
        added: 0,
        addedRatePct: 0,
        skippedLocation: 0,
        skippedTitle: 0,
        skippedDup: 0,
        skippedAge: 0,
        skippedExperience: 0,
        skippedExpired: 0,
        skippedOther: 0,
      },
      oee: {
        availabilityPct: 0,
        performancePct: 0,
        qualityPct: 0,
        oeePct: 0,
        freshCount: 0,
        relevantCount: 0,
        qualifiedCount: 0,
      },
      statusCatalog: [],
      sourceBreakdown: { scheduled: 0, exploreManual: 0 },
      topSkippedLocations: emptyPaginated(locPageSize),
      topSkippedTitleTokens: emptyPaginated(tokPageSize),
      portalStats: emptyPaginated(portalPageSize),
      dailyTrend: [],
      reasonBreakdown: [],
      availablePortals: [],
      pqInsights: {
        performance: { totalFresh: 0, skippedTitle: 0, lossPct: 0, reasons: [], topPortals: [] },
        quality: {
          totalRelevant: 0,
          added: 0,
          skippedLocation: 0,
          emptyLocationCount: 0,
          nonEmptySkippedLocationCount: 0,
          emptyLocationSharePct: 0,
          lossPct: 0,
          reasons: [],
          topPortals: [],
        },
        recommendations: [],
      },
    });
  }

  try {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const [rawResult] = await pool.query(
      `SELECT id, run_id, job_id, company, title, location, portal, url, status, reason, created_at
       FROM co_scheduled_scan_breakdowns
       WHERE username = ?
         AND created_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? DAY)
       ORDER BY id DESC
       LIMIT 10000`,
      [username, days],
    );
    const rawRows = Array.isArray(rawResult) ? (rawResult as RawBreakdownRow[]) : [];

    const portalUrlMap = new Map<string, string>();
    const urlToPortalNameMap = new Map<string, string>();
    const registerPortalMeta = (rawName: string, rawKey: string, rawUrl: string) => {
      const u = String(rawUrl || "").trim();
      const name = String(rawName || "").trim();
      const key = String(rawKey || "").trim();
      const isValidUrl = /^https?:\/\//i.test(u);
      if (isValidUrl) {
        const k1 = name.toLowerCase();
        const k2 = key.toLowerCase();
        if (k1 && !portalUrlMap.has(k1)) portalUrlMap.set(k1, u);
        if (k2 && !portalUrlMap.has(k2)) portalUrlMap.set(k2, u);
        const humanName = name && !/^https?:\/\//i.test(name) ? name : "";
        if (humanName) {
          const normKey = normalizeUrlKey(u);
          if (normKey && !urlToPortalNameMap.has(normKey)) urlToPortalNameMap.set(normKey, humanName);
          try {
            const origin = new URL(u).origin.toLowerCase();
            if (origin && !urlToPortalNameMap.has(origin)) urlToPortalNameMap.set(origin, humanName);
          } catch {
            // ignore invalid origin
          }
        }
      }
    };
    // Tier 1 SOT: portals.yml (MySQL co_user_portals_config -> fallback U3 -> fallback local file)
    try {
      let yamlText = "";
      const remoteRecord = await loadPortalsYamlFromMysql(username).catch(() => null);
      if (remoteRecord?.yamlContent && remoteRecord.yamlContent.trim()) {
        yamlText = remoteRecord.yamlContent;
      } else {
        const localFile = portalsConfigPath(careerOpsRoot());
        if (fs.existsSync(localFile)) {
          yamlText = fs.readFileSync(localFile, "utf8");
        }
      }
      if (yamlText) {
        const parsed = yaml.load(yamlText) as Record<string, unknown> | null;
        const tracked = Array.isArray(parsed?.tracked_companies) ? parsed.tracked_companies : [];
        for (const entry of tracked) {
          if (!entry || typeof entry !== "object") continue;
          const rec = entry as Record<string, unknown>;
          const name = String(rec.name || "").trim();
          const url = String(rec.careers_url || rec.api || "").trim();
          const key = String(rec.id || name).trim();
          if (url) registerPortalMeta(name, key, url);
        }
      }
    } catch {
      // Optional SOT fallback
    }

    // Tier 2: co_portal_extractions (only fills gaps not already registered from Tier 1)
    try {
      const [exRows] = await pool.query(
        `SELECT portal_id, portal_name, careers_url FROM co_portal_extractions WHERE owner_username = ? ORDER BY updated_at DESC`,
        [username],
      );
      if (Array.isArray(exRows)) {
        for (const r of exRows as Array<{ portal_id?: string; portal_name?: string; careers_url?: string }>) {
          registerPortalMeta(String(r.portal_name || ""), String(r.portal_id || ""), String(r.careers_url || ""));
        }
      }
    } catch {
      // Optional enrichment table
    }

    // Tier 3 (last fallback): co_user_portals
    try {
      const [upRows] = await pool.query(
        `SELECT portal_key, display_name, careers_url FROM co_user_portals WHERE owner_username = ? ORDER BY synced_at DESC`,
        [username],
      );
      if (Array.isArray(upRows)) {
        for (const r of upRows as Array<{ portal_key?: string; display_name?: string; careers_url?: string }>) {
          registerPortalMeta(String(r.display_name || ""), String(r.portal_key || ""), String(r.careers_url || ""));
        }
      }
    } catch {
      // Optional enrichment table
    }

    const resolveHumanPortalName = (rawPortal: string, rawCompany: string, rawJobUrl: string): { label: string; explicitUrl: string } => {
      const p = String(rawPortal || "").trim();
      const c = String(rawCompany || "").trim();
      const looksLikeUrl = (v: string) => /^https?:\/\//i.test(v);

      const lookupByUrl = (candidateUrl: string): { label: string; explicitUrl: string } | null => {
        if (!candidateUrl || !looksLikeUrl(candidateUrl)) return null;
        const norm = normalizeUrlKey(candidateUrl);
        if (norm && urlToPortalNameMap.has(norm)) {
          const label = urlToPortalNameMap.get(norm)!;
          return { label, explicitUrl: portalUrlMap.get(label.toLowerCase()) || candidateUrl };
        }
        try {
          const originKey = new URL(candidateUrl).origin.toLowerCase();
          if (urlToPortalNameMap.has(originKey)) {
            const label = urlToPortalNameMap.get(originKey)!;
            return { label, explicitUrl: portalUrlMap.get(label.toLowerCase()) || candidateUrl };
          }
        } catch {
          // ignore invalid URL
        }
        return null;
      };

      // Priority 1: SOT from /portals (co_user_portals / co_portal_extractions) via job URL or portal URL
      const byJobUrl = lookupByUrl(rawJobUrl);
      if (byJobUrl) return byJobUrl;
      const byPortalUrl = lookupByUrl(p);
      if (byPortalUrl) return byPortalUrl;

      // Priority 2: Direct hostname match when rawPortal is a URL without a /portals entry
      if (looksLikeUrl(p)) {
        try {
          const u = new URL(p);
          if (!isGenericLabel(c) && !looksLikeUrl(c)) {
            return { label: c, explicitUrl: p };
          }
          return { label: u.hostname.replace(/^www\./i, ""), explicitUrl: p };
        } catch {
          // fallback below
        }
      }

      // Priority 3: Stored non-generic portal label from breakdown snapshot
      if (!isGenericLabel(p) && !looksLikeUrl(p)) {
        return { label: p, explicitUrl: portalUrlMap.get(p.toLowerCase()) || "" };
      }

      // Priority 4: Stored non-generic company label
      if (!isGenericLabel(c) && !looksLikeUrl(c)) {
        return { label: c, explicitUrl: portalUrlMap.get(c.toLowerCase()) || "" };
      }
      return { label: "Company Uncategorized", explicitUrl: "" };
    };

    const availablePortalsSet = new Set<string>();
    const groupedMap = new Map<string, GroupedJob>();
    let totalRawMatching = 0;

    for (const row of rawRows) {
      const sourceType: "scheduled" | "explore_manual" =
        String(row.job_id || "").trim() === "explore_manual" ? "explore_manual" : "scheduled";
      const resolvedPortal = resolveHumanPortalName(row.portal, row.company, String(row.url || ""));
      const portalLabel = resolvedPortal.label;
      availablePortalsSet.add(portalLabel);

      if (portalFilter && portalLabel.toLowerCase() !== portalFilter) continue;
      if (sourceFilter === "scheduled" && sourceType !== "scheduled") continue;
      if (sourceFilter === "explore_manual" && sourceType !== "explore_manual") continue;

      totalRawMatching += 1;
      const gKey = buildGroupKey(row);
      const existing = groupedMap.get(gKey);
      const rowStatus = String(row.status || "skipped_other").trim();
      if (existing) {
        existing.seenCount += 1;
        // Preserve earlier "added" status when a later rescan records the same job as "skipped_dup".
        if (existing.status === "skipped_dup" && rowStatus === "added") {
          const addedIso = toIsoStringSafe(row.created_at);
          existing.id = Number(row.id) || existing.id;
          existing.runId = String(row.run_id || existing.runId);
          existing.status = "added";
          existing.reason = String(row.reason || "").trim();
          existing.createdAt = addedIso;
          existing.dateKey = addedIso.slice(0, 10);
        }
        continue;
      }
      const createdAtIso = toIsoStringSafe(row.created_at);
      groupedMap.set(gKey, {
        groupKey: gKey,
        id: Number(row.id) || 0,
        runId: String(row.run_id || ""),
        jobId: String(row.job_id || ""),
        sourceType,
        company: !isGenericLabel(row.company) ? String(row.company).trim() : "Company Uncategorized",
        title: String(row.title || "").trim(),
        location: String(row.location || "").trim(),
        portal: portalLabel,
        url: String(row.url || "").trim(),
        status: String(row.status || "skipped_other").trim(),
        reason: String(row.reason || "").trim(),
        createdAt: createdAtIso,
        dateKey: createdAtIso.slice(0, 10),
        seenCount: 1,
      });
    }

    const uniqueJobs = Array.from(groupedMap.values());

    if (isDetailMode) {
      const matched = uniqueJobs.filter((job) => {
        if (detailPortal && job.portal.toLowerCase() !== detailPortal) return false;
        if (detailCompany && job.company.toLowerCase() !== detailCompany) return false;
        if (detailMetric === "added" && job.status !== "added") return false;
        if (detailMetric === "skipped_location" && job.status !== "skipped_location") return false;
        if (detailMetric === "empty_location" && Boolean(job.location)) return false;
        if (detailMetric === "skipped_title" && job.status !== "skipped_title") return false;
        if (detailMetric === "skipped_dup" && job.status !== "skipped_dup") return false;
        if (detailQ) {
          const hay = `${job.title} ${job.location} ${job.company} ${job.portal} ${job.reason} ${job.status} ${job.url}`.toLowerCase();
          if (!hay.includes(detailQ)) return false;
        }
        return true;
      });
      return NextResponse.json({
        enabled: true,
        detail: {
          metric: detailMetric,
          portal: detailPortal,
          company: detailCompany,
          ...paginate(matched, detailPage, detailPageSize),
        },
      });
    }



    let added = 0;
    let skippedLocation = 0;
    let skippedTitle = 0;
    let skippedDup = 0;
    let skippedAge = 0;
    let skippedExperience = 0;
    let skippedExpired = 0;
    let skippedOther = 0;
    let scheduledCount = 0;
    let exploreManualCount = 0;

    const locMap = new Map<string, { location: string; isEmpty: boolean; count: number; rawEvents: number; samples: GroupedJob[] }>();
    const tokenMap = new Map<string, { token: string; count: number; samples: GroupedJob[] }>();
    const portalMap = new Map<string, {
      portal: string;
      portalUrl: string;
      company: string;
      companyUrl: string;
      totalUnique: number;
      totalRaw: number;
      added: number;
      skippedLocation: number;
      skippedTitle: number;
      skippedDup: number;
      emptyLocationCount: number;
    }>();
    const dailyMap = new Map<string, { date: string; total: number; added: number; skippedLocation: number; skippedTitle: number; skippedDup: number }>();
    const reasonMap = new Map<string, { status: string; reason: string; count: number }>();

    for (const job of uniqueJobs) {
      if (job.sourceType === "explore_manual") exploreManualCount += 1;
      else scheduledCount += 1;

      if (job.status === "added") added += 1;
      else if (job.status === "skipped_location") skippedLocation += 1;
      else if (job.status === "skipped_title") skippedTitle += 1;
      else if (job.status === "skipped_dup") skippedDup += 1;
      else if (job.status === "skipped_age") skippedAge += 1;
      else if (job.status === "skipped_experience") skippedExperience += 1;
      else if (job.status === "skipped_expired") skippedExpired += 1;
      else skippedOther += 1;

      const dayBucket = dailyMap.get(job.dateKey) || { date: job.dateKey, total: 0, added: 0, skippedLocation: 0, skippedTitle: 0, skippedDup: 0 };
      dayBucket.total += 1;
      if (job.status === "added") dayBucket.added += 1;
      if (job.status === "skipped_location") dayBucket.skippedLocation += 1;
      if (job.status === "skipped_title") dayBucket.skippedTitle += 1;
      if (job.status === "skipped_dup") dayBucket.skippedDup += 1;
      dailyMap.set(job.dateKey, dayBucket);

      const pKey = job.portal.toLowerCase();
      let jobOrigin = "";
      if (job.url && /^https?:\/\//i.test(job.url)) {
        try {
          jobOrigin = new URL(job.url).origin;
        } catch {
          jobOrigin = "";
        }
      }
      const pBucket = portalMap.get(pKey) || {
        portal: job.portal,
        portalUrl: portalUrlMap.get(job.portal.toLowerCase()) || jobOrigin,
        company: job.company,
        companyUrl: portalUrlMap.get(job.company.toLowerCase()) || "",
        totalUnique: 0,
        totalRaw: 0,
        added: 0,
        skippedLocation: 0,
        skippedTitle: 0,
        skippedDup: 0,
        emptyLocationCount: 0,
      };
      if (!pBucket.portalUrl && jobOrigin) pBucket.portalUrl = jobOrigin;
      if (!pBucket.companyUrl && portalUrlMap.get(job.company.toLowerCase())) {
        pBucket.companyUrl = portalUrlMap.get(job.company.toLowerCase()) || "";
      }
      pBucket.totalUnique += 1;
      pBucket.totalRaw += job.seenCount;
      if (job.status === "added") pBucket.added += 1;
      if (job.status === "skipped_location") pBucket.skippedLocation += 1;
      if (job.status === "skipped_title") pBucket.skippedTitle += 1;
      if (job.status === "skipped_dup") pBucket.skippedDup += 1;
      if (!job.location) pBucket.emptyLocationCount += 1;
      portalMap.set(pKey, pBucket);

      const rKey = `${job.status}::${job.reason || "-"}`;
      const rBucket = reasonMap.get(rKey) || { status: job.status, reason: job.reason || "-", count: 0 };
      rBucket.count += 1;
      reasonMap.set(rKey, rBucket);

      if (job.status === "skipped_location") {
        const isEmpty = !job.location;
        const label = isEmpty ? "(Lokasi kosong)" : job.location;
        const lKey = label.toLowerCase();
        const lBucket = locMap.get(lKey) || { location: label, isEmpty, count: 0, rawEvents: 0, samples: [] };
        lBucket.count += 1;
        lBucket.rawEvents += job.seenCount;
        if (lBucket.samples.length < 5) lBucket.samples.push(job);
        locMap.set(lKey, lBucket);
      }

      if (job.status === "skipped_title") {
        for (const token of extractTitleTokens(job.title)) {
          const tBucket = tokenMap.get(token) || { token, count: 0, samples: [] };
          tBucket.count += 1;
          if (tBucket.samples.length < 5) tBucket.samples.push(job);
          tokenMap.set(token, tBucket);
        }
      }
    }

    const totalUniqueJobs = uniqueJobs.length;
    const addedRatePct = roundPct(added, totalUniqueJobs);

    const freshCount = Math.max(0, totalUniqueJobs - skippedDup);
    const relevantCount = Math.max(0, freshCount - skippedTitle);
    const availabilityPct = roundPct(freshCount, totalUniqueJobs);
    const performancePct = roundPct(relevantCount, freshCount);
    const qualityPct = roundPct(added, relevantCount);
    const oeePct = Math.round(((availabilityPct / 100) * (performancePct / 100) * (qualityPct / 100)) * 1000) / 10;

    const statusCatalog = [
      {
        status: "skipped_title",
        label: "Title tidak cocok Target Role / kena Exclude",
        count: skippedTitle,
        pct: roundPct(skippedTitle, totalUniqueJobs),
      },
      {
        status: "skipped_dup",
        label: "Duplikat dari scan/pipeline sebelumnya",
        count: skippedDup,
        pct: roundPct(skippedDup, totalUniqueJobs),
      },
      {
        status: "skipped_location",
        label: "Lokasi tidak masuk Allow / kena Block",
        count: skippedLocation,
        pct: roundPct(skippedLocation, totalUniqueJobs),
      },
      {
        status: "added",
        label: "Lolos filter & ditambahkan",
        count: added,
        pct: roundPct(added, totalUniqueJobs),
      },
    ];

    const filteredLocs = Array.from(locMap.values())
      .filter((l) => !locQ || l.location.toLowerCase().includes(locQ) || l.samples.some((sm) => sm.title.toLowerCase().includes(locQ) || sm.company.toLowerCase().includes(locQ)))
      .sort((a, b) => b.count - a.count);

    const filteredTokens = Array.from(tokenMap.values())
      .filter((t) => (t.count >= 2 || uniqueJobs.length <= 20 || Boolean(tokQ)) && (!tokQ || t.token.toLowerCase().includes(tokQ)))
      .sort((a, b) => b.count - a.count);

    const filteredPortals = Array.from(portalMap.values())
      .map((p) => ({
        ...p,
        passRatePct: roundPct(p.added, p.totalUnique),
      }))
      .filter((p) => !portalQ || p.portal.toLowerCase().includes(portalQ) || p.company.toLowerCase().includes(portalQ))
      .sort((a, b) => b.totalUnique - a.totalUnique);

    return NextResponse.json({
      enabled: true,
      days,
      permissions,
      summary: {
        totalUniqueJobs,
        totalRawEvents: totalRawMatching,
        added,
        addedRatePct,
        skippedLocation,
        skippedTitle,
        skippedDup,
        skippedAge,
        skippedExperience,
        skippedExpired,
        skippedOther,
      },
      oee: {
        availabilityPct,
        performancePct,
        qualityPct,
        oeePct,
        freshCount,
        relevantCount,
        qualifiedCount: added,
      },
      statusCatalog,
      sourceBreakdown: {
        scheduled: scheduledCount,
        exploreManual: exploreManualCount,
      },
      topSkippedLocations: paginate(filteredLocs, locPage, locPageSize),
      topSkippedTitleTokens: paginate(filteredTokens, tokPage, tokPageSize),
      portalStats: paginate(filteredPortals, portalPage, portalPageSize),
      dailyTrend: Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
      reasonBreakdown: Array.from(reasonMap.values())
        .sort((a, b) => b.count - a.count)
        .slice(0, 15),
      availablePortals: Array.from(availablePortalsSet).sort((a, b) => a.localeCompare(b)),
      pqInsights: (() => {
        const perfReasons = Array.from(reasonMap.values())
          .filter((r) => r.status === "skipped_title")
          .sort((a, b) => b.count - a.count)
          .slice(0, 6)
          .map((r) => ({ reason: r.reason, count: r.count, sharePct: roundPct(r.count, skippedTitle) }));

        const qualReasons = Array.from(reasonMap.values())
          .filter((r) => r.status === "skipped_location")
          .sort((a, b) => b.count - a.count)
          .slice(0, 6)
          .map((r) => ({ reason: r.reason, count: r.count, sharePct: roundPct(r.count, skippedLocation) }));

        const skippedLocEmptyCount = uniqueJobs.filter((j) => j.status === "skipped_location" && !j.location).length;
        const nonEmptySkippedLocCount = Math.max(0, skippedLocation - skippedLocEmptyCount);

        const perfTopPortals = Array.from(portalMap.values())
          .filter((pb) => pb.skippedTitle > 0)
          .map((pb) => {
            const pFresh = Math.max(0, pb.totalUnique - pb.skippedDup);
            return {
              portal: pb.portal,
              freshCount: pFresh,
              skippedTitle: pb.skippedTitle,
              lossRatePct: roundPct(pb.skippedTitle, pFresh),
            };
          })
          .sort((a, b) => b.skippedTitle - a.skippedTitle)
          .slice(0, 6);

        const qualTopPortals = Array.from(portalMap.values())
          .filter((pb) => pb.skippedLocation > 0)
          .map((pb) => {
            const pRel = Math.max(0, pb.totalUnique - pb.skippedDup - pb.skippedTitle);
            return {
              portal: pb.portal,
              relevantCount: pRel,
              skippedLocation: pb.skippedLocation,
              emptyLocationCount: pb.emptyLocationCount,
              lossRatePct: roundPct(pb.skippedLocation, pRel),
            };
          })
          .sort((a, b) => b.skippedLocation - a.skippedLocation)
          .slice(0, 6);

        const recommendations: Array<{
          severity: "high" | "medium" | "info";
          area: "performance" | "quality" | "portal";
          title: string;
          detail: string;
        }> = [];

        if (skippedLocation > 0 && roundPct(skippedLocEmptyCount, skippedLocation) >= 20) {
          recommendations.push({
            severity: "high",
            area: "quality",
            title: `${roundPct(skippedLocEmptyCount, skippedLocation)}% skip lokasi berasal dari lokasi kosong`,
            detail: `${skippedLocEmptyCount} dari ${skippedLocation} lowongan yang gugur di tahap lokasi tidak punya nilai lokasi. Periksa selector/template lokasi atau isi fallback Default di menu Portals.`,
          });
        }
        if (freshCount >= 10 && roundPct(skippedTitle, freshCount) >= 70) {
          const topTok = filteredTokens[0];
          recommendations.push({
            severity: "high",
            area: "performance",
            title: `Tingkat gugur role match tinggi (${roundPct(skippedTitle, freshCount)}%)`,
            detail: topTok
              ? `Keyword "${topTok.token}" muncul di ${topTok.count} lowongan ter-skip. Evaluasi apakah perlu dimasukkan ke Target Role atau diperjelas di Exclude.`
              : `${skippedTitle} dari ${freshCount} lowongan segar tidak lolos filter Target Role.`,
          });
        }
        const deadPortal = Array.from(portalMap.values()).find((pb) => pb.totalUnique >= 10 && pb.added === 0);
        if (deadPortal) {
          recommendations.push({
            severity: "medium",
            area: "portal",
            title: `Portal "${deadPortal.portal}" belum menghasilkan lowongan lolos`,
            detail: `${deadPortal.totalUnique} lowongan unik dipindai (skip title: ${deadPortal.skippedTitle}, skip lokasi: ${deadPortal.skippedLocation}). Pertimbangkan audit filter atau nonaktifkan sementara bila tidak relevan.`,
          });
        }
        if (recommendations.length === 0 && totalUniqueJobs > 0) {
          recommendations.push({
            severity: "info",
            area: "quality",
            title: "Performa filter lokasi & role relatif seimbang",
            detail: `OEE saat ini ${oeePct}% dengan ${added} lowongan lolos dari ${totalUniqueJobs} lowongan unik.`,
          });
        }

        return {
          performance: {
            totalFresh: freshCount,
            skippedTitle,
            lossPct: roundPct(skippedTitle, freshCount),
            reasons: perfReasons,
            topPortals: perfTopPortals,
          },
          quality: {
            totalRelevant: relevantCount,
            added,
            skippedLocation,
            emptyLocationCount: skippedLocEmptyCount,
            nonEmptySkippedLocationCount: nonEmptySkippedLocCount,
            emptyLocationSharePct: roundPct(skippedLocEmptyCount, skippedLocation),
            lossPct: roundPct(skippedLocation, relevantCount),
            reasons: qualReasons,
            topPortals: qualTopPortals,
          },
          recommendations: recommendations.slice(0, 4),
        };
      })(),
    });
  } catch (err) {
    await recordErrorLog({
      username,
      ip: resolveIp(req),
      source: "vacancies-insights-api",
      method: "GET",
      path: "/api/vacancies/insights",
      status: 500,
      error: err,
    });
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load vacancies insights" },
      { status: 500 },
    );
  }
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, (user) => {
    if (user && !hasPermission(user, "intake.vacancies_insights.read")) {
      return NextResponse.json({ error: "Forbidden: missing intake.vacancies_insights.read permission" }, { status: 403 });
    }
    return _GETImpl(req, user);
  }, "intake.vacancies_insights.read");
}
