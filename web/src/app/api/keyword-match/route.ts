import type { NextRequest } from "next/server";
import { userChildEnv } from "@/lib/career-ops";
import { withApiAuth } from "@/lib/user-context";
import { coreProfileEnv } from "@/lib/core/profile-path.mjs";
import { execFile } from "node:child_process";
import fs from "node:fs";
import { careerOpsRoot, rootScript, findReportFile, pdfPathStatusForReport } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { tailoredCvForKeywordMatch } from "@/lib/keyword-match-cv.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function _GETImpl(req: Request) {
  const id = (new URL(req.url).searchParams.get("report") ?? "").trim();
  if (!id) return Response.json({ available: false, reason: "no-report", result: null });

  const file = findReportFile(id);
  if (!file) return Response.json({ available: false, reason: "no-report", result: null });

  const script = rootScript("keyword-match");
  if (!fs.existsSync(script)) return Response.json({ available: false, reason: "no-script", result: null });

  const indexed = await pdfPathStatusForReport(id);
  const cvPath = indexed.status === "found" ? tailoredCvForKeywordMatch(indexed.path) : null;
  const args = [script, file, "--json"];
  if (cvPath) args.push("--cv", cvPath);

  const { stdout, stderr, failed } = await new Promise<{ stdout: string; stderr: string; failed: boolean }>((resolve) => {

    execFile(
      process.execPath,
      args,
      { cwd: resolveCodeRoot(process.cwd(), process.env), env: userChildEnv(coreProfileEnv(careerOpsRoot())), timeout: 20_000, maxBuffer: 4 << 20, windowsHide: true },
      (err, out, errOut) => resolve({ stdout: out || "", stderr: errOut || "", failed: Boolean(err) }),
    );
  });

  try {
    const start = stdout.indexOf("{");
    if (start < 0) throw new Error("no JSON");
    return Response.json({ available: true, reason: null, result: JSON.parse(stdout.slice(start)) });
  } catch {

    const noKeywords = /keywords extracted/i.test(stderr);
    return Response.json({
      available: false,
      reason: noKeywords ? "no-keywords" : failed ? "failed" : "unparseable",
      result: null,
    });
  }
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, () => _GETImpl(req as any));
}
