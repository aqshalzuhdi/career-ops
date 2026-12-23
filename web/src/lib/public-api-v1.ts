import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { appendTrafficLog, loadMasterConfig } from "@/lib/auth-rbac";
import { preparePromptWithPipeline } from "@/lib/ai-pipeline-runtime";
import type { PromptSlot } from "@/lib/ai-pipeline";
import { userChildEnv } from "@/lib/career-ops";
import { callDirectAiWithUsage, hasConfiguredAiKeyAsync } from "@/lib/direct-ai";
import { recordErrorLog } from "@/lib/error-logger";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import { enqueueJobToMysql } from "@/lib/mysql-queue";
import { resolveEffectivePromptAndPreset } from "@/lib/prompt-store";
import { parseReferenceCvBase64 } from "@/lib/reference-cv-base64";
import { loadUserCustomModelsAsync, loadUserCustomProvidersAsync } from "@/lib/user-ai-models";

export const V1_MAX_INPUT = 120_000;

export type V1Usage = {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
};

export type V1PipelineMeta = {
  presetId: string;
  templateId: string;
  savedTokens: number;
  savedPercent: number;
  guardrailBlocked?: boolean;
};

export type V1ReferenceCvMeta = {
  format: "pdf" | "docx" | "text";
  links: string[];
};

export type V1ParsedReferenceCv = {
  text: string;
  format: "pdf" | "docx" | "text";
  links: string[];
};

type MemoryJobRecord = {
  id: string;
  requestId: string;
  jobType: string;
  username: string;
  status: "queued" | "processing" | "completed" | "failed";
  createdAt: string;
  finishedAt: string | null;
  lastError: string | null;
  result?: Record<string, unknown>;
};

const MAX_MEMORY_JOBS = 200;
const memoryJobs = new Map<string, MemoryJobRecord>();

export function setMemoryJob(rec: MemoryJobRecord): void {
  if (memoryJobs.size >= MAX_MEMORY_JOBS && !memoryJobs.has(rec.id)) {
    const oldest = memoryJobs.keys().next().value;
    if (oldest) memoryJobs.delete(oldest);
  }
  memoryJobs.set(rec.id, rec);
}

export function getMemoryJob(id: string, username: string): MemoryJobRecord | null {
  const target = username.trim().toLowerCase();
  const direct = memoryJobs.get(id);
  if (direct && direct.username === target) return direct;
  for (const rec of memoryJobs.values()) {
    if (rec.username === target && (rec.requestId === id || rec.id === id)) {
      return rec;
    }
  }
  return null;
}

export function emptyUsage(): V1Usage {
  return { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
}

export function addUsage(acc: V1Usage, delta?: Partial<V1Usage> | null): V1Usage {
  if (!delta) return acc;
  return {
    promptTokens: acc.promptTokens + (Number(delta.promptTokens) || 0),
    completionTokens: acc.completionTokens + (Number(delta.completionTokens) || 0),
    totalTokens: acc.totalTokens + (Number(delta.totalTokens) || 0),
  };
}

export async function parseJsonBody(
  req: NextRequest,
): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; response: NextResponse }> {
  try {
    const body = (await req.json()) as unknown;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return { ok: false, response: NextResponse.json({ error: "Format JSON harus berupa objek." }, { status: 400 }) };
    }
    return { ok: true, body: body as Record<string, unknown> };
  } catch {
    return { ok: false, response: NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 }) };
  }
}

function isBlockedCallbackHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost") || host === "::1" || host === "0.0.0.0") return true;
  if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:")) return true;
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  return false;
}

export function validateCallbackUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (u.username || u.password) return null;
    if (process.env.CAREER_OPS_ALLOW_PRIVATE_CALLBACK !== "1" && isBlockedCallbackHost(u.hostname)) return null;
    return u.toString();
  } catch {
    return null;
  }
}

function buildCallbackTarget(callbackUrl: string, callbackToken?: string): string {
  if (!callbackToken) return callbackUrl;
  try {
    const u = new URL(callbackUrl);
    if (!u.searchParams.has("callbackToken")) {
      u.searchParams.set("callbackToken", callbackToken);
    }
    return u.toString();
  } catch {
    return callbackUrl;
  }
}

export async function deliverV1Callback(
  callbackUrl: string,
  payload: Record<string, unknown>,
  username: string,
  callbackToken?: string,
): Promise<{ ok: boolean; status: number; preview?: string }> {
  const target = buildCallbackTarget(callbackUrl, callbackToken);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  try {
    const res = await fetch(target, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(callbackToken ? { "X-Callback-Token": callbackToken } : {}),
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const text = await res.text().catch(() => "");
    const preview = text.slice(0, 300);
    await appendTrafficLog({
      username,
      category: "webhook",
      method: "POST",
      path: callbackUrl,
      status: res.status,
      detail: res.ok
        ? "Public API v1 callback"
        : `Public API v1 callback gagal (HTTP ${res.status})${preview ? `: ${preview.slice(0, 120)}` : ""}`,
    }).catch(() => {});
    if (!res.ok) {
      recordErrorLog({
        username,
        source: "webhook",
        method: "POST",
        path: callbackUrl,
        status: res.status,
        error: new Error(`Callback gagal (HTTP ${res.status})${preview ? `: ${preview}` : ""}`),
      }).catch(() => {});
    }
    return { ok: res.ok, status: res.status, preview };
  } catch (err) {
    recordErrorLog({
      username,
      source: "webhook",
      method: "POST",
      path: callbackUrl,
      error: err,
    }).catch(() => {});
    return { ok: false, status: 0 };
  } finally {
    clearTimeout(timer);
  }
}

export function extractJsonObject(text: string): Record<string, unknown> | null {
  const trimmed = String(text || "").trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
  }
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start !== -1 && end > start) {
    try {
      const parsed = JSON.parse(candidate.slice(start, end + 1));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
    }
  }
  return null;
}

export async function parseRequiredReferenceCv(
  body: Record<string, unknown>,
): Promise<{ ok: true; cv: V1ParsedReferenceCv } | { ok: false; response: NextResponse }> {
  const raw = body.referenceCv ?? body.reference_cv;
  const parsed = await parseReferenceCvBase64(raw);
  if (!parsed.ok) {
    return { ok: false, response: NextResponse.json({ error: parsed.error }, { status: 400 }) };
  }
  const text = parsed.text.trim();
  if (!text) {
    return { ok: false, response: NextResponse.json({ error: "Isi teks referenceCv tidak boleh kosong." }, { status: 400 }) };
  }
  return { ok: true, cv: { text, format: parsed.format, links: parsed.links } };
}

export async function parseOptionalReferenceCv(
  body: Record<string, unknown>,
): Promise<{ ok: true; cv: V1ParsedReferenceCv | null } | { ok: false; response: NextResponse }> {
  const raw = body.referenceCv ?? body.reference_cv;
  if (raw === undefined || raw === null || (typeof raw === "string" && !raw.trim())) {
    return { ok: true, cv: null };
  }
  return parseRequiredReferenceCv(body);
}

export function extractCommonV1Options(body: Record<string, unknown>): {
  ok: true;
  requestId: string;
  language?: string;
  presetId?: string;
  promptId?: string;
  callbackUrl: string | null;
  callbackToken?: string;
  runAsync: boolean;
} | { ok: false; response: NextResponse } {
  const rawCallback = body.callbackUrl ?? body.callback_url;
  const callbackUrl = validateCallbackUrl(rawCallback);
  if (rawCallback !== undefined && rawCallback !== null && String(rawCallback).trim() !== "" && !callbackUrl) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "callbackUrl harus berupa URL http:// atau https:// yang valid." },
        { status: 400 },
      ),
    };
  }
  const callbackToken =
    typeof body.callbackToken === "string" && body.callbackToken.trim()
      ? body.callbackToken.trim()
      : typeof body.callback_token === "string" && body.callback_token.trim()
        ? body.callback_token.trim()
        : undefined;
  const requestId =
    typeof body.requestId === "string" && body.requestId.trim()
      ? body.requestId.trim()
      : randomUUID();
  const language = typeof body.language === "string" && body.language.trim() ? body.language.trim() : undefined;
  const presetId = typeof body.presetId === "string" && body.presetId.trim() ? body.presetId.trim() : undefined;
  const promptId = typeof body.promptId === "string" && body.promptId.trim() ? body.promptId.trim() : undefined;
  const runAsync = body.async === true;
  return { ok: true, requestId, language, presetId, promptId, callbackUrl, callbackToken, runAsync };
}

export async function resolveV1AiEnv(
  user: { username: string },
  body: Record<string, unknown>,
): Promise<
  | {
      ok: true;
      childEnv: Record<string, string | undefined>;
      aiProvider?: string;
      aiModel?: string;
      modelScope: "default" | "public" | "personal";
      defaultMaxCvPages: number;
    }
  | { ok: false; response: NextResponse }
> {
  const masterCfg = await loadMasterConfig();
  const username = user.username;
  const requestedProvider =
    typeof body.aiProvider === "string" && body.aiProvider.trim()
      ? body.aiProvider.trim().toLowerCase()
      : typeof body.ai_provider === "string" && body.ai_provider.trim()
        ? body.ai_provider.trim().toLowerCase()
        : undefined;
  const requestedModel =
    typeof body.model === "string" && body.model.trim()
      ? body.model.trim()
      : typeof body.aiModel === "string" && body.aiModel.trim()
        ? body.aiModel.trim()
        : undefined;

  const personalProviders = await loadUserCustomProvidersAsync(username).catch(() => []);
  const personalModels = await loadUserCustomModelsAsync(username).catch(() => []);
  const publicModels = (masterCfg.aiModels || []).filter((m) => m.active);

  let aiProvider = requestedProvider;
  let aiModel = requestedModel;
  let modelScope: "default" | "public" | "personal" = "default";

  if (requestedModel) {
    const personalMatch = personalModels.find(
      (m) => m.model.toLowerCase() === requestedModel.toLowerCase() && (!requestedProvider || m.provider.toLowerCase() === requestedProvider),
    );
    const publicMatch = publicModels.find(
      (m) => m.model.toLowerCase() === requestedModel.toLowerCase() && (!requestedProvider || m.provider.toLowerCase() === requestedProvider),
    );
    const matched = personalMatch || publicMatch;
    if (!matched) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: `Model "${requestedModel}" tidak ditemukan atau tidak aktif untuk akun ini.` },
          { status: 400 },
        ),
      };
    }
    aiProvider = requestedProvider || matched.provider;
    modelScope = personalMatch ? "personal" : "public";
  } else if (requestedProvider) {
    const hasPersonal = personalProviders.some((p) => p.id.toLowerCase() === requestedProvider);
    const hasPublic = publicModels.some((m) => m.provider.toLowerCase() === requestedProvider);
    if (!hasPersonal && !hasPublic) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: `Provider "${requestedProvider}" tidak aktif atau tidak tersedia untuk akun ini.` },
          { status: 400 },
        ),
      };
    }
  }

  const childEnv = userChildEnv(process.env);
  if (!requestedModel) {
    const prefProvider = childEnv.CAREER_OPS_AI_PROVIDER?.trim().toLowerCase();
    const prefModel = childEnv.CAREER_OPS_AI_MODEL?.trim();
    if (!aiProvider && prefProvider) aiProvider = prefProvider;
    if (prefModel) {
      aiModel = prefModel;
      const isPersonal = personalModels.some(
        (m) => m.model.toLowerCase() === prefModel.toLowerCase() && (!aiProvider || m.provider.toLowerCase() === aiProvider),
      );
      const isPublic = publicModels.some(
        (m) => m.model.toLowerCase() === prefModel.toLowerCase() && (!aiProvider || m.provider.toLowerCase() === aiProvider),
      );
      modelScope = isPersonal ? "personal" : isPublic ? "public" : "default";
    }
  }

  if (!(await hasConfiguredAiKeyAsync(childEnv)) && !aiProvider) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Konfigurasi AI API key belum tersedia untuk akun ini." },
        { status: 400 },
      ),
    };
  }

  return {
    ok: true,
    childEnv,
    aiProvider,
    aiModel,
    modelScope,
    defaultMaxCvPages: Number(masterCfg.defaultMaxCvPages || 2),
  };
}

export async function runV1AiPrompt(params: {
  username: string;
  slot: PromptSlot;
  rawPrompt: string;
  untrustedText?: string;
  variables?: Record<string, string>;
  childEnv: Record<string, string | undefined>;
  aiProvider?: string;
  aiModel?: string;
  presetId?: string;
  promptId?: string;
}): Promise<{
  text: string;
  usage: V1Usage;
  pipelineMeta: V1PipelineMeta;
}> {
  const prepared = await preparePromptWithPipeline({
    username: params.username,
    slot: params.slot,
    rawPrompt: params.rawPrompt,
    untrustedText: params.untrustedText,
    variables: params.variables,
    presetIdOverride: params.presetId,
    templateIdOverride: params.promptId,
  });
  if (prepared.guardrailBlocked) {
    throw new Error(prepared.guardrailReason || "Input diblokir oleh Guardrails.");
  }
  const aiRes = await callDirectAiWithUsage(prepared.prompt, params.childEnv, {
    providerOverride: params.aiProvider,
    modelOverride: params.aiModel,
    temperature: prepared.preset.temperature,
  });
  const u = aiRes.usage || { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
  const promptTokens = Number(u.inputTokens) || 0;
  const completionTokens = Number(u.outputTokens) || 0;
  return {
    text: aiRes.text,
    usage: {
      promptTokens,
      completionTokens,
      totalTokens: Number(u.totalTokens) || promptTokens + completionTokens,
    },
    pipelineMeta: {
      presetId: prepared.preset.id,
      templateId: prepared.template.id,
      savedTokens: prepared.savedTokens,
      savedPercent: prepared.savedPercent,
    },
  };
}

export async function handleV1Execution(params: {
  username: string;
  jobType: string;
  requestId: string;
  slot: PromptSlot;
  presetId?: string;
  promptId?: string;
  runAsync: boolean;
  callbackUrl: string | null;
  callbackToken?: string;
  queuePayload: Record<string, unknown>;
  referenceFormat?: string | null;
  model?: string;
  modelScope?: string;
  executor: () => Promise<Record<string, unknown>>;
}): Promise<NextResponse> {
  const jobId = `${params.jobType}:${params.requestId}`;

  if (params.runAsync) {
    if (params.callbackUrl && isMysqlEnabled()) {
      const resolvedPipeline = await resolveEffectivePromptAndPreset(params.username, params.slot, {
        presetId: params.presetId,
        templateId: params.promptId,
      });
      const queueId = await enqueueJobToMysql(params.username, {
        id: jobId,
        jobType: params.jobType,
        requestId: params.requestId,
        username: params.username,
        callbackUrl: params.callbackUrl,
        callbackToken: params.callbackToken || null,
        ...params.queuePayload,
        pipelineConfig: {
          presetId: resolvedPipeline.preset.id,
          templateId: resolvedPipeline.template.id,
          templateName: resolvedPipeline.template.name,
          temperature: resolvedPipeline.preset.temperature,
        },
      });
      return NextResponse.json(
        {
          ok: true,
          status: "queued",
          queue: "mysql",
          queueId,
          jobId,
          requestId: params.requestId,
          ...(params.referenceFormat ? { referenceFormat: params.referenceFormat } : {}),
          ...(params.model ? { model: params.model, modelScope: params.modelScope } : {}),
          callbackUrl: params.callbackUrl,
        },
        { status: 202 },
      );
    }

    const createdAt = new Date().toISOString();
    setMemoryJob({
      id: jobId,
      requestId: params.requestId,
      jobType: params.jobType,
      username: params.username.trim().toLowerCase(),
      status: "queued",
      createdAt,
      finishedAt: null,
      lastError: null,
    });

    void (async () => {
      setMemoryJob({
        id: jobId,
        requestId: params.requestId,
        jobType: params.jobType,
        username: params.username.trim().toLowerCase(),
        status: "processing",
        createdAt,
        finishedAt: null,
        lastError: null,
      });
      try {
        const result = await params.executor();
        const completedPayload = {
          ok: true,
          status: "completed",
          event: `${params.jobType}.completed`,
          requestId: params.requestId,
          ...(params.callbackToken ? { callbackToken: params.callbackToken } : {}),
          ...result,
        };
        setMemoryJob({
          id: jobId,
          requestId: params.requestId,
          jobType: params.jobType,
          username: params.username.trim().toLowerCase(),
          status: "completed",
          createdAt,
          finishedAt: new Date().toISOString(),
          lastError: null,
          result: completedPayload,
        });
        if (params.callbackUrl) {
          await deliverV1Callback(params.callbackUrl, completedPayload, params.username, params.callbackToken);
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : "Proses Public API gagal.";
        setMemoryJob({
          id: jobId,
          requestId: params.requestId,
          jobType: params.jobType,
          username: params.username.trim().toLowerCase(),
          status: "failed",
          createdAt,
          finishedAt: new Date().toISOString(),
          lastError: errMsg,
        });
        if (params.callbackUrl) {
          await deliverV1Callback(
            params.callbackUrl,
            {
              ok: false,
              status: "failed",
              event: `${params.jobType}.failed`,
              requestId: params.requestId,
              ...(params.callbackToken ? { callbackToken: params.callbackToken } : {}),
              error: errMsg,
            },
            params.username,
            params.callbackToken,
          );
        }
      }
    })();

    return NextResponse.json(
      {
        ok: true,
        status: "queued",
        queue: "memory",
        jobId,
        requestId: params.requestId,
        ...(params.referenceFormat ? { referenceFormat: params.referenceFormat } : {}),
        ...(params.model ? { model: params.model, modelScope: params.modelScope } : {}),
        ...(params.callbackUrl ? { callbackUrl: params.callbackUrl } : {}),
        pollUrl: `/api/v1/jobs/${encodeURIComponent(params.requestId)}`,
      },
      { status: 202 },
    );
  }

  try {
    const result = await params.executor();
    const payload = {
      ok: true,
      status: "completed",
      requestId: params.requestId,
      ...(params.referenceFormat ? { referenceFormat: params.referenceFormat } : {}),
      ...(params.model ? { model: params.model, modelScope: params.modelScope } : {}),
      ...result,
    };
    if (params.callbackUrl) {
      await deliverV1Callback(
        params.callbackUrl,
        {
          event: `${params.jobType}.completed`,
          ...(params.callbackToken ? { callbackToken: params.callbackToken } : {}),
          ...payload,
        },
        params.username,
        params.callbackToken,
      );
    }
    return NextResponse.json(payload, { status: 200 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal memproses permintaan AI.";
    const status = msg.toLowerCase().includes("guardrail") ? 400 : 502;
    recordErrorLog({
      requestId: params.requestId,
      username: params.username,
      source: `api_v1_${params.jobType}`,
      method: "POST",
      path: `/api/v1/${params.jobType.replace(/_/g, "-")}`,
      status,
      error: err,
    }).catch(() => {});
    return NextResponse.json({ ok: false, status: "failed", requestId: params.requestId, error: msg }, { status });
  }
}

export async function lookupV1JobStatus(id: string, username: string): Promise<Record<string, unknown> | null> {
  const mem = getMemoryJob(id, username);
  if (mem) {
    return {
      ok: true,
      id: mem.id,
      requestId: mem.requestId,
      jobType: mem.jobType,
      status: mem.status,
      source: "memory",
      createdAt: mem.createdAt,
      finishedAt: mem.finishedAt,
      lastError: mem.lastError,
      ...(mem.result ? { result: mem.result } : {}),
    };
  }
  if (!isMysqlEnabled()) return null;
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const target = username.trim().toLowerCase();
  const [rows] = await pool.query(
    `SELECT id, job_id, status, attempts, max_attempts, last_error, payload, finished_at, created_at
     FROM co_job_queue
     WHERE username = ? AND (id = ? OR job_id = ? OR job_id LIKE ?)
     ORDER BY created_at DESC
     LIMIT 1`,
    [target, id, id, `%:${id}`],
  );
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const row = rows[0] as Record<string, unknown>;
  let jobType = "unknown";
  let requestId = String(row.job_id || id);
  try {
    const parsed = JSON.parse(String(row.payload || "{}")) as Record<string, unknown>;
    if (typeof parsed.jobType === "string") jobType = parsed.jobType;
    if (typeof parsed.requestId === "string") requestId = parsed.requestId;
  } catch {
  }
  return {
    ok: true,
    id: String(row.id),
    jobId: String(row.job_id),
    requestId,
    jobType,
    status: String(row.status),
    source: "mysql",
    attempts: Number(row.attempts || 0),
    maxAttempts: Number(row.max_attempts || 3),
    lastError: row.last_error ? String(row.last_error) : null,
    createdAt: row.created_at ? String(row.created_at) : null,
    finishedAt: row.finished_at ? new Date(Number(row.finished_at)).toISOString() : null,
  };
}
