import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { careerOpsRoot, readApplications, readLinkedReport, readScanHistoryLines } from "@/lib/career-ops";
import { getNormalizeTextKey } from "@/lib/core/text-key";
import { getAggregatorRule } from "@/lib/core/aggregator-id";
import { evaluatedKeys, isEvaluated } from "@/lib/whats-new-suppression.mjs";
import type { DiscoveredOffer } from "@/lib/explore";
import { collectWhatsNew, resolveOfferLimit } from "@/lib/whats-new.mjs";
import { rankOffers } from "@/lib/core/inbox-rank.mjs";
import { loadFitTargets } from "@/lib/inbox-fit-profile.mjs";
import { loadWorkplacePolicy } from "@/lib/core/workplace-policy.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function _GETImpl(req: Request) {
  const searchParams = new URL(req.url).searchParams;
  const days = Math.min(30, Math.max(1, Number(searchParams.get("days")) || 7));

  const offerLimit = resolveOfferLimit(searchParams.get("limit"));
  const cutoff = Date.now() - days * 86_400_000;
  let rows: string[] | null;
  try {
    rows = readScanHistoryLines();
  } catch (err) {
    return Response.json(
      { error: `scan history could not be read: ${(err as Error)?.message ?? "unknown error"}`, offers: [], count: 0 },
      { status: 500 },
    );
  }
  if (rows === null) return Response.json({ offers: [], count: 0 });

  const normalizeTextKey = await getNormalizeTextKey();
  const aggregator = await getAggregatorRule();
  const evaluated = evaluatedKeys(readApplications(), normalizeTextKey, readLinkedReport);

  let workplacePolicy: (location: string, title: string) => { eligible: boolean };
  try { workplacePolicy = await loadWorkplacePolicy(careerOpsRoot()); }
  catch (error) {
    return Response.json({ error: `workplace geography policy could not be read: ${(error as Error).message}`, offers: [], count: 0 }, { status: 500 });
  }
  const toOffer = (c: string[]): DiscoveredOffer | null => {
    const [url, firstSeen, portal, title, company, status, location] = c;
    if (!url || !/^https?:\/\//i.test(url)) return null;
    if (status && /skipped|expired/i.test(status)) return null;
    if (isEvaluated(evaluated, normalizeTextKey, company, title, url, aggregator)) return null;
    if (!workplacePolicy(location || "", title || "").eligible) return null;
    return {
      url,
      company: (company || "").trim(),
      title: (title || "").trim(),
      location: (location || "").trim(),
      postedAt: /^\d{4}-\d{2}-\d{2}$/.test(firstSeen || "") ? firstSeen : "",
      ats: (portal || "").replace(/-full$/, "").trim() || "other",
      source: "whats-new",
    };
  };

  try {
    const { offers: pool, count } = collectWhatsNew(rows, {
      cutoff,
      toOffer,
      offerLimit: Number.POSITIVE_INFINITY,
    });
    const offers = rankOffers(pool, loadFitTargets(), offerLimit);
    return Response.json({ offers, count });
  } catch (err) {
    return Response.json(
      { error: (err as Error)?.message ?? "unknown error", offers: [], count: 0 },
      { status: 500 },
    );
  }
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, () => _GETImpl(req as any));
}
