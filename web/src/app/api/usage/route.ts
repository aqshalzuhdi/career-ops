import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { NextResponse } from "next/server";
import os from "node:os";
import path from "node:path";
import { createUsageScanner } from "@/lib/claude-usage-scan.mjs";
import { desktopBinaries, readPlanUsage } from "@/lib/claude-plan-usage.mjs";
import { findBin } from "@/lib/clis";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Usage = { window5h: { tokens: number; messages: number }; window7d: { tokens: number; messages: number }; computedAt: number };
type Plan = { rows: { label: string; percent: number; resets: string | null }[] } | null;
let cache: { at: number; data: Usage } | null = null;

let planCache: { at: number; plan: Plan; ok: boolean } | null = null;
let planInFlight: Promise<Plan> | null = null;

const PLAN_TTL_MS = 5 * 60_000;

const PLAN_RETRY_MS = 30_000;
const scanner = createUsageScanner({ root: path.join(os.homedir(), ".claude", "projects") });

const PLAN_GRACE_MS = 1500;

async function plan(): Promise<Plan> {
  if (planCache && Date.now() - planCache.at < (planCache.ok ? PLAN_TTL_MS : PLAN_RETRY_MS)) return planCache.plan;
  if (!planInFlight) {

    planInFlight = desktopBinaries()
      .then((desktop: string[]) => readPlanUsage({ candidates: [findBin("claude"), ...desktop].filter((b): b is string => !!b) }))
      .then((p: Plan) => {

        planCache = { at: Date.now(), plan: p ?? planCache?.plan ?? null, ok: p !== null };
        return planCache.plan;
      })
      .finally(() => {
        planInFlight = null;
      });
  }

  const stale = planCache?.plan ?? null;
  let timer: ReturnType<typeof setTimeout>;
  const grace = new Promise<Plan>((resolve) => {
    timer = setTimeout(() => resolve(stale), PLAN_GRACE_MS);
  });
  return Promise.race([planInFlight, grace]).finally(() => clearTimeout(timer));
}

async function _GETImpl() {
  if (!cache || Date.now() - cache.at >= 60_000) {
    cache = { at: Date.now(), data: await scanner.compute() };
  }
  return NextResponse.json({ ...cache.data, plan: await plan() });
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, () => _GETImpl());
}
