import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import fs from "node:fs";
import path from "node:path";
import * as yaml from "js-yaml";
import { careerOpsRoot, portalsConfigPath } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { atomicWriteWithBackup } from "@/lib/core/safe-write";
import {
  isMapping,
  loadPortalsDocument,
  mergePortalFilters,
  patchPortalFiltersText,
  PortalsConfigError,
  readPortalsState,
} from "@/lib/portals-config.mjs";
import { readJsonObject } from "@/lib/json-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function cleanList(val: unknown, limit = 48): string[] {
  if (!Array.isArray(val)) return [];
  return val.map((x) => String(x).trim()).filter(Boolean).slice(0, limit);
}

function emptyPortalsDoc(): Record<string, unknown> {
  return {
    title_filter: { positive: [], negative: [] },
    location_filter: { allow: [], block: [], always_allow: [], block_hard: [] },
    tracked_companies: [],
  };
}

function loadUserPortalsDoc(file: string): { doc: Record<string, unknown>; source: string; exists: boolean } {
  if (!fs.existsSync(file)) {
    const empty = emptyPortalsDoc();
    return { doc: empty, source: yaml.dump(empty, { lineWidth: 100, noRefs: true }), exists: false };
  }
  const template = path.join(resolveCodeRoot(process.cwd(), process.env), "templates", "portals.example.yml");
  const { doc, seeded, source } = loadPortalsDocument(file, template);
  return { doc, source, exists: !seeded };
}

function validateUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.href;
  } catch {
    return null;
  }
}

async function _GETImpl() {
  const root = careerOpsRoot();
  const file = portalsConfigPath(root);
  try {
    const { doc, exists } = loadUserPortalsDoc(file);
    const state = readPortalsState(doc);
    return Response.json({ ...state, exists });
  } catch (error) {
    const invalidUserConfig = error instanceof PortalsConfigError && error.kind === "invalid-user-config";
    return Response.json(
      { error: error instanceof Error ? error.message : "could not load portals.yml" },
      { status: invalidUserConfig ? 409 : 500 },
    );
  }
}

async function _POSTImpl(req: Request) {
  const body = await readJsonObject<Record<string, unknown>>(req);
  if (!body) return Response.json({ error: "bad json" }, { status: 400 });

  const root = careerOpsRoot();
  const file = portalsConfigPath(root);

  let doc: Record<string, unknown>;
  let source: string;
  try {
    ({ doc, source } = loadUserPortalsDoc(file));
  } catch (error) {
    const invalidUserConfig = error instanceof PortalsConfigError && error.kind === "invalid-user-config";
    return Response.json(
      { error: error instanceof Error ? error.message : "could not load portals.yml" },
      { status: invalidUserConfig ? 409 : 500 },
    );
  }

  const action = typeof body.action === "string" ? body.action : "";

  if (action === "add_company") {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const careersUrl = typeof body.careers_url === "string" ? validateUrl(body.careers_url) : null;
    const provider = typeof body.provider === "string" ? body.provider.trim() : "";
    const enabled = body.enabled !== false;
    if (!name) return Response.json({ error: "Company name is required" }, { status: 400 });
    if (!careersUrl) return Response.json({ error: "Valid http/https Careers URL is required" }, { status: 400 });

    const list = Array.isArray(doc.tracked_companies) ? [...doc.tracked_companies] : [];
    const entry: Record<string, unknown> = { name, careers_url: careersUrl, enabled };
    if (provider) entry.provider = provider;
    list.push(entry);
    doc.tracked_companies = list;

    try {
      atomicWriteWithBackup(file, yaml.dump(doc, { lineWidth: 100, noRefs: true }));
      return Response.json({ ok: true, ...readPortalsState(doc) });
    } catch (e) {
      return Response.json({ error: e instanceof Error ? e.message : "write failed" }, { status: 500 });
    }
  }

  if (action === "update_company") {
    const index = typeof body.index === "number" ? body.index : -1;
    const list = Array.isArray(doc.tracked_companies) ? [...doc.tracked_companies] : [];
    if (index < 0 || index >= list.length || !isMapping(list[index])) {
      return Response.json({ error: "Company not found" }, { status: 404 });
    }
    const current = { ...list[index] } as Record<string, unknown>;
    if (typeof body.name === "string") {
      const name = body.name.trim();
      if (!name) return Response.json({ error: "Company name cannot be empty" }, { status: 400 });
      current.name = name;
    }
    if (typeof body.careers_url === "string") {
      const careersUrl = validateUrl(body.careers_url);
      if (!careersUrl) return Response.json({ error: "Valid http/https Careers URL is required" }, { status: 400 });
      current.careers_url = careersUrl;
    }
    if (typeof body.provider === "string") {
      const provider = body.provider.trim();
      if (provider) current.provider = provider;
      else delete current.provider;
    }
    if (typeof body.enabled === "boolean") {
      current.enabled = body.enabled;
    }
    list[index] = current;
    doc.tracked_companies = list;

    try {
      atomicWriteWithBackup(file, yaml.dump(doc, { lineWidth: 100, noRefs: true }));
      return Response.json({ ok: true, ...readPortalsState(doc) });
    } catch (e) {
      return Response.json({ error: e instanceof Error ? e.message : "write failed" }, { status: 500 });
    }
  }

  if (action === "delete_company") {
    const index = typeof body.index === "number" ? body.index : -1;
    const list = Array.isArray(doc.tracked_companies) ? [...doc.tracked_companies] : [];
    if (index < 0 || index >= list.length) {
      return Response.json({ error: "Company not found" }, { status: 404 });
    }
    list.splice(index, 1);
    doc.tracked_companies = list;

    try {
      atomicWriteWithBackup(file, yaml.dump(doc, { lineWidth: 100, noRefs: true }));
      return Response.json({ ok: true, ...readPortalsState(doc) });
    } catch (e) {
      return Response.json({ error: e instanceof Error ? e.message : "write failed" }, { status: 500 });
    }
  }

  if (action === "save_filters") {
    const tf = isMapping(doc.title_filter) ? { ...(doc.title_filter as Record<string, unknown>) } : {};
    const lf = isMapping(doc.location_filter) ? { ...(doc.location_filter as Record<string, unknown>) } : {};

    if ("positive" in body) tf.positive = cleanList(body.positive);
    if ("negative" in body) tf.negative = cleanList(body.negative);
    if ("allow" in body) lf.allow = cleanList(body.allow);
    if ("always_allow" in body) lf.always_allow = cleanList(body.always_allow);
    if ("block" in body) lf.block = cleanList(body.block);
    if ("block_hard" in body) lf.block_hard = cleanList(body.block_hard);

    doc.title_filter = tf;
    doc.location_filter = lf;

    try {
      atomicWriteWithBackup(file, yaml.dump(doc, { lineWidth: 100, noRefs: true }));
      return Response.json({ ok: true, ...readPortalsState(doc) });
    } catch (e) {
      return Response.json({ error: e instanceof Error ? e.message : "write failed" }, { status: 500 });
    }
  }

  const roles = cleanList(body.roles, 24);
  if (roles.length === 0) return Response.json({ error: "no roles" }, { status: 400 });

  const locations = Array.isArray(body.location)
    ? cleanList(body.location, 24)
    : undefined;
  const text = patchPortalFiltersText(source, roles, locations)
    ?? yaml.dump(mergePortalFilters(doc, roles, locations), { lineWidth: 100, noRefs: true });

  try {
    atomicWriteWithBackup(file, text);
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "write failed" }, { status: 500 });
  }
  return Response.json({ ok: true, roles: roles.length });
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, () => _GETImpl());
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, () => _POSTImpl(req as any));
}
