import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import fs from "node:fs";
import path from "node:path";
import * as yaml from "js-yaml";
import { careerOpsRoot } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { normalizeChosenPageFormat, readPageFormatSetting } from "@/lib/core/page-format.mjs";
import { getProfilePath } from "@/lib/core/profile-path.mjs";
import { atomicWriteWithBackup } from "@/lib/core/safe-write";
import { readJsonObject } from "@/lib/json-body";
import { DEFAULT_PAGE_FORMAT, PAGE_FORMATS } from "@/lib/page-formats.mjs";
import { isMapping } from "@/lib/portals-config.mjs";
import { firstProfileText, patchTopLevelKey } from "@/lib/profile-yaml-edit.mjs";
import { templateRelPath } from "@/lib/template-mysql-sync";
import { pushUserTextFileToMysql } from "@/lib/user-text-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const KEY = "page_format";

async function _GETImpl() {
  const codeRoot = resolveCodeRoot(process.cwd(), process.env);

  const { setting } = await readPageFormatSetting(codeRoot, getProfilePath(careerOpsRoot()));
  return Response.json({
    formats: [...PAGE_FORMATS],
    default: DEFAULT_PAGE_FORMAT,
    override: setting,
  });
}

async function _POSTImpl(req: Request, username?: string) {
  const body = await readJsonObject(req);
  if (!body) return Response.json({ error: "bad json" }, { status: 400 });
  if (!(KEY in body)) return Response.json({ error: `${KEY} is required` }, { status: 400 });

  const codeRoot = resolveCodeRoot(process.cwd(), process.env);
  const raw = body[KEY];
  let chosen: "a4" | "letter" | null = null;
  if (raw !== null) {
    try {
      chosen = await normalizeChosenPageFormat(codeRoot, raw);
    } catch (e) {
      return Response.json({ error: e instanceof Error ? e.message : "page format rules unavailable" }, { status: 500 });
    }
    if (!chosen) {
      return Response.json({ error: `${KEY} must be one of: ${[...PAGE_FORMATS].join(", ")}` }, { status: 400 });
    }
  }

  const root = careerOpsRoot();
  const file = getProfilePath(root);
  let base: Record<string, unknown> = {};
  let source = "";

  if (!chosen && !fs.existsSync(file)) return Response.json({ ok: true, override: null });
  if (!fs.existsSync(file)) {

    let seeded: unknown;
    try {
      source = firstProfileText(fs.readFileSync(path.join(codeRoot, "config", "profile.example.yml"), "utf8"));
      seeded = yaml.load(source);
    } catch {
      seeded = undefined;
    }
    if (!isMapping(seeded)) {
      return Response.json({ error: "config/profile.example.yml could not be read as a profile, so no profile was created." }, { status: 500 });
    }
    base = seeded as Record<string, unknown>;
  } else {

    let parsed: unknown;
    try {
      source = fs.readFileSync(file, "utf8");
      parsed = yaml.load(source);
    } catch {
      return Response.json({ error: "config/profile.yml exists but is not valid YAML. Refusing to overwrite it." }, { status: 409 });
    }
    if (!isMapping(parsed)) {
      return Response.json({ error: "config/profile.yml must contain named settings, not a list or single value. Refusing to overwrite it." }, { status: 409 });
    }
    base = parsed as Record<string, unknown>;
  }

  if (!chosen && !(KEY in base)) return Response.json({ ok: true, override: null });

  const merged: Record<string, unknown> = { ...base };
  if (chosen) merged[KEY] = chosen;
  else delete merged[KEY];

  try {

    const text = patchTopLevelKey(source, KEY, chosen ?? undefined, merged) ?? yaml.dump(merged, { lineWidth: 100, noRefs: true });
    atomicWriteWithBackup(file, text);
    if (username) await pushUserTextFileToMysql(username, templateRelPath(root, file));
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "write failed" }, { status: 500 });
  }
  return Response.json({ ok: true, override: chosen });
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, () => _GETImpl());
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, (user) => _POSTImpl(req as any, user?.username));
}
