import type { NextRequest } from "next/server";
import { userChildEnv } from "@/lib/career-ops";
import { withApiAuth } from "@/lib/user-context";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import * as yaml from "js-yaml";
import { careerOpsRoot, rootScript } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { atomicWriteWithBackup, resolveUserFileWriteTarget } from "@/lib/core/safe-write";
import { getProfilePath, coreProfileEnv } from "@/lib/core/profile-path.mjs";
import { isMapping } from "@/lib/portals-config.mjs";
import { firstProfileText, patchProfileText } from "@/lib/profile-yaml-edit.mjs";
import { PROFILE_CADENCE_KEYS, type ProfileCadenceKey } from "@/lib/followups";
import { readJsonObject } from "@/lib/json-body";
import { followupsEnabledFromProfile } from "@/lib/followups-setting.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function textRevision(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

const ABSENT_REVISION = "absent";

async function readCoreDefaults(): Promise<Partial<Record<ProfileCadenceKey, number>> | null> {
  const script = rootScript("followup-cadence");
  if (!fs.existsSync(script)) return null;
  const stdout = await new Promise<string>((resolve) => {

    execFile(process.execPath, [script, "--json"], { cwd: resolveCodeRoot(process.cwd(), process.env), env: userChildEnv(coreProfileEnv(careerOpsRoot())), timeout: 12_000, windowsHide: true }, (_e, out) =>
      resolve(out || ""),
    );
  });
  try {
    const start = stdout.indexOf("{");
    if (start === -1) return null;
    const parsed = JSON.parse(stdout.slice(start)) as { cadenceDefaults?: unknown };
    if (!isObj(parsed.cadenceDefaults)) return null;
    const core = parsed.cadenceDefaults;

    const out: Partial<Record<ProfileCadenceKey, number>> = {};
    for (const key of PROFILE_CADENCE_KEYS) {
      const coreKey = key === "applied_max_followups" ? key : key.replace(/_days$/, "");
      const raw = core[coreKey];
      if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 0) return null;
      out[key] = raw;
    }
    return out;
  } catch {
    return null;
  }
}

function wholeCadenceNumber(value: unknown): number | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^\+?\d+$/.test(trimmed)) return null;
    value = Number(trimmed);
  }
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

async function _GETImpl() {
  const file = getProfilePath(careerOpsRoot());
  const overrides: Partial<Record<ProfileCadenceKey, number>> = {};
  let enabled = true;
  let revision: string | null = ABSENT_REVISION;
  let raw: string | undefined;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (err) {
    const code = err && typeof err === "object" && "code" in err ? String((err as { code?: unknown }).code) : "";

    if (code !== "ENOENT") {
      return Response.json({ error: "config/profile.yml could not be read." }, { status: 500 });
    }
  }
  if (raw !== undefined) {
    revision = textRevision(raw);
    let profile: Record<string, unknown> = {};
    try {
      const parsed = yaml.load(raw);

      if (!isMapping(parsed)) {
        return Response.json({ error: "config/profile.yml must contain named settings, not a list or single value." }, { status: 409 });
      }
      profile = parsed as Record<string, unknown>;
    } catch {

      return Response.json({ error: "config/profile.yml could not be read as YAML." }, { status: 500 });
    }
    enabled = followupsEnabledFromProfile(profile);
    const source = isObj(profile.followup_cadence) ? profile.followup_cadence : {};
    for (const key of PROFILE_CADENCE_KEYS) {
      const n = wholeCadenceNumber(source[key]);
      if (n !== null) overrides[key] = n;
    }
  }
  const defaults = await readCoreDefaults();

  const effective = { ...(defaults ?? {}), ...overrides };
  return Response.json({ defaults: defaults ?? {}, defaultsAvailable: defaults !== null, overrides, effective, enabled, revision });
}

async function _POSTImpl(req: Request) {
  const body = await readJsonObject<Record<string, unknown>>(req);
  if (!body) return Response.json({ error: "bad json" }, { status: 400 });

  const cadence: Record<string, number> = {};
  for (const key of PROFILE_CADENCE_KEYS) {
    if (body[key] == null) continue;

    const n = wholeCadenceNumber(body[key]);
    if (n === null) {
      return Response.json({ error: `${key} must be a non-negative integer` }, { status: 400 });
    }
    cadence[key] = n;
  }
  if (body.enabled !== undefined && typeof body.enabled !== "boolean") {
    return Response.json({ error: "enabled must be true or false" }, { status: 400 });
  }
  const enabled = body.enabled as boolean | undefined;
  if (Object.keys(cadence).length === 0 && enabled === undefined) {
    return Response.json({ error: "nothing to write" }, { status: 400 });
  }

  const root = careerOpsRoot();
  const file = getProfilePath(root);
  let base: Record<string, unknown> = {};
  let source = "";
  let currentRevision: string | null = null;
  if (!fs.existsSync(file)) {
    currentRevision = ABSENT_REVISION;

    try {
      source = firstProfileText(fs.readFileSync(path.join(resolveCodeRoot(process.cwd(), process.env), "config", "profile.example.yml"), "utf8"));
      const seeded = yaml.load(source);
      base = isObj(seeded) ? seeded : {};
    } catch {
      source = "";
      base = {};
    }
  } else {

    let parsed: unknown;
    try {
      source = fs.readFileSync(file, "utf8");
      currentRevision = textRevision(source);
      parsed = yaml.load(source);
    } catch {
      return Response.json({ error: "config/profile.yml exists but could not be read as YAML - refusing to overwrite it." }, { status: 409 });
    }

    if (!isMapping(parsed)) {
      return Response.json({ error: "config/profile.yml must contain named settings, not a list or single value. Refusing to overwrite it." }, { status: 409 });
    }
    base = parsed as Record<string, unknown>;
  }

  if (typeof body.revision === "string" && body.revision !== currentRevision) {
    return Response.json({
      error: "These cadence settings changed in another tab. The saved values were kept.",
      revision: currentRevision,
    }, { status: 409 });
  }

  const merged: Record<string, unknown> = { ...base };
  const patch: Parameters<typeof patchProfileText>[1] = {};
  if (Object.keys(cadence).length > 0) {
    merged.followup_cadence = { ...(isObj(base.followup_cadence) ? base.followup_cadence : {}), ...cadence };
    patch.followup_cadence = cadence;
  }
  if (enabled !== undefined) {
    merged.follow_ups = { ...(isObj(base.follow_ups) ? base.follow_ups : {}), enabled };
    patch.follow_ups = { enabled };
  }
  let text: string;
  try {

    text = patchProfileText(source, patch, merged) ?? yaml.dump(merged, { lineWidth: 100, noRefs: true });
    atomicWriteWithBackup(resolveUserFileWriteTarget(file), text);
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "write failed" }, { status: 500 });
  }
  return Response.json({
    ok: true,
    revision: textRevision(text),
    followup_cadence: merged.followup_cadence,
    follow_ups: merged.follow_ups,
  });
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, () => _GETImpl());
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, () => _POSTImpl(req as any));
}
