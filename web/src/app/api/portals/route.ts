import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { appendTrafficLog } from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import fs from "node:fs";
import path from "node:path";
import * as yaml from "js-yaml";
import { careerOpsRoot, portalsConfigPath } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { mergeExtractionsFromMysqlIntoDoc, persistPortalsYaml, syncPortalsYamlOnRead } from "@/lib/portals-mysql-store";
import {
  isMapping,
  loadPortalsDocument,
  mergePortalFilters,
  patchPortalFiltersText,
  PortalsConfigError,
  readPortalsState,
} from "@/lib/portals-config.mjs";
import { readJsonObject } from "@/lib/json-body";
import { pathToFileURL } from "node:url";

async function loadExtractionModules() {
  const codeRoot = resolveCodeRoot(process.cwd(), process.env);
  const schemaMod = await import(/* webpackIgnore: true */ pathToFileURL(path.join(codeRoot, "lib", "extraction", "schema.mjs")).href);
  const validatorMod = await import(/* webpackIgnore: true */ pathToFileURL(path.join(codeRoot, "lib", "extraction", "schema-validator.mjs")).href);
  return {
    getStablePortalId: schemaMod.getStablePortalId as (entry: Record<string, unknown>) => string,
    normalizePortalExtraction: schemaMod.normalizePortalExtraction as (ext: Record<string, unknown>, fallbackUrl?: string) => Record<string, unknown>,
    getPortalExtractionStatus: schemaMod.getPortalExtractionStatus as (entry: Record<string, unknown>, isValid?: boolean) => string,
    validateExtractionSchema: validatorMod.validateExtractionSchema as (ext: unknown, opts?: { fallbackUrl?: string }) => { valid: boolean; errors: string[]; warnings: string[] },
  };
}

function enrichTrackedCompanies(
  doc: Record<string, unknown>,
  mods: {
    getStablePortalId: (entry: Record<string, unknown>) => string;
    getPortalExtractionStatus: (entry: Record<string, unknown>, isValid?: boolean) => string;
    validateExtractionSchema: (ext: unknown, opts?: { fallbackUrl?: string }) => { valid: boolean; errors: string[]; warnings: string[] };
  }
) {
  const list = Array.isArray(doc.tracked_companies) ? doc.tracked_companies : [];
  return list.map((raw, idx) => {
    if (!isMapping(raw)) return raw;
    const entry = raw as Record<string, unknown>;
    const id = mods.getStablePortalId(entry);
    const hasSchema = entry.extraction && typeof entry.extraction === "object" && (entry.extraction as Record<string, unknown>).mode === "schema";
    const validation = hasSchema
      ? mods.validateExtractionSchema(entry.extraction, { fallbackUrl: String(entry.careers_url || "") })
      : { valid: true, errors: [], warnings: [] };
    return {
      ...entry,
      index: idx,
      enabled: entry.enabled !== false,
      id,
      extraction_status: mods.getPortalExtractionStatus(entry, validation.valid),
      extraction_errors: validation.errors,
    };
  });
}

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

async function _GETImpl(username: string) {
  const root = careerOpsRoot();
  const file = portalsConfigPath(root);
  try {
    await syncPortalsYamlOnRead(username, file);
    const loaded = loadUserPortalsDoc(file);
    const merged = await mergeExtractionsFromMysqlIntoDoc(username, loaded.doc);
    const doc = merged.doc;
    const exists = loaded.exists || merged.mergedCount > 0;
    const state = readPortalsState(doc);
    const mods = await loadExtractionModules();
    const enrichedCompanies = enrichTrackedCompanies(doc, mods);
    return Response.json(
      { ...state, companies: enrichedCompanies, exists },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const invalidUserConfig = error instanceof PortalsConfigError && error.kind === "invalid-user-config";
    return Response.json(
      { error: error instanceof Error ? error.message : "could not load portals.yml" },
      { status: invalidUserConfig ? 409 : 500 },
    );
  }
}

async function _POSTImpl(req: Request, username: string) {
  const body = await readJsonObject<Record<string, unknown>>(req);
  if (!body) return Response.json({ error: "bad json" }, { status: 400 });

  const root = careerOpsRoot();
  const file = portalsConfigPath(root);

  let doc: Record<string, unknown>;
  let source: string;
  try {
    await syncPortalsYamlOnRead(username, file);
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
    const mods = await loadExtractionModules();
    const entry: Record<string, unknown> = { name, careers_url: careersUrl, enabled };
    if (provider) entry.provider = provider;
    entry.id = mods.getStablePortalId(entry);
    list.push(entry);
    doc.tracked_companies = list;

    try {
      await persistPortalsYaml(username, file, yaml.dump(doc, { lineWidth: 100, noRefs: true }));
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
      await persistPortalsYaml(username, file, yaml.dump(doc, { lineWidth: 100, noRefs: true }));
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
      await persistPortalsYaml(username, file, yaml.dump(doc, { lineWidth: 100, noRefs: true }));
      return Response.json({ ok: true, ...readPortalsState(doc) });
    } catch (e) {
      return Response.json({ error: e instanceof Error ? e.message : "write failed" }, { status: 500 });
    }
  }

  if (action === "save_extraction") {
    const portalId = typeof body.portalId === "string" ? body.portalId.trim() : "";
    const extractionInput = isMapping(body.extraction) ? (body.extraction as Record<string, unknown>) : null;
    if (!portalId) return Response.json({ error: "portalId is required" }, { status: 400 });
    if (!extractionInput) return Response.json({ error: "extraction object is required" }, { status: 400 });

    const mods = await loadExtractionModules();
    const list = Array.isArray(doc.tracked_companies) ? [...doc.tracked_companies] : [];
    const portalIdLower = portalId.toLowerCase();
    const bodyUrlRaw = String(body.careersUrl || ((isMapping(extractionInput.listing) ? (extractionInput.listing as Record<string, unknown>).url : "") || "")).trim().toLowerCase().replace(/\/+$/, "");
    let idx = list.findIndex((raw) => {
      if (!isMapping(raw)) return false;
      const entry = raw as Record<string, unknown>;
      if (mods.getStablePortalId(entry) === portalId) return true;
      if (String(entry.id || "").trim() === portalId) return true;
      if (String(entry.name || "").trim().toLowerCase() === portalIdLower) return true;
      if (bodyUrlRaw) {
        const entryUrl = String(entry.careers_url || entry.api || "").trim().toLowerCase().replace(/\/+$/, "");
        if (entryUrl && entryUrl === bodyUrlRaw) return true;
      }
      return false;
    });
    let created = false;
    let resolvedPortalId = portalId;
    let existing: Record<string, unknown>;

    if (idx === -1) {
      if (!portalId.startsWith("draft_")) {
        return Response.json({ error: "Portal not found" }, { status: 404 });
      }
      const rawListing = isMapping(extractionInput.listing) ? (extractionInput.listing as Record<string, unknown>) : null;
      const rawUrl = String(body.careersUrl || rawListing?.url || "").trim();
      let safeUrl = "";
      try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol === "http:" || parsed.protocol === "https:") {
          safeUrl = parsed.href;
        }
      } catch {
        safeUrl = "";
      }
      if (!safeUrl) {
        return Response.json({ error: "Valid HTTP(S) careersUrl is required to create portal from draft" }, { status: 400 });
      }
      const rawName = String(body.portalName || "").trim();
      let defaultName = "Custom Portal";
      try {
        defaultName = new URL(safeUrl).hostname;
      } catch {}
      const portalName = (rawName || defaultName).slice(0, 120);
      const draftEntry: Record<string, unknown> = {
        name: portalName,
        careers_url: safeUrl,
        provider: "generic-web",
        enabled: true,
      };
      resolvedPortalId = mods.getStablePortalId(draftEntry);
      const existingIdx = list.findIndex(
        (raw) => isMapping(raw) && mods.getStablePortalId(raw as Record<string, unknown>) === resolvedPortalId,
      );
      if (existingIdx !== -1) {
        idx = existingIdx;
        existing = { ...(list[existingIdx] as Record<string, unknown>) };
      } else {
        existing = { ...draftEntry, id: resolvedPortalId };
        created = true;
      }
    } else {
      existing = { ...(list[idx] as Record<string, unknown>) };
      resolvedPortalId = mods.getStablePortalId(existing);
    }

    const fallbackUrl = String(existing.careers_url || "");
    const normalized = mods.normalizePortalExtraction(extractionInput, fallbackUrl);
    const validation = mods.validateExtractionSchema(normalized, { fallbackUrl });
    if (!validation.valid) {
      return Response.json(
        { error: validation.errors.join("; "), errors: validation.errors, warnings: validation.warnings },
        { status: 400 },
      );
    }

    const prevVersion = Number((existing.extraction as Record<string, unknown> | undefined)?.version) || 0;
    normalized.version = prevVersion + 1;
    existing.id = resolvedPortalId;
    existing.extraction = normalized;
    if (!existing.provider && normalized.mode === "schema") {
      existing.provider = "generic-web";
    }
    if (created) {
      list.push(existing);
    } else {
      list[idx] = existing;
    }
    doc.tracked_companies = list;

    try {
      await persistPortalsYaml(username, file, yaml.dump(doc, { lineWidth: 100, noRefs: true }));
      await appendTrafficLog({
        category: "portals",
        method: "POST",
        path: "/api/portals",
        status: 200,
        detail: `save_extraction portalId=${resolvedPortalId} version=${normalized.version} created=${created}`,
      }).catch(() => {});
      const state = readPortalsState(doc);
      return Response.json({
        ok: true,
        portalId: resolvedPortalId,
        created,
        version: normalized.version,
        warnings: validation.warnings,
        ...state,
        companies: enrichTrackedCompanies(doc, mods),
      });
    } catch (e) {
      await recordErrorLog({
        username: "default",
        ip: "-",
        source: "portals-save-extraction",
        method: "POST",
        path: "/api/portals",
        status: 500,
        error: e,
      }).catch(() => {});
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
      await persistPortalsYaml(username, file, yaml.dump(doc, { lineWidth: 100, noRefs: true }));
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
    await persistPortalsYaml(username, file, text);
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "write failed" }, { status: 500 });
  }
  return Response.json({ ok: true, roles: roles.length });
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, (user) => _GETImpl(user?.username || "default"));
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, (user) => _POSTImpl(req as any, user?.username || "default"));
}
