import type { NextRequest } from "next/server";
import { loadMasterConfig } from "@/lib/auth-rbac";
import { withApiAuth } from "@/lib/user-context";
import fs from "node:fs";
import path from "node:path";
import * as yaml from "js-yaml";
import { careerOpsRoot } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { getProfilePath } from "@/lib/core/profile-path.mjs";
import { atomicWriteWithBackup } from "@/lib/core/safe-write";
import { readJsonObject } from "@/lib/json-body";
import { isMapping } from "@/lib/portals-config.mjs";
import { firstProfileText, patchProfileText } from "@/lib/profile-yaml-edit.mjs";
import { templateRelPath } from "@/lib/template-mysql-sync";
import { pushUserTextFileToMysql } from "@/lib/user-text-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEFAULT_MAX_PAGES = 2;
const MIN_PAGES = 1;
const MAX_PAGES = 20;

function readCurrentMaxPages(file: string): number | null {
  if (!fs.existsSync(file)) return null;
  try {
    const parsed = yaml.load(fs.readFileSync(file, "utf8"));
    if (!isMapping(parsed)) return null;
    const cv = (parsed as Record<string, unknown>).cv;
    if (!isMapping(cv)) return null;
    const val = (cv as Record<string, unknown>).max_pages;
    if (typeof val === "number" && Number.isInteger(val) && val >= MIN_PAGES && val <= MAX_PAGES) {
      return val;
    }
    return null;
  } catch {
    return null;
  }
}

async function _GETImpl() {
  const [file, masterCfg] = [getProfilePath(careerOpsRoot()), await loadMasterConfig()];
  return Response.json({
    default: masterCfg.defaultMaxCvPages ?? DEFAULT_MAX_PAGES,
    min: MIN_PAGES,
    max: MAX_PAGES,
    override: readCurrentMaxPages(file),
  });
}

async function _POSTImpl(req: Request, username?: string) {
  const body = await readJsonObject(req);
  if (!body) return Response.json({ error: "bad json" }, { status: 400 });
  if (!("max_pages" in body)) return Response.json({ error: "max_pages is required" }, { status: 400 });

  const raw = body.max_pages;
  let chosen: number | null = null;
  if (raw !== null) {
    const num = typeof raw === "number" ? raw : Number(raw);
    if (!Number.isInteger(num) || num < MIN_PAGES || num > MAX_PAGES) {
      return Response.json(
        { error: `max_pages must be an integer between ${MIN_PAGES} and ${MAX_PAGES}` },
        { status: 400 },
      );
    }
    chosen = num;
  }

  const codeRoot = resolveCodeRoot(process.cwd(), process.env);
  const root = careerOpsRoot();
  const file = getProfilePath(root);
  let base: Record<string, unknown> = {};
  let source = "";

  if (chosen === null && !fs.existsSync(file)) {
    return Response.json({ ok: true, override: null });
  }

  if (!fs.existsSync(file)) {
    let seeded: unknown;
    try {
      source = firstProfileText(fs.readFileSync(path.join(codeRoot, "config", "profile.example.yml"), "utf8"));
      seeded = yaml.load(source);
    } catch {
      seeded = undefined;
    }
    if (!isMapping(seeded)) {
      return Response.json(
        { error: "config/profile.example.yml could not be read as a profile, so no profile was created." },
        { status: 500 },
      );
    }
    base = seeded as Record<string, unknown>;
  } else {
    let parsed: unknown;
    try {
      source = fs.readFileSync(file, "utf8");
      parsed = yaml.load(source);
    } catch {
      return Response.json(
        { error: "config/profile.yml exists but is not valid YAML. Refusing to overwrite it." },
        { status: 409 },
      );
    }
    if (!isMapping(parsed)) {
      return Response.json(
        { error: "config/profile.yml must contain named settings, not a list or single value. Refusing to overwrite it." },
        { status: 409 },
      );
    }
    base = parsed as Record<string, unknown>;
  }

  const currentCv = isMapping(base.cv) ? { ...(base.cv as Record<string, unknown>) } : {};
  if (chosen === null && !("max_pages" in currentCv)) {
    return Response.json({ ok: true, override: null });
  }

  const merged: Record<string, unknown> = { ...base };
  if (chosen !== null) {
    merged.cv = { ...currentCv, max_pages: chosen };
  } else {
    delete currentCv.max_pages;
    if (Object.keys(currentCv).length > 0) {
      merged.cv = currentCv;
    } else {
      delete merged.cv;
    }
  }

  try {
    const text =
      chosen !== null
        ? (patchProfileText(source, { cv: { max_pages: chosen } }, merged) ??
          yaml.dump(merged, { lineWidth: 100, noRefs: true }))
        : yaml.dump(merged, { lineWidth: 100, noRefs: true });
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
