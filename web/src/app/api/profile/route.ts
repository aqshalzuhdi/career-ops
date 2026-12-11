import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import fs from "node:fs";
import { profilePatchError } from "@/lib/profile-patch.mjs";
import path from "node:path";
import * as yaml from "js-yaml";
import { careerOpsRoot } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { atomicWriteWithBackup, resolveUserFileWriteTarget } from "@/lib/core/safe-write";
import { getProfilePath } from "@/lib/core/profile-path.mjs";
import { isMapping } from "@/lib/portals-config.mjs";
import { firstProfileText, patchProfileText } from "@/lib/profile-yaml-edit.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ProfilePatch = {
  name?: string;
  email?: string;
  location?: string;
  roles?: string[];
  compMin?: number;
  compMax?: number;
  currency?: string;
  remote?: string;
};

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function deepMerge(dst: unknown, src: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = isObj(dst) ? { ...dst } : {};
  for (const [k, v] of Object.entries(src)) {
    out[k] = isObj(v) ? deepMerge(out[k], v) : v;
  }
  return out;
}

function patchToProfile(p: ProfilePatch): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const candidate: Record<string, unknown> = {};
  if (p.name) candidate.full_name = p.name;
  if (p.email) candidate.email = p.email;
  if (p.location) candidate.location = p.location;
  if (Object.keys(candidate).length) out.candidate = candidate;
  if (p.roles?.length) out.target_roles = { primary: p.roles.slice(0, 6) };
  const comp: Record<string, unknown> = {};
  if (p.compMin && p.compMax) comp.target_range = `${p.compMin}-${p.compMax}`;
  if (p.currency) comp.currency = p.currency;
  if (p.remote) comp.location_flexibility = p.remote;
  if (Object.keys(comp).length) out.compensation = comp;

  return out;
}

async function _POSTImpl(req: Request) {
  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return Response.json({ error: "bad json" }, { status: 400 });
  }
  const error = profilePatchError(payload);
  if (error) return Response.json({ error }, { status: 400 });
  const proposed = patchToProfile(payload as ProfilePatch);
  if (Object.keys(proposed).length === 0) return Response.json({ error: "nothing to write" }, { status: 400 });

  const root = careerOpsRoot();
  const file = getProfilePath(root);
  let base: Record<string, unknown> = {};
  let source = "";
  let seeded = false;

  if (!fs.existsSync(file)) {
    try {
      source = firstProfileText(fs.readFileSync(path.join(resolveCodeRoot(process.cwd(), process.env), "config", "profile.example.yml"), "utf8"));
      base = (yaml.load(source) as Record<string, unknown>) || {};
      seeded = Object.keys(base).length > 0;
    } catch {
      source = "";
      base = {};
    }
  } else {
    let parsed: unknown;
    try {
      source = fs.readFileSync(file, "utf8");
      parsed = yaml.load(source);
    } catch {
      return Response.json({ error: "config/profile.yml exists but is not valid YAML - refusing to overwrite it." }, { status: 409 });
    }

    if (!isMapping(parsed)) {
      return Response.json({ error: "config/profile.yml must contain named settings, not a list or single value. Refusing to overwrite it." }, { status: 409 });
    }
    base = parsed as Record<string, unknown>;
  }

  const merged = deepMerge(base, proposed);
  try {

    const text =
      patchProfileText(source, proposed as Parameters<typeof patchProfileText>[1], merged) ??
      yaml.dump(merged, { lineWidth: 100, noRefs: true });
    atomicWriteWithBackup(resolveUserFileWriteTarget(file), text);
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "write failed" }, { status: 500 });
  }
  return Response.json({ ok: true, seeded });
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, () => _POSTImpl(req as any));
}
