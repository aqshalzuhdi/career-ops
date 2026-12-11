import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { careerOpsRoot, rootScript } from "@/lib/career-ops";
import { runSetStatus } from "@/lib/core-cli";
import { canonicalizeStatus } from "@/lib/core/states";
import { readTrackerFile } from "@/lib/core/tracker-files.mjs";
import { soleMarkdownLinkTarget } from "@/lib/posting-url.mjs";
import { parseCliJson, trackerRowArg, clientErrorMessage } from "@/lib/status-cli.mjs";
import { readJsonObject } from "@/lib/json-body";

export const runtime = "nodejs";

const EXIT_TO_HTTP: Record<number, number> = { 2: 404, 3: 409, 4: 503 };

const CLIENT_ERROR_CODES = new Set(["usage", "invalid-state", "undo-unknown-prior"]);

async function _POSTImpl(req: Request) {
  const body = await readJsonObject<{ n?: string; status?: string; undo?: boolean; expectStatus?: unknown; expectReport?: unknown }>(req);
  if (!body) return Response.json({ error: "bad json" }, { status: 400 });
  const { n, status } = body;

  const expectStatus = body.expectStatus;
  if (expectStatus !== undefined
      && (typeof expectStatus !== "string" || !expectStatus.trim() || expectStatus.trim().startsWith("--"))) {
    return Response.json({ error: "expectStatus must be the displayed status" }, { status: 400 });
  }
  const expect = typeof expectStatus === "string" ? expectStatus.trim() : null;
  const report = body.expectReport;
  if (report !== undefined && (typeof report !== "string" || !soleMarkdownLinkTarget(report))) {
    return Response.json({ error: "expectReport must be the displayed Report link" }, { status: 400 });
  }

  if (body.undo === true) return writeStatus(n, null, expect, report);
  if (!n || typeof status !== "string" || !status.trim()) {
    return Response.json({ error: "n and status required" }, { status: 400 });
  }

  if (/[|\r\n*]/.test(status)) {
    return Response.json({ error: "invalid status (table-breaking characters)" }, { status: 400 });
  }

  const canon = canonicalizeStatus(status);
  if (!canon) {
    return Response.json({ error: `not a canonical status: ${status}` }, { status: 400 });
  }
  return writeStatus(n, canon, expect, report);
}

async function expectedTrackerIdentity(row: string, report: string): Promise<string | null> {
  const content = readTrackerFile(careerOpsRoot());
  if (content === null) return null;

  const parserUrl = pathToFileURL(rootScript("tracker-parse")).href;
  const { resolveColumns, parseTrackerRow, trackerRowIdentity } = await import(/* webpackIgnore: true */ parserUrl);
  const lines = content.split("\n");
  const options = { allowTabs: true, allowIndentation: true };
  const columns = resolveColumns(lines, options);
  const matches = lines.map((line) => parseTrackerRow(line, columns, options)).filter((candidate) => candidate?.num === Number(row));
  return matches.length === 1 && matches[0].report === report ? trackerRowIdentity(matches[0]) : null;
}

async function writeStatus(n: unknown, canon: string | null, expect: string | null, report?: string) {

  const row = trackerRowArg(n);
  if (!row) {
    return Response.json({ error: "n must be a tracker row number" }, { status: 400 });
  }

  const script = rootScript("set-status");
  if (!fs.existsSync(script)) {
    return Response.json(
      {
        error: "status updates need the career-ops scripts; this root has data only",
        code: "core-script-missing",
      },
      { status: 503 },
    );
  }

  let identity: string | null = null;
  if (report !== undefined) {
    try {
      identity = await expectedTrackerIdentity(row, report.trim());
    } catch (error) {
      console.error("/api/status: tracker identity could not be checked", error);
      return Response.json({ error: "Could not verify the tracker row" }, { status: 500 });
    }
    if (!identity) {
      return Response.json({ error: "The tracker row changed. Reload and choose again.", code: "row-changed" }, { status: 409 });
    }
  }

  const { code, stdout, stderr, spawnFailed, timedOut } = await runSetStatus([
    "--row",
    row,
    canon ?? "--undo",
    "--source",
    "web",
    "--detach-jd-archive",
    "--json",
    ...(expect ? ["--expect-status", expect] : []),
    ...(identity ? ["--expect-row", identity] : []),
  ]);
  const parsed = parseCliJson(stdout);

  if (spawnFailed) {

    console.error(`/api/status: set-status.mjs failed to run: ${stderr.trim()}`);
    return Response.json({ error: "status update failed to run" }, { status: 500 });
  }

  if (timedOut) {
    return Response.json(
      { error: "status update timed out; the change may or may not have been applied" },
      { status: 504, headers: { "Retry-After": "5" } },
    );
  }

  if (code !== 0) {
    const cliCode = typeof parsed?.code === "string" ? parsed.code : undefined;
    const httpStatus =
      code === 1
        ? (cliCode && CLIENT_ERROR_CODES.has(cliCode) ? 400 : 500)
        : (EXIT_TO_HTTP[code] ?? 500);

    if (!parsed && stderr.trim()) {
      console.error(`/api/status: set-status.mjs exited ${code} without JSON: ${stderr.trim()}`);
    }
    const error = clientErrorMessage(parsed, stderr);
    return Response.json(
      { error, ...(cliCode ? { code: cliCode } : {}) },
      {
        status: httpStatus,
        ...(httpStatus === 503 ? { headers: { "Retry-After": "5" } } : {}),
      },
    );
  }

  if (!parsed) {
    return Response.json({ error: "status update returned no result" }, { status: 500 });
  }

  const seed = parsed.followupSeeded as { seeded?: unknown; nextDate?: unknown; reason?: unknown } | null | undefined;
  return Response.json({
    ok: true,
    status: canon ?? parsed.newStatus,
    changed: parsed.changed === true,
    statusLogged: parsed.statusLogged === true,
    ...(seed && typeof seed === "object"
      ? {
          followupSeeded: {
            seeded: seed.seeded === true,
            nextDate: typeof seed.nextDate === "string" ? seed.nextDate : null,
            ...(typeof seed.reason === "string" ? { reason: seed.reason } : {}),
          },
        }
      : {}),
  });
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, () => _POSTImpl(req as any));
}
