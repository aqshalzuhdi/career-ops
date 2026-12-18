import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { careerOpsRoot } from "@/lib/career-ops";
import { pushUserFileToU3 } from "@/lib/u3-storage";
import { readJsonObject } from "@/lib/json-body";
import { EVALUATION_GATE_REASONS } from "@/lib/evaluation-gate.mjs";
import { boundedOutput, oneLine } from "@/lib/run-log-format.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Body = {
  id?: string;
  title?: string;
  subtitle?: string;
  page?: string;
  input?: string;
  status?: "done" | "gated";
  gate?: { reason: string; message: string; confirmationRequired: boolean };
  result?: { score: number | null; summary: string };
  steps?: { kind: string; label: string }[];
  output?: string;
};

const MAX_BODY_BYTES = 1024 * 1024;

async function _POSTImpl(req: Request, username?: string) {
  const b = await readJsonObject<Body>(req, { maxBytes: MAX_BODY_BYTES });
  if (!b) return NextResponse.json({ error: "bad json" }, { status: 400 });
  const safeId = String(b.id ?? "").replace(/[^a-z0-9_-]/gi, "");
  if (!safeId) return NextResponse.json({ error: "id required" }, { status: 400 });
  if (b.status !== undefined && b.status !== "done" && b.status !== "gated") return NextResponse.json({ error: "invalid status" }, { status: 400 });
  const gate = b.status === "gated" ? b.gate : undefined;
  if (b.status === "gated" && (!gate || !EVALUATION_GATE_REASONS.some(reason => reason === gate.reason)
    || typeof gate.message !== "string" || !gate.message.trim() || gate.message.trim().length > 1200
    || typeof gate.confirmationRequired !== "boolean" || b.result?.score != null)) {
    return NextResponse.json({ error: "invalid evaluation stop" }, { status: 400 });
  }

  const dir = path.join(careerOpsRoot(), ".career-ops-web", "runs");
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    return NextResponse.json({ error: "mkdir failed" }, { status: 500 });
  }

  const steps = (Array.isArray(b.steps) ? b.steps : [])
    .filter((s): s is { kind: string; label: string } => s !== null && typeof s === "object" && !Array.isArray(s))
    .map((s) => `- ${s.kind === "tool" ? "🔧 " : ""}${oneLine(s.label)}`)
    .join("\n");
  const verdict = b.result?.score != null ? `${oneLine(b.result.score)}/5 - ${oneLine(b.result.summary)}` : "-";
  const md = `# Web run · ${oneLine(b.title) || safeId}

- id: ${safeId}
- page: ${oneLine(b.page) || "-"}
- input: ${oneLine(b.input) || "-"}
${b.status ? `- status: ${b.status}\n` : ""}- verdict: ${verdict}
${gate ? `
## Evaluation stop
- reason: ${gate.reason}
- confirmation required: ${gate.confirmationRequired ? "yes" : "no"}

${gate.message.trim()}
` : ""}

## Steps
${steps}

## Output
${boundedOutput(b.output)}
`;
  try {
    fs.writeFileSync(path.join(dir, `${safeId}.md`), md);
    if (username?.trim()) {
      await pushUserFileToU3(username.trim(), `.career-ops-web/runs/${safeId}.md`).catch(() => undefined);
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "write failed" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, (actor) => _POSTImpl(req as any, actor?.username));
}
