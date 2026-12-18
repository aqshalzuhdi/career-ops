import { NextResponse, type NextRequest } from "next/server";
import {
  computeUnavailableTokenAcls,
  countAffectedTokensForAcls,
  enqueueApiAclCleanup,
  isEndpointSunsetPassed,
  isProtectedCoreEndpoint,
  loadAllApiEndpointSettings,
  normalizeEndpointKey,
  sanitizeParameterOverrides,
  saveApiEndpointSetting,
  type ApiEndpointSettingInput,
} from "@/lib/api-registry";
import { appendTrafficLog, hasPermission } from "@/lib/auth-rbac";
import { buildOpenApiSpec } from "@/lib/openapi-spec";
import { withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseOptionalJson(raw: unknown): { ok: true; value: Record<string, unknown> | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null || raw === "") return { ok: true, value: null };
  if (typeof raw === "object" && !Array.isArray(raw)) {
    return { ok: true, value: raw as Record<string, unknown> };
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return { ok: true, value: parsed as Record<string, unknown> };
      }
      return { ok: false, error: "JSON override harus berupa objek." };
    } catch {
      return { ok: false, error: "Format JSON tidak valid." };
    }
  }
  return { ok: false, error: "Format JSON override tidak valid." };
}

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user || (!hasPermission(user, "admin.api_docs.read") && !hasPermission(user, "admin.settings.read"))) {
        return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
      }
      const settingsMap = await loadAllApiEndpointSettings(true);
      const spec = buildOpenApiSpec("", null) as {
        paths?: Record<string, Record<string, Record<string, unknown>>>;
      };
      const items: Array<Record<string, unknown>> = [];
      for (const [routePath, methods] of Object.entries(spec.paths || {})) {
        for (const [method, rawOp] of Object.entries(methods)) {
          const upper = method.toUpperCase();
          const key = normalizeEndpointKey(upper, routePath);
          const setting = settingsMap.get(key) || null;
          const protectedCore = isProtectedCoreEndpoint(routePath);
          const sunsetPassed = setting ? isEndpointSunsetPassed(setting) : false;
          const defaultTags = Array.isArray(rawOp.tags) ? (rawOp.tags as string[]) : ["API"];
          items.push({
            endpointKey: key,
            method: upper,
            path: routePath,
            originalTag: defaultTags[0] || "API",
            permission: typeof rawOp["x-permission"] === "string" ? rawOp["x-permission"] : null,
            isProtected: protectedCore,
            isSunsetPassed: sunsetPassed,
            defaultSummary: String(rawOp.summary || ""),
            defaultDescription: String(rawOp.description || ""),
            defaultDeprecated: Boolean(rawOp.deprecated),
            defaultRequestBody:
              rawOp.requestBody && typeof rawOp.requestBody === "object"
                ? ((rawOp.requestBody as Record<string, unknown>).content as Record<string, unknown> | undefined)?.["application/json"] || null
                : null,
            defaultResponses: rawOp.responses || null,
            defaultParameters: Array.isArray(rawOp.parameters)
              ? (rawOp.parameters as Array<Record<string, unknown>>)
                  .filter((bp) => bp && (String(bp.in).toLowerCase() === "header" || String(bp.in).toLowerCase() === "query"))
                  .map((bp) => {
                    const schema = (bp.schema && typeof bp.schema === "object" ? bp.schema : {}) as Record<string, unknown>;
                    const ex = schema.example ?? schema.default ?? "";
                    return {
                      in: String(bp.in).toLowerCase() === "header" ? "header" : "query",
                      name: String(bp.name || ""),
                      required: Boolean(bp.required),
                      type: String(schema.type || "string"),
                      description: bp.description ? String(bp.description) : "",
                      example: ex !== undefined && ex !== null ? String(ex) : "",
                      hidden: false,
                      isCustom: false,
                    };
                  })
              : [],
            setting: setting || {
              endpointKey: key,
              enabled: true,
              allowTokenAccess: true,
              showInDocs: true,
              deprecated: Boolean(rawOp.deprecated),
              deprecationMessage: null,
              sunsetAt: null,
              successorPath: null,
              customSummary: null,
              customDescription: null,
              customRequestBody: null,
              customResponses: null,
              customParameters: null,
              allowSyncMode: true,
              syncDisabledMessage: null,
              updatedBy: null,
              updatedAt: 0,
            },
          });
        }
      }
      items.sort((a, b) => String(a.path).localeCompare(String(b.path)) || String(a.method).localeCompare(String(b.method)));
      const unavailableTokenAcls = Array.from(computeUnavailableTokenAcls(settingsMap)).sort();
      return NextResponse.json({
        endpoints: items,
        unavailableTokenAcls,
        canEdit: hasPermission(user, "admin.settings.update"),
      });
    },
    "admin.api_docs.read",
  );
}

async function handleSave(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user || !hasPermission(user, "admin.settings.update")) {
        return NextResponse.json({ error: "Akses ditolak (butuh izin: admin.settings.update)." }, { status: 403 });
      }
      let body: Record<string, unknown> = {};
      try {
        body = (await req.json()) as Record<string, unknown>;
      } catch {
        return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
      }
      const endpointKey = String(body.endpointKey || "").trim();
      const sp = endpointKey.indexOf(" ");
      if (sp === -1) {
        return NextResponse.json({ error: "endpointKey wajib berformat 'METHOD /api/...'." }, { status: 400 });
      }
      const method = endpointKey.slice(0, sp).toUpperCase();
      const routePath = endpointKey.slice(sp + 1).trim();
      const normalizedKey = normalizeEndpointKey(method, routePath);
      const isProtected = isProtectedCoreEndpoint(routePath);

      const reqBodyParsed = body.customRequestBody !== undefined ? parseOptionalJson(body.customRequestBody) : { ok: true as const, value: undefined };
      if (!reqBodyParsed.ok) return NextResponse.json({ error: `customRequestBody: ${reqBodyParsed.error}` }, { status: 400 });

      const respParsed = body.customResponses !== undefined ? parseOptionalJson(body.customResponses) : { ok: true as const, value: undefined };
      if (!respParsed.ok) return NextResponse.json({ error: `customResponses: ${respParsed.error}` }, { status: 400 });

      let sunsetAt: string | null | undefined = undefined;
      if (body.sunsetAt !== undefined) {
        if (body.sunsetAt === null || String(body.sunsetAt).trim() === "") {
          sunsetAt = null;
        } else {
          const ts = Date.parse(String(body.sunsetAt));
          if (!Number.isFinite(ts)) {
            return NextResponse.json({ error: "Format tanggal sunsetAt tidak valid." }, { status: 400 });
          }
          sunsetAt = new Date(ts).toISOString();
        }
      }

      const customParameters =
        body.customParameters !== undefined
          ? body.customParameters === null
            ? null
            : sanitizeParameterOverrides(body.customParameters)
          : undefined;

      const input: ApiEndpointSettingInput = {
        ...(typeof body.enabled === "boolean" ? { enabled: isProtected ? true : body.enabled } : {}),
        ...(typeof body.allowTokenAccess === "boolean" ? { allowTokenAccess: isProtected ? true : body.allowTokenAccess } : {}),
        ...(typeof body.showInDocs === "boolean" ? { showInDocs: body.showInDocs } : {}),
        ...(typeof body.deprecated === "boolean" ? { deprecated: body.deprecated } : {}),
        ...(typeof body.allowSyncMode === "boolean" ? { allowSyncMode: body.allowSyncMode } : {}),
        ...(body.syncDisabledMessage !== undefined ? { syncDisabledMessage: body.syncDisabledMessage ? String(body.syncDisabledMessage).trim() : null } : {}),
        ...(body.deprecationMessage !== undefined ? { deprecationMessage: body.deprecationMessage ? String(body.deprecationMessage).trim() : null } : {}),
        ...(sunsetAt !== undefined ? { sunsetAt } : {}),
        ...(body.successorPath !== undefined ? { successorPath: body.successorPath ? String(body.successorPath).trim() : null } : {}),
        ...(body.customSummary !== undefined ? { customSummary: body.customSummary ? String(body.customSummary).trim() : null } : {}),
        ...(body.customDescription !== undefined ? { customDescription: body.customDescription ? String(body.customDescription).trim() : null } : {}),
        ...(reqBodyParsed.value !== undefined ? { customRequestBody: reqBodyParsed.value } : {}),
        ...(respParsed.value !== undefined ? { customResponses: respParsed.value } : {}),
        ...(customParameters !== undefined ? { customParameters } : {}),
      };

      const isPreview = req.nextUrl.searchParams.get("preview") === "1";
      const beforeMap = await loadAllApiEndpointSettings(true);
      const beforeUnavailable = computeUnavailableTokenAcls(beforeMap);

      const simulatedMap = new Map(beforeMap);
      const existing = beforeMap.get(normalizedKey);
      simulatedMap.set(normalizedKey, {
        endpointKey: normalizedKey,
        enabled: input.enabled ?? existing?.enabled ?? true,
        allowTokenAccess: input.allowTokenAccess ?? existing?.allowTokenAccess ?? true,
        showInDocs: input.showInDocs ?? existing?.showInDocs ?? true,
        deprecated: input.deprecated ?? existing?.deprecated ?? false,
        deprecationMessage: input.deprecationMessage !== undefined ? input.deprecationMessage : (existing?.deprecationMessage ?? null),
        sunsetAt: input.sunsetAt !== undefined ? input.sunsetAt : (existing?.sunsetAt ?? null),
        successorPath: input.successorPath !== undefined ? input.successorPath : (existing?.successorPath ?? null),
        customSummary: input.customSummary !== undefined ? input.customSummary : (existing?.customSummary ?? null),
        customDescription: input.customDescription !== undefined ? input.customDescription : (existing?.customDescription ?? null),
        customRequestBody: input.customRequestBody !== undefined ? input.customRequestBody : (existing?.customRequestBody ?? null),
        customResponses: input.customResponses !== undefined ? input.customResponses : (existing?.customResponses ?? null),
        customParameters: input.customParameters !== undefined ? input.customParameters : (existing?.customParameters ?? null),
        allowSyncMode: input.allowSyncMode ?? existing?.allowSyncMode ?? true,
        syncDisabledMessage: input.syncDisabledMessage !== undefined ? input.syncDisabledMessage : (existing?.syncDisabledMessage ?? null),
        updatedBy: user.username,
        updatedAt: Date.now(),
      });
      const afterUnavailable = computeUnavailableTokenAcls(simulatedMap);
      const newlyUnavailable = Array.from(afterUnavailable).filter((a) => !beforeUnavailable.has(a));
      const affectedTokensCount = await countAffectedTokensForAcls(newlyUnavailable);

      if (isPreview) {
        return NextResponse.json({
          ok: true,
          preview: true,
          endpointKey: normalizedKey,
          newlyUnavailableAcls: newlyUnavailable,
          affectedTokensCount,
        });
      }

      const saved = await saveApiEndpointSetting(normalizedKey, input, user.username);
      let cleanupQueueId: string | null = null;
      if (newlyUnavailable.length > 0 && affectedTokensCount > 0) {
        cleanupQueueId = await enqueueApiAclCleanup(
          user.username,
          newlyUnavailable,
          `API Registry update on ${normalizedKey}`,
        );
      }

      await appendTrafficLog({
        username: user.username,
        category: "ADMIN",
        method: "PATCH",
        path: "/api/admin/api-registry",
        status: 200,
        detail: `Update ${normalizedKey} (enabled=${saved.enabled}, token=${saved.allowTokenAccess}, deprecated=${saved.deprecated}, cleanupAcls=${newlyUnavailable.join(",") || "-"}, affectedTokens=${affectedTokensCount})`,
      }).catch(() => {});

      return NextResponse.json({
        ok: true,
        setting: saved,
        newlyUnavailableAcls: newlyUnavailable,
        affectedTokensCount,
        cleanupQueued: Boolean(cleanupQueueId),
        cleanupQueueId,
      });
    },
    "admin.settings.update",
  );
}

export async function POST(req: NextRequest) {
  return handleSave(req);
}

export async function PATCH(req: NextRequest) {
  return handleSave(req);
}
