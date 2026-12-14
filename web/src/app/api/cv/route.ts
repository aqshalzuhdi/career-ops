import type { NextRequest } from "next/server";
import { getActiveUserContext, withApiAuth } from "@/lib/user-context";
import { pushUserFileToU3 } from "@/lib/u3-storage";
import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { careerOpsRoot } from "@/lib/career-ops";
import { atomicWrite, atomicWriteWithBackup, resolveUserFileWriteTarget } from "@/lib/core/safe-write";
import { decideCvWrite } from "@/lib/cv-write.mjs";
import { readJsonObject } from "@/lib/json-body";

function cvPath() {
  return path.join(careerOpsRoot(), "cv.md");
}

async function _GETImpl() {
  try {
    return NextResponse.json({ content: fs.readFileSync(cvPath(), "utf8"), exists: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return NextResponse.json({ content: "", exists: false });
    return NextResponse.json({ error: "Couldn't read cv.md." }, { status: 500 });
  }
}

function readCv(file: string): { exists: boolean; content: string } {
  try {
    return { exists: true, content: fs.readFileSync(file, "utf8") };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { exists: false, content: "" };
    throw err;
  }
}

const MAX_BODY_BYTES = 2 * 1024 * 1024;

async function _POSTImpl(req: Request) {
  const body = await readJsonObject<{ content?: string; backup?: boolean; expected?: { content?: string; exists?: boolean } }>(req, { maxBytes: MAX_BODY_BYTES });
  if (!body) return NextResponse.json({ error: "bad json" }, { status: 400 });
  let disk: { exists: boolean; content: string };
  let target: string;
  try {
    target = resolveUserFileWriteTarget(cvPath());
    disk = readCv(target);
  } catch {
    return NextResponse.json({ error: "write failed" }, { status: 500 });
  }
  const decision = decideCvWrite(disk, body);
  if (!decision.ok) return NextResponse.json({ error: decision.error }, { status: decision.status });
  try {
    let bak = null;
    if (decision.backup) bak = atomicWriteWithBackup(target, body.content as string);
    else atomicWrite(target, body.content as string);
    const activeUser = getActiveUserContext();
    if (activeUser) await pushUserFileToU3(activeUser.username, "cv.md");
    return NextResponse.json({ ok: true, backedUp: !!bak });
  } catch {
    return NextResponse.json({ error: "write failed" }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, () => _GETImpl());
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, () => _POSTImpl(req as any));
}
