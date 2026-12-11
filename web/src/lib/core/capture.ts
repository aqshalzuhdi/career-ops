import { coreProfileEnv } from "@/lib/core/profile-path.mjs";
import { spawn } from "node:child_process";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { careerOpsRoot, rootScript } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { captureWriterResult } from "./capture-request.mjs";

export type CaptureInput =
  | { url: string; text?: string; company?: string; role?: string }
  | { source: "pasted"; text: string; pipeline: boolean; company?: string; role?: string };
export type CaptureResult =
  | { ok: true; appended: boolean; duplicate: boolean; hasText: boolean; company?: string; role?: string; reference?: string; archived?: boolean }
  | { ok: false; error: string; invalid?: boolean };

export function capturePosting(input: CaptureInput): Promise<CaptureResult> {

  if (!fs.existsSync(rootScript("capture-jd"))) {
    return Promise.resolve({ ok: false, error: "This checkout has no capture writer (capture-jd.mjs). Update career-ops to add postings without evaluating them." });
  }

  const captureUrl = pathToFileURL(rootScript("capture-jd")).href;
  const code = `
import { captureJd } from ${JSON.stringify(captureUrl)};
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => { input += d; });
process.stdin.on("end", async () => {
  try {
    const { url, text, company, role, source, pipeline } = JSON.parse(input);
    const result = source === "pasted"
      ? await captureJd({ source, text, company, role, pipeline: pipeline !== false })
      : await captureJd({ url, text, company, role });
    // captureJd() answers ok:false only for input it refused (bad URL, unsafe name).
    process.stdout.write(JSON.stringify(result.ok ? result : { ...result, invalid: true }));
  } catch (e) {
    process.stdout.write(JSON.stringify({ ok: false, error: String((e && e.message) || e) }));
  }
});
`;

  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["--input-type=module", "-e", code], {
      cwd: resolveCodeRoot(process.cwd(), process.env),
      env: coreProfileEnv(careerOpsRoot()),

      windowsHide: true,
    });
    let out = "";
    let err = "";

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d: string) => (out += d));
    child.stderr.on("data", (d: string) => (err += d));
    child.on("error", (e) => resolve({ ok: false, error: e instanceof Error ? e.message : "spawn failed" }));
    child.on("close", (code, signal) => resolve(captureWriterResult(out, err, { code, signal }) as CaptureResult));

    child.stdin.on("error", () => {});
    const payload = "source" in input
      ? { source: input.source, text: input.text, pipeline: input.pipeline, company: input.company, role: input.role }
      : { url: input.url, text: input.text, company: input.company, role: input.role };
    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}
