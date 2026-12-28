import fs from "node:fs";
import path from "node:path";
import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import type { AuthenticatedUser } from "@/lib/auth-rbac";
import { careerOpsRoot, pipelineSummary, withCloseDates } from "@/lib/career-ops";
import { recordErrorLog } from "@/lib/error-logger";
import {
  backupScanHistoryAndPipelineToU3,
  readPipelineWithFallback,
  readScanHistoryWithFallback,
  syncPipelineFileToMysql,
  syncScanHistoryFileToMysql,
} from "@/lib/scan-history-pipeline-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function syncLocalIfChanged(filePath: string, nextContent: string): boolean {
  try {
    const existing = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : null;
    if (existing === nextContent) return false;
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, nextContent, "utf8");
    fs.renameSync(tmp, filePath);
    return true;
  } catch {
    return false;
  }
}

async function hydratePipelineAndHistoryForUser(
  user: AuthenticatedUser | null,
  root: string,
): Promise<{ pipelineSource: string; historySource: string }> {
  const username = user?.username || process.env.CAREER_OPS_USER || "default";
  const localPipelinePath = path.join(root, "data", "pipeline.md");
  const localHistoryPath = path.join(root, "data", "scan-history.tsv");

  let pipelineSource = "local";
  let historySource = "local";

  try {
    const [pipelineRes, historyRes] = await Promise.all([
      readPipelineWithFallback(username, localPipelinePath),
      readScanHistoryWithFallback(username, localHistoryPath),
    ]);
    pipelineSource = pipelineRes.source;
    historySource = historyRes.source;

    if ((pipelineRes.source === "mysql" || pipelineRes.source === "u3") && pipelineRes.content.trim()) {
      syncLocalIfChanged(localPipelinePath, pipelineRes.content);
    }
    if ((historyRes.source === "mysql" || historyRes.source === "u3") && historyRes.content.trim()) {
      syncLocalIfChanged(localHistoryPath, historyRes.content);
    }

    const needPipelineUpload = pipelineRes.source === "local" && pipelineRes.content.trim().length > 0;
    const needHistoryUpload = historyRes.source === "local" && historyRes.content.trim().length > 0;

    if (needPipelineUpload || needHistoryUpload) {
      if (needPipelineUpload) {
        await syncPipelineFileToMysql(username, localPipelinePath);
      }
      if (needHistoryUpload) {
        await syncScanHistoryFileToMysql(username, localHistoryPath);
      }
      await backupScanHistoryAndPipelineToU3(username, localHistoryPath, localPipelinePath);
    }
  } catch (err) {
    await recordErrorLog({
      username,
      source: "api-pipeline-sot",
      method: "GET",
      path: "/api/pipeline",
      status: 500,
      error: err,
    }).catch(() => {});
  }

  return { pipelineSource, historySource };
}

async function _GETImpl(user: AuthenticatedUser | null) {
  const root = careerOpsRoot();
  const sources = await hydratePipelineAndHistoryForUser(user, root);
  const s = pipelineSummary();
  const applications = await withCloseDates(s.applications);
  return Response.json({
    inbox: s.inbox,
    applications,
    root: s.root,
    rootExists: s.rootExists,
    sources,
  });
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, (user) => _GETImpl(user));
}
