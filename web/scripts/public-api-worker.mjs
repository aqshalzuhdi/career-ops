#!/usr/bin/env node
/**
 * Worker consumer untuk job async Public API v1 & v2 di MySQL `co_job_queue`:
 * tailored_cv_v2, application_kit, cv_ingest, cover_letter, job_evaluation,
 * form_answers, cv_studio_rewrite, apply_prefill, assistant, explore, portal_scan.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { normalizeMatchScore } from "../src/lib/application-kit-contract.mjs";
import {
  renderCoverLetterTemplateHtml,
  renderCvTemplateHtml,
  resolveTemplateByKind,
} from "../src/lib/core/template-render.mjs";

const CODE_ROOT = path.resolve(import.meta.dirname, "..", "..");

function readArg(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx === -1 || !process.argv[idx + 1]) return null;
  return process.argv[idx + 1];
}

function extractJsonObject(text) {
  const trimmed = String(text || "").trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
  } catch {}
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start !== -1 && end > start) {
    try {
      const parsed = JSON.parse(candidate.slice(start, end + 1));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    } catch {}
  }
  return null;
}

function buildCallbackTarget(callbackUrl, callbackToken) {
  if (!callbackToken) return callbackUrl;
  try {
    const u = new URL(callbackUrl);
    if (!u.searchParams.has("callbackToken")) u.searchParams.set("callbackToken", callbackToken);
    return u.toString();
  } catch {
    return callbackUrl;
  }
}

function isBlockedCallbackHost(hostname) {
  const host = String(hostname || "").trim().toLowerCase().replace(/^\[|\]$/g, "");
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

function normalizeGeminiModel(raw) {
  const cleaned = String(raw || "")
    .trim()
    .replace(/^(?:models|google|gemini)\//i, "")
    .replace(/^\/+|\/+$/g, "");
  if (!cleaned || cleaned.toLowerCase() === "default") return "gemini-2.5-flash";
  return cleaned;
}

async function deliverCallback(callbackUrl, callbackToken, payload) {
  if (!callbackUrl) return { ok: false, skipped: true, status: 0, preview: "" };
  try {
    const check = new URL(String(callbackUrl));
    if (check.protocol !== "http:" && check.protocol !== "https:") {
      return { ok: false, skipped: false, status: 0, preview: "Blocked callback protocol" };
    }
    if (check.username || check.password) {
      return { ok: false, skipped: false, status: 0, preview: "Blocked callback URL with credentials" };
    }
    if (process.env.CAREER_OPS_ALLOW_PRIVATE_CALLBACK !== "1" && isBlockedCallbackHost(check.hostname)) {
      return { ok: false, skipped: false, status: 0, preview: "Blocked private/loopback callback host" };
    }
  } catch {
    return { ok: false, skipped: false, status: 0, preview: "Invalid callback URL" };
  }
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
    return { ok: res.ok, skipped: false, status: res.status, preview: text.slice(0, 300) };
  } finally {
    clearTimeout(timer);
  }
}

function resolveProviderApiKey(p) {
  if (!p || typeof p !== "object") return "";
  if (typeof p.apiKey === "string" && p.apiKey.trim()) return p.apiKey.trim();
  if (typeof p.envKey === "string" && p.envKey.trim()) {
    const val = process.env[p.envKey.trim()];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return "";
}

function pickProvider(payload) {
  const explicitProvider = String(payload.aiProvider || "").trim().toLowerCase();
  const wantedProvider = explicitProvider || String(process.env.CAREER_OPS_AI_PROVIDER || "").trim().toLowerCase();
  const wantedModel = String(payload.aiModel || process.env.CAREER_OPS_AI_MODEL || "").trim();
  const userProviders = Array.isArray(payload.userProviders) ? payload.userProviders : [];
  const masterProviders = Array.isArray(payload.masterConfig?.aiProviders) ? payload.masterConfig.aiProviders : [];
  const allProviders = [...userProviders, ...masterProviders];

  const byWanted = wantedProvider
    ? allProviders.find((p) => p && String(p.id || "").toLowerCase() === wantedProvider)
    : null;

  if (explicitProvider) {
    if (!byWanted) {
      throw new Error(`Provider "${explicitProvider}" tidak ditemukan atau belum aktif untuk akun ini.`);
    }
    const apiKey = resolveProviderApiKey(byWanted);
    if (!apiKey) {
      const hint = byWanted.envKey ? ` (${byWanted.envKey})` : "";
      throw new Error(`API Key${hint} untuk provider "${explicitProvider}" belum terpasang.`);
    }
    const format = String(byWanted.apiFormat || byWanted.format || byWanted.id || "openai").toLowerCase();
    const defaultFallback = format.includes("gemini")
      ? "gemini-2.5-flash"
      : format.includes("anthropic")
        ? "claude-3-5-sonnet-latest"
        : "gpt-4o-mini";
    return {
      provider: String(byWanted.id || format),
      format,
      baseUrl: String(byWanted.baseUrl || "").replace(/\/+$/, ""),
      apiKey,
      model: wantedModel || String(byWanted.defaultModel || defaultFallback),
    };
  }

  let match = byWanted && resolveProviderApiKey(byWanted) ? byWanted : null;
  if (!match) {
    match = allProviders.find((p) => p && resolveProviderApiKey(p)) || null;
  }
  if (match) {
    const apiKey = resolveProviderApiKey(match);
    const format = String(match.apiFormat || match.format || match.id || "openai").toLowerCase();
    const defaultFallback = format.includes("gemini")
      ? "gemini-2.5-flash"
      : format.includes("anthropic")
        ? "claude-3-5-sonnet-latest"
        : "gpt-4o-mini";
    return {
      provider: String(match.id || format),
      format,
      baseUrl: String(match.baseUrl || "").replace(/\/+$/, ""),
      apiKey,
      model: wantedModel || String(match.defaultModel || defaultFallback),
    };
  }
  if (process.env.GEMINI_API_KEY) {
    return {
      provider: "gemini",
      format: "gemini",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta",
      apiKey: process.env.GEMINI_API_KEY,
      model: wantedModel || "gemini-2.5-flash",
    };
  }
  if (process.env.OPENAI_API_KEY) {
    return {
      provider: "openai",
      format: "openai",
      baseUrl: process.env.OPENAI_BASE_URL || "https://api.openai.com/v1",
      apiKey: process.env.OPENAI_API_KEY,
      model: wantedModel || "gpt-4o-mini",
    };
  }
  if (process.env.ANTHROPIC_API_KEY) {
    return {
      provider: "anthropic",
      format: "anthropic",
      baseUrl: "https://api.anthropic.com/v1",
      apiKey: process.env.ANTHROPIC_API_KEY,
      model: wantedModel || "claude-3-5-sonnet-latest",
    };
  }
  throw new Error("Tidak ada provider AI / API key aktif yang tersedia untuk worker.");
}

function interpolatePromptVars(tpl, vars) {
  return String(tpl || "").replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key) => {
    const v = vars && Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : "";
    return v == null ? "" : String(v);
  });
}

function resolveWorkerPromptAndPipeline(slot, rawPrompt, payload, variables = {}, overrides = {}) {
  const pp = payload?.promptPipeline && typeof payload.promptPipeline === "object" ? payload.promptPipeline : {};
  const masterTemplates = Array.isArray(pp.masterTemplates) ? pp.masterTemplates : [];
  const presets = Array.isArray(pp.presets) ? pp.presets : [];
  const userCfg = pp.userCfg && typeof pp.userCfg === "object" ? pp.userCfg : {};
  const userTemplates = Array.isArray(userCfg.templates) ? userCfg.templates : [];
  const userSelections = userCfg.selections && typeof userCfg.selections === "object" ? userCfg.selections : {};

  const slotMaster = masterTemplates.filter((t) => t && t.slot === slot);
  const slotUser = userTemplates.filter((t) => t && t.slot === slot);
  const allSlot = [...slotUser, ...slotMaster];
  const userSel = userSelections[slot] && typeof userSelections[slot] === "object" ? userSelections[slot] : {};

  const reqPromptId = typeof overrides.promptId === "string" && overrides.promptId.trim() ? overrides.promptId.trim() : "";
  const reqPresetId = typeof overrides.presetId === "string" && overrides.presetId.trim() ? overrides.presetId.trim() : "";

  const template =
    (reqPromptId ? allSlot.find((t) => t.id === reqPromptId) : undefined) ||
    (userSel.templateId ? allSlot.find((t) => t.id === userSel.templateId) : undefined) ||
    slotMaster.find((t) => t.isDefault) ||
    slotMaster[0] ||
    null;

  const preset =
    (reqPresetId ? presets.find((p) => p && p.id === reqPresetId) : undefined) ||
    (userSel.presetId ? presets.find((p) => p && p.id === userSel.presetId) : undefined) ||
    (template?.defaultPresetId ? presets.find((p) => p && p.id === template.defaultPresetId) : undefined) ||
    presets.find((p) => p && p.isDefault) ||
    presets[0] ||
    null;

  let finalPrompt = String(rawPrompt || "");
  let usedCustomTemplate = false;
  if (template && (template.systemPrompt || template.userPromptTemplate)) {
    usedCustomTemplate = true;
    const sys = typeof template.systemPrompt === "string" && template.systemPrompt.trim()
      ? `SYSTEM INSTRUCTIONS:\n${template.systemPrompt.trim()}\n\n`
      : "";
    const usrTpl = typeof template.userPromptTemplate === "string" ? template.userPromptTemplate.trim() : "";
    if (usrTpl) {
      const rendered = interpolatePromptVars(usrTpl, variables);
      const hasJsonContract = /Return ONLY valid JSON/i.test(rendered);
      finalPrompt = hasJsonContract
        ? `${sys}${rendered}`
        : `${sys}${rendered}\n\n---\nREQUIRED OUTPUT FORMAT & SOURCE DATA:\n${rawPrompt}`;
    } else {
      finalPrompt = `${sys}${rawPrompt}`;
    }
  }

  const temperature = Number.isFinite(Number(preset?.temperature)) ? Number(preset.temperature) : undefined;
  return {
    prompt: finalPrompt,
    temperature,
    pipelineMeta: {
      slot,
      presetId: preset?.id || reqPresetId || "default",
      templateId: template?.id || reqPromptId || "default",
      ...(preset?.name ? { presetName: String(preset.name) } : {}),
      ...(template?.name ? { templateName: String(template.name) } : {}),
      usedCustomTemplate,
    },
  };
}

async function runWorkerSlotPrompt(slot, rawPrompt, payload, variables = {}, overrides = {}) {
  const prepared = resolveWorkerPromptAndPipeline(slot, rawPrompt, payload, variables, {
    presetId: overrides.presetId ?? payload.presetId,
    promptId: overrides.promptId ?? payload.promptId,
  });
  const callPayload = prepared.temperature !== undefined
    ? { ...payload, pipelineConfig: { ...(payload.pipelineConfig || {}), temperature: prepared.temperature } }
    : payload;
  const r = await callAi(prepared.prompt, callPayload);
  return { ...r, pipelineMeta: prepared.pipelineMeta };
}

async function callAi(prompt, payload) {
  const cfg = pickProvider(payload);
  const temperature = Number.isFinite(Number(payload.pipelineConfig?.temperature))
    ? Number(payload.pipelineConfig.temperature)
    : 0.3;
  const controller = new AbortController();
  const aiTimer = setTimeout(() => controller.abort(), 120_000);

  try {
  if (cfg.format.includes("gemini")) {
    const base = cfg.baseUrl || "https://generativelanguage.googleapis.com/v1beta";
    const geminiModel = normalizeGeminiModel(cfg.model);
    const url = `${base}/models/${encodeURIComponent(geminiModel)}:generateContent`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": cfg.apiKey },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature },
      }),
      signal: controller.signal,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || `Gemini HTTP ${res.status}`);
    const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
    const u = data?.usageMetadata || {};
    return {
      text,
      usage: {
        promptTokens: Number(u.promptTokenCount) || 0,
        completionTokens: Number(u.candidatesTokenCount) || 0,
        totalTokens: Number(u.totalTokenCount) || 0,
      },
    };
  }

  if (cfg.format.includes("anthropic")) {
    const base = cfg.baseUrl || "https://api.anthropic.com/v1";
    const res = await fetch(`${base}/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": cfg.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: cfg.model,
        max_tokens: 4096,
        temperature,
        messages: [{ role: "user", content: prompt }],
      }),
      signal: controller.signal,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || `Anthropic HTTP ${res.status}`);
    const text = (data?.content || []).map((c) => c.text || "").join("");
    const u = data?.usage || {};
    return {
      text,
      usage: {
        promptTokens: Number(u.input_tokens) || 0,
        completionTokens: Number(u.output_tokens) || 0,
        totalTokens: (Number(u.input_tokens) || 0) + (Number(u.output_tokens) || 0),
      },
    };
  }

  const base = cfg.baseUrl || "https://api.openai.com/v1";
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify({
      model: cfg.model,
      temperature,
      messages: [{ role: "user", content: prompt }],
    }),
    signal: controller.signal,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || `OpenAI-compatible HTTP ${res.status}`);
  const text = data?.choices?.[0]?.message?.content || "";
  const u = data?.usage || {};
  return {
    text,
    usage: {
      promptTokens: Number(u.prompt_tokens) || 0,
      completionTokens: Number(u.completion_tokens) || 0,
      totalTokens: Number(u.total_tokens) || 0,
    },
  };
  } finally {
    clearTimeout(aiTimer);
  }
}

function toFlatText(val) {
  if (typeof val === "string") return val.trim();
  if (val == null || typeof val === "boolean" || typeof val === "symbol") return "";
  if (typeof val === "number") return Number.isFinite(val) ? String(val) : "";
  if (Array.isArray(val)) return val.map((item) => toFlatText(item)).filter(Boolean).join("\n");
  if (typeof val === "object") {
    const subj = typeof val.subject === "string" ? val.subject.trim() : "";
    const body = typeof val.body === "string" ? val.body.trim() : (typeof val.message === "string" ? val.message.trim() : (typeof val.text === "string" ? val.text.trim() : ""));
    if (subj && body) return `Subject: ${subj}\n\n${body}`;
    if (body) return body;
    if (subj) return subj;
    const parts = Object.entries(val)
      .filter(([k]) => k !== "__proto__" && k !== "constructor" && k !== "prototype")
      .map(([, v]) => toFlatText(v))
      .filter(Boolean);
    return parts.join("\n");
  }
  return "";
}

function normalizeOutreach(raw) {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const emailObj = src.email && typeof src.email === "object" && !Array.isArray(src.email) ? src.email : null;
  const emailSubj = emailObj ? toFlatText(emailObj.subject) : "";
  const emailBody = emailObj ? toFlatText(emailObj.body ?? emailObj.message ?? emailObj.text) : toFlatText(src.email);
  return {
    linkedinRecruiterNote: toFlatText(src.linkedinRecruiterNote) || toFlatText(src.linkedin),
    linkedinHiringManagerMessage: toFlatText(src.linkedinHiringManagerMessage),
    referralRequestMessage: toFlatText(src.referralRequestMessage),
    hiringManagerColdEmailSubject: toFlatText(src.hiringManagerColdEmailSubject) || emailSubj,
    hiringManagerColdEmail: toFlatText(src.hiringManagerColdEmail) || emailBody,
    postApplicationEmailSubject: toFlatText(src.postApplicationEmailSubject),
    postApplicationEmail: toFlatText(src.postApplicationEmail),
  };
}

function addUsage(a, b) {
  return {
    promptTokens: (a.promptTokens || 0) + (b?.promptTokens || 0),
    completionTokens: (a.completionTokens || 0) + (b?.completionTokens || 0),
    totalTokens: (a.totalTokens || 0) + (b?.totalTokens || 0),
  };
}

async function renderWorkerPdfBase64(markdown, kind, format, comp, rl, templateOverride, refMeta = {}) {
  const safeSlug = String([comp, rl].filter(Boolean).join("-") || "application")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "application";
  const filename = `${safeSlug}-${kind === "cv" ? "cv" : "cover-letter"}.pdf`;
  const dataRoot = process.env.CAREER_OPS_ROOT || process.cwd();
  const rawTpl = typeof templateOverride === "string" ? templateOverride.trim() : "";
  const effectiveOverride = !rawTpl || rawTpl.toLowerCase() === "default" ? undefined : rawTpl;

  let resolvedTemplate = "";
  let html = "";
  if (kind === "cover_letter") {
    const renderedCover = await renderCoverLetterTemplateHtml({
      codeRoot: CODE_ROOT,
      dataRoot,
      templateOverride: effectiveOverride,
      markdown,
      company: comp,
      role: rl,
      referenceCv: refMeta.referenceCv || "",
      embeddedLinks: refMeta.embeddedLinks || [],
      candidateName: refMeta.candidateName || "",
    });
    resolvedTemplate = renderedCover.templateUsed;
    html = renderedCover.html;
  } else {
    const resolvedCv = await resolveTemplateByKind(CODE_ROOT, dataRoot, "cv", effectiveOverride);
    resolvedTemplate = resolvedCv.relPath;
    let builtHtml = "";
    if (refMeta.cvPayload && typeof refMeta.cvPayload === "object" && !Array.isArray(refMeta.cvPayload)) {
      const scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), "co-cv-tpl-"));
      try {
        const { materializeTailoredCv } = await import("../src/lib/cv-from-json.mjs");
        const userTplDir = resolvedCv.relPath && resolvedCv.relPath.startsWith("data/templates/")
          ? "data/templates"
          : resolvedCv.relPath && resolvedCv.relPath.startsWith("templates/") && fs.existsSync(path.join(dataRoot, resolvedCv.relPath))
            ? "templates"
            : fs.existsSync(path.join(dataRoot, "data", "templates"))
              ? "data/templates"
              : undefined;
        const built = await materializeTailoredCv({
          envelope: { kind: "json", format, payload: refMeta.cvPayload },
          coreRoot: CODE_ROOT,
          dataRoot,
          cvTemplate: resolvedCv.relPath || undefined,
          userTemplatesDir: userTplDir,
          htmlPath: path.join(scratchDir, "cv.html"),
          finalPdf: path.join(scratchDir, "cv.pdf"),
          ats: false,
          sourceCv: refMeta.referenceCv || undefined,
          embeddedLinks: Array.isArray(refMeta.embeddedLinks) ? refMeta.embeddedLinks : undefined,
        });
        if (built?.ok && typeof built.html === "string" && built.html.trim()) {
          builtHtml = built.html;
        }
      } catch {}
      finally {
        try { fs.rmSync(scratchDir, { recursive: true, force: true }); } catch {}
      }
    }
    if (builtHtml) {
      html = builtHtml;
    } else {
      const renderedCv = await renderCvTemplateHtml({
        codeRoot: CODE_ROOT,
        dataRoot,
        templateOverride: effectiveOverride,
        markdown,
        format,
        referenceCv: refMeta.referenceCv || "",
        embeddedLinks: refMeta.embeddedLinks || [],
        candidateName: refMeta.candidateName || "",
        title: filename,
      });
      resolvedTemplate = renderedCv.templateUsed;
      html = renderedCv.html;
    }
  }

  let pwMod = null;
  for (const m of ["playwright", "playwright-core"]) {
    try { pwMod = await import(m); if (pwMod?.chromium) break; } catch {}
  }
  if (!pwMod?.chromium) throw new Error("Playwright Chromium tidak tersedia pada worker.");
  const browser = await pwMod.chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "load" });
    const pdfBytes = await page.pdf({ format: format === "letter" ? "Letter" : "A4", printBackground: true });
    const buf = Buffer.from(pdfBytes);
    const pageMatches = buf.toString("latin1").match(/\/Type\s*\/Page\b(?!s)/g);
    const pageCount = kind === "cv" ? Math.max(1, pageMatches ? pageMatches.length : 1) : undefined;
    await page.close();
    return {
      base64: buf.toString("base64"),
      filename,
      mimeType: "application/pdf",
      sizeBytes: buf.byteLength,
      ...(pageCount !== undefined ? { pageCount } : {}),
      ...(resolvedTemplate ? { templateUsed: resolvedTemplate } : {}),
    };
  } finally {
    await browser.close().catch(() => {});
  }
}

async function runJob(payload) {
  const jobType = String(payload.jobType || "");
  const cv = String(payload.referenceCv || "");
  const jd = String(payload.jobDescription || "");
  const langRule = payload.language ? `Write output prose in "${payload.language}".` : "Match the input language.";
  const embeddedLinks = Array.isArray(payload.embeddedLinks) ? payload.embeddedLinks : [];
  const linksHint = embeddedLinks.length > 0
    ? `\nEMBEDDED HYPERLINKS (preserve exact URLs verbatim as Markdown links in the header, e.g. phone https://wa.me/..., LinkedIn, GitHub, Website/Portfolio):\n${embeddedLinks.map((u) => `- ${u}`).join("\n")}`
    : "\nPreserve any phone (https://wa.me/...), email, LinkedIn, GitHub, and Website URLs verbatim as Markdown links in the header.";
  const refMeta = payload.referenceFormat
    ? { format: payload.referenceFormat, links: embeddedLinks }
    : undefined;

  if (jobType === "tailored_cv_v2") {
    const prompt = `Tailor ONLY the candidate's CV for the target job description. INVENT NOTHING. Use "--" instead of em dashes. ${langRule}${linksHint}\nReturn ONLY valid JSON: { "company": "", "role": "", "tailoredCvMarkdown": "", "highlights": [], "keywordsMatched": [], "cvPayload": { "lang": "en", "candidate": { "name": "", "title": "", "phone": "", "email": "", "location": "", "linkedin": { "url": "", "display": "" }, "github": { "url": "", "display": "" }, "portfolio": { "url": "", "display": "" } }, "summary": "", "competencies": [], "experience": [{ "company": "", "role": "", "location": "", "dates": "", "bullets": [] }], "projects": [{ "name": "", "badge": "", "description": "", "bullets": [], "tech": "", "url": "" }], "education": [{ "title": "", "org": "", "location": "", "year": "", "description": "" }], "certifications": [{ "title": "", "org": "", "year": "" }], "awards": [{ "title": "", "org": "", "year": "" }], "interests": [], "skills": [{ "category": "", "items": [] }] } }\n\nCV:\n"""\n${cv}\n"""\n\nJOB DESCRIPTION:\n"""\n${jd}\n"""`;
    const r = await runWorkerSlotPrompt("tailored_cv", prompt, payload, { cv_content: cv, job_description: jd, company: String(payload.company || ""), role: String(payload.role || ""), language: String(payload.language || ""), tone: String(payload.tone || "") });
    const obj = extractJsonObject(r.text) || {};
    const comp = String(obj.company || payload.company || "");
    const rl = String(obj.role || payload.role || "");
    const md = typeof obj.tailoredCvMarkdown === "string" ? obj.tailoredCvMarkdown : r.text.trim();
    const out = {
      apiVersion: "v2",
      pipelineMeta: r.pipelineMeta,
      ...(refMeta ? { referenceCv: refMeta } : {}),
      company: comp,
      role: rl,
      tailoredCvMarkdown: md,
      highlights: Array.isArray(obj.highlights) ? obj.highlights.map(String) : [],
      keywordsMatched: Array.isArray(obj.keywordsMatched) ? obj.keywordsMatched.map(String) : [],
      ...(obj.cvPayload && typeof obj.cvPayload === "object" ? { cvPayload: obj.cvPayload } : {}),
      usage: r.usage,
    };
    if (payload.generatePdf === true || payload.generate_pdf === true) {
      const fmt = String(payload.format || "a4").toLowerCase() === "letter" ? "letter" : "a4";
      try {
        out.pdf = await renderWorkerPdfBase64(md, "cv", fmt, comp, rl, payload.template, { referenceCv: cv, embeddedLinks, cvPayload: out.cvPayload });
      } catch (e) {
        out.pdfWarning = e instanceof Error ? e.message : "Gagal render PDF CV.";
      }
    }
    return out;
  }

  if (jobType === "cv_ingest") {
    const prompt = `Convert the supplied CV into clean structured Markdown and seed JSON. INVENT NOTHING. ${langRule}\nReturn ONLY valid JSON: { "structuredCv": "", "seed": { "title": "", "roles": [], "location": "" } }\n\nCV:\n"""\n${cv}\n"""`;
    const r = await runWorkerSlotPrompt("cv_ingest", prompt, payload, { cv_content: cv, language: String(payload.language || "") });
    const obj = extractJsonObject(r.text) || {};
    const s = obj.seed && typeof obj.seed === "object" ? obj.seed : {};
    return {
      ...(refMeta ? { referenceCv: refMeta } : {}),
      pipelineMeta: r.pipelineMeta,
      structuredCv: typeof obj.structuredCv === "string" ? obj.structuredCv : r.text.trim(),
      seed: { title: String(s.title || ""), roles: Array.isArray(s.roles) ? s.roles.map(String) : [], location: String(s.location || "") },
      usage: r.usage,
    };
  }

  if (jobType === "cover_letter") {
    const prompt = `Generate a tailored cover letter and outreach messages strictly from the CV and JD. INVENT NOTHING. All outreach values MUST be plain strings (never nested objects). ${langRule}\nReturn ONLY valid JSON: { "company": "", "role": "", "coverLetter": "", "outreach": { "linkedinRecruiterNote": "", "linkedinHiringManagerMessage": "", "referralRequestMessage": "", "hiringManagerColdEmailSubject": "", "hiringManagerColdEmail": "", "postApplicationEmailSubject": "", "postApplicationEmail": "" } }\n\nCV:\n"""\n${cv}\n"""\n\nJD:\n"""\n${jd}\n"""`;
    const r = await runWorkerSlotPrompt("cover_letter", prompt, payload, { cv_content: cv, job_description: jd, company: String(payload.company || ""), role: String(payload.role || ""), language: String(payload.language || ""), tone: String(payload.tone || "") });
    const obj = extractJsonObject(r.text) || {};
    const comp = String(obj.company || payload.company || "");
    const rl = String(obj.role || payload.role || "");
    const clText = typeof obj.coverLetter === "string" ? obj.coverLetter : r.text.trim();
    const out = {
      ...(refMeta ? { referenceCv: refMeta } : {}),
      pipelineMeta: r.pipelineMeta,
      company: comp,
      role: rl,
      coverLetter: clText,
      outreach: normalizeOutreach(obj.outreach),
      usage: r.usage,
    };
    if (payload.generatePdf === true || payload.generate_pdf === true) {
      const fmt = String(payload.format || "a4").toLowerCase() === "letter" ? "letter" : "a4";
      try {
        out.pdf = await renderWorkerPdfBase64(clText, "cover_letter", fmt, comp, rl, payload.template, { referenceCv: cv, embeddedLinks });
      } catch (e) {
        out.pdfWarning = e instanceof Error ? e.message : "Gagal render PDF Cover Letter.";
      }
    }
    return out;
  }

  if (jobType === "job_evaluation") {
    const prompt = `Evaluate CV fit against the JD. INVENT NOTHING. ${langRule} matchScore must be a number from 0 to 5 (e.g. 3.5; never 0 to 100).\nReturn ONLY valid JSON: { "company": "", "role": "", "matchScore": 0, "fitSummary": "", "strengths": [], "gaps": [], "recommendation": "" }\n\nCV:\n"""\n${cv}\n"""\n\nJD:\n"""\n${jd}\n"""`;
    const r = await runWorkerSlotPrompt("job_evaluate", prompt, payload, { cv_content: cv, job_description: jd, language: String(payload.language || "") });
    const obj = extractJsonObject(r.text) || {};
    return {
      ...(refMeta ? { referenceCv: refMeta } : {}),
      pipelineMeta: r.pipelineMeta,
      company: String(obj.company || ""),
      role: String(obj.role || ""),
      matchScore: normalizeMatchScore(obj.matchScore),
      fitSummary: String(obj.fitSummary || ""),
      strengths: Array.isArray(obj.strengths) ? obj.strengths.map(String) : [],
      gaps: Array.isArray(obj.gaps) ? obj.gaps.map(String) : [],
      recommendation: String(obj.recommendation || ""),
      usage: r.usage,
    };
  }

  if (jobType === "form_answers") {
    const prompt = `Answer each question strictly from the CV and JD. INVENT NOTHING. If unsupported by sources, write "Needs your confirmation" and set needsConfirmation=true. ${langRule}\nReturn ONLY valid JSON: { "answers": [{ "question": "", "answer": "", "needsConfirmation": false }] }\n\nQUESTIONS:\n${payload.formQuestions || ""}\n\nCV:\n"""\n${cv}\n"""\n\nJD:\n"""\n${jd}\n"""`;
    const r = await runWorkerSlotPrompt("form_answers", prompt, payload, { cv_content: cv, job_description: jd, questions: String(payload.formQuestions || ""), language: String(payload.language || "") });
    const obj = extractJsonObject(r.text) || {};
    return { ...(refMeta ? { referenceCv: refMeta } : {}), pipelineMeta: r.pipelineMeta, answers: Array.isArray(obj.answers) ? obj.answers : [], usage: r.usage };
  }

  if (jobType === "cv_studio_rewrite") {
    const prompt = `Rewrite the CV bullet per instruction without inventing facts. ${langRule}\nReturn ONLY valid JSON: { "rewrittenBullet": "", "rationale": "" }\n\nBULLET: ${payload.bullet || ""}\nINSTRUCTION: ${payload.instruction || ""}\nCV:\n"""\n${cv}\n"""`;
    const r = await callAi(prompt, payload);
    const obj = extractJsonObject(r.text) || {};
    return {
      ...(refMeta ? { referenceCv: refMeta } : {}),
      originalBullet: String(payload.bullet || ""),
      instruction: String(payload.instruction || ""),
      rewrittenBullet: typeof obj.rewrittenBullet === "string" ? obj.rewrittenBullet : r.text.trim(),
      rationale: String(obj.rationale || ""),
      usage: r.usage,
    };
  }

  if (jobType === "apply_prefill") {
    const prompt = `Map CV facts into form fields. INVENT NOTHING. ${langRule}\nReturn ONLY valid JSON: { "fieldValues": [], "unmatchedFields": [] }\n\nFIELDS:\n${JSON.stringify(payload.fields || [])}\n\nCV:\n"""\n${cv}\n"""`;
    const r = await callAi(prompt, payload);
    const obj = extractJsonObject(r.text) || {};
    return {
      ...(refMeta ? { referenceCv: refMeta } : {}),
      fieldValues: Array.isArray(obj.fieldValues) ? obj.fieldValues : [],
      unmatchedFields: Array.isArray(obj.unmatchedFields) ? obj.unmatchedFields.map(String) : [],
      usage: r.usage,
    };
  }

  if (jobType === "assistant") {
    const prompt = `You are a concise career assistant. ${langRule}\n${cv ? `CV:\n"""\n${cv}\n"""\n` : ""}USER: ${payload.message || ""}`;
    const r = await callAi(prompt, payload);
    return { ...(refMeta ? { referenceCv: refMeta } : {}), reply: r.text.trim(), usage: r.usage };
  }

  if (jobType === "explore") {
    const prompt = `Suggest target roles, keywords, and search queries without fake URLs. ${langRule}\nReturn ONLY valid JSON: { "summary": "", "recommendations": [] }\nQUERY: ${payload.query || ""}\n${cv ? `CV:\n"""\n${cv}\n"""` : ""}`;
    const r = await callAi(prompt, payload);
    const obj = extractJsonObject(r.text) || {};
    return {
      ...(refMeta ? { referenceCv: refMeta } : {}),
      summary: String(obj.summary || ""),
      recommendations: Array.isArray(obj.recommendations) ? obj.recommendations : [],
      usage: r.usage,
    };
  }

  if (jobType === "portal_scan") {
    const prompt = `Filter and match the supplied portal listings against keywords and location. ${langRule}\nReturn ONLY valid JSON: { "summary": "", "offers": [] }\nKEYWORDS: ${JSON.stringify(payload.keywords || [])}\nSOURCES: ${JSON.stringify(payload.sources || [])}`;
    const r = await callAi(prompt, payload);
    const obj = extractJsonObject(r.text) || {};
    return { summary: String(obj.summary || ""), offers: Array.isArray(obj.offers) ? obj.offers : [], usage: r.usage };
  }

  if (jobType === "application_kit") {
    const inc = payload.included || { cvIngest: true, tailoredCv: true, coverLetter: true, jobEvaluation: true, formAnswers: true, applyPrefill: false, cvStudioRewrite: false };
    const results = {};
    const warnings = [];
    let usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
    let effectiveCv = cv;
    let company = String(payload.company || "");
    let role = String(payload.role || "");

    const steps = [
      ["cvIngest", inc.cvIngest, async () => {
        const res = await runJob({ ...payload, jobType: "cv_ingest", language: pickModLang("cvIngest") });
        usage = addUsage(usage, res.usage);
        if (res.structuredCv) effectiveCv = res.structuredCv;
        results.cvIngest = { structuredCv: res.structuredCv, seed: res.seed };
      }],
      ["tailoredCv", inc.tailoredCv, async () => {
        const res = await runJob({ ...payload, jobType: "tailored_cv_v2", referenceCv: effectiveCv });
        usage = addUsage(usage, res.usage);
        if (!company && res.company) company = res.company;
        if (!role && res.role) role = res.role;
        results.tailoredCv = { company: res.company || company, role: res.role || role, tailoredCvMarkdown: res.tailoredCvMarkdown, highlights: res.highlights, keywordsMatched: res.keywordsMatched, ...(res.cvPayload ? { cvPayload: res.cvPayload } : {}) };
      }],
      ["coverLetter", inc.coverLetter, async () => {
        const res = await runJob({ ...payload, jobType: "cover_letter", referenceCv: effectiveCv, company, role });
        usage = addUsage(usage, res.usage);
        if (!company && res.company) company = res.company;
        if (!role && res.role) role = res.role;
        results.coverLetter = { coverLetter: res.coverLetter, outreach: res.outreach };
      }],
      ["jobEvaluation", inc.jobEvaluation, async () => {
        const res = await runJob({ ...payload, jobType: "job_evaluation", referenceCv: effectiveCv });
        usage = addUsage(usage, res.usage);
        if (!company && res.company) company = res.company;
        if (!role && res.role) role = res.role;
        results.jobEvaluation = { company: res.company || company, role: res.role || role, matchScore: normalizeMatchScore(res.matchScore), fitSummary: res.fitSummary, strengths: res.strengths, gaps: res.gaps, recommendation: res.recommendation };
      }],
      ["formAnswers", inc.formAnswers, async () => {
        if (!payload.formQuestions) {
          results.formAnswers = { answers: [] };
          return;
        }
        const res = await runJob({ ...payload, jobType: "form_answers", referenceCv: effectiveCv });
        usage = addUsage(usage, res.usage);
        results.formAnswers = { answers: res.answers };
      }],
      ["applyPrefill", inc.applyPrefill, async () => {
        if (!payload.fields) {
          warnings.push({ module: "applyPrefill", error: "Field fields kosong, modul dilewati." });
          return;
        }
        const res = await runJob({ ...payload, jobType: "apply_prefill", referenceCv: effectiveCv });
        usage = addUsage(usage, res.usage);
        results.applyPrefill = { fieldValues: res.fieldValues, unmatchedFields: res.unmatchedFields };
      }],
      ["cvStudioRewrite", inc.cvStudioRewrite, async () => {
        if (!payload.bullet || !payload.instruction) {
          warnings.push({ module: "cvStudioRewrite", error: "Field bullet/instruction kosong, modul dilewati." });
          return;
        }
        const res = await runJob({ ...payload, jobType: "cv_studio_rewrite", referenceCv: effectiveCv });
        usage = addUsage(usage, res.usage);
        results.cvStudioRewrite = { originalBullet: res.originalBullet, instruction: res.instruction, rewrittenBullet: res.rewrittenBullet, rationale: res.rationale };
      }],
    ];

    let succeededCount = 0;
    for (const [name, enabled, fn] of steps) {
      if (!enabled) continue;
      try {
        await fn();
        if (name in results && !(name === "formAnswers" && !payload.formQuestions)) succeededCount += 1;
      } catch (err) {
        warnings.push({ module: name, error: err instanceof Error ? err.message : `Gagal menjalankan ${name}` });
      }
    }
    if (succeededCount === 0 && warnings.length > 0) {
      const detail = warnings.map((w) => `${w.module}: ${w.error}`).join(" | ");
      const failErr = new Error(`Semua modul application_kit gagal: ${detail}`);
      failErr.warnings = warnings;
      throw failErr;
    }

    return {
      company,
      role,
      ...(refMeta ? { referenceCv: refMeta } : {}),
      included: inc,
      results,
      warnings,
      usage,
    };
  }

  if (jobType === "application_kit_v2") {
    const inc = payload.included || { cvIngest: true, tailoredCv: true, coverLetter: true, jobEvaluation: true, formAnswers: true, applyPrefill: false, cvStudioRewrite: false };
    const globalLang = (typeof payload.language === "string" && payload.language.trim()) || "en";
    const modLangs = payload.moduleLanguages && typeof payload.moduleLanguages === "object" ? payload.moduleLanguages : {};
    const pickModLang = (key) => {
      const fromMap = modLangs[key];
      if (typeof fromMap === "string" && fromMap.trim()) return fromMap.trim();
      const obj = payload[key];
      if (obj && typeof obj === "object" && typeof obj.language === "string" && obj.language.trim()) return obj.language.trim();
      return globalLang;
    };
    const globalTone = typeof payload.tone === "string" && payload.tone.trim() ? payload.tone.trim() : null;
    const cvOpts = payload.tailoredCv && typeof payload.tailoredCv === "object" ? payload.tailoredCv : {};
    const clOpts = payload.coverLetter && typeof payload.coverLetter === "object" ? payload.coverLetter : {};
    const cvLang = (typeof cvOpts.language === "string" && cvOpts.language.trim()) || globalLang;
    const clLang = (typeof clOpts.language === "string" && clOpts.language.trim()) || globalLang;
    const cvTone = (typeof cvOpts.tone === "string" && cvOpts.tone.trim()) || globalTone;
    const clTone = (typeof clOpts.tone === "string" && clOpts.tone.trim()) || globalTone;
    const cvFmt = String(cvOpts.format || "a4").toLowerCase() === "letter" ? "letter" : "a4";
    const clFmt = String(clOpts.format || "a4").toLowerCase() === "letter" ? "letter" : "a4";

    const results = {};
    const warnings = [];
    const pipelineMeta = {};
    let usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
    let effectiveCv = cv;
    let company = String(payload.company || "");
    let role = String(payload.role || "");

    const steps = [
      ["cvIngest", inc.cvIngest, async () => {
        const res = await runJob({ ...payload, jobType: "cv_ingest" });
        usage = addUsage(usage, res.usage);
        if (res.pipelineMeta) pipelineMeta.cvIngest = res.pipelineMeta;
        if (res.structuredCv) effectiveCv = res.structuredCv;
        results.cvIngest = { structuredCv: res.structuredCv, seed: res.seed };
      }],
      ["tailoredCv", inc.tailoredCv, async () => {
        const res = await runJob({
          ...payload,
          jobType: "tailored_cv_v2",
          referenceCv: effectiveCv,
          language: cvLang,
          tone: cvTone,
          presetId: cvOpts.presetId || payload.presetId,
          promptId: cvOpts.promptId || payload.promptId,
        });
        usage = addUsage(usage, res.usage);
        if (res.pipelineMeta) pipelineMeta.tailoredCv = res.pipelineMeta;
        if (!company && res.company) company = res.company;
        if (!role && res.role) role = res.role;
        const out = { company: res.company || company, role: res.role || role, tailoredCvMarkdown: res.tailoredCvMarkdown, highlights: res.highlights, keywordsMatched: res.keywordsMatched, ...(res.cvPayload ? { cvPayload: res.cvPayload } : {}) };
        if (cvOpts.generatePdf === true) {
          try {
            out.pdf = await renderWorkerPdfBase64(res.tailoredCvMarkdown, "cv", cvFmt, company, role, cvOpts.template, { referenceCv: effectiveCv, embeddedLinks, cvPayload: res.cvPayload });
          } catch (e) {
            warnings.push({ module: "tailoredCv.pdf", error: e instanceof Error ? e.message : "Gagal render PDF CV" });
          }
        }
        results.tailoredCv = out;
      }],
      ["coverLetter", inc.coverLetter, async () => {
        const res = await runJob({
          ...payload,
          jobType: "cover_letter",
          referenceCv: effectiveCv,
          company,
          role,
          language: clLang,
          tone: clTone,
          presetId: clOpts.presetId || payload.presetId,
          promptId: clOpts.promptId || payload.promptId,
        });
        usage = addUsage(usage, res.usage);
        if (res.pipelineMeta) pipelineMeta.coverLetter = res.pipelineMeta;
        if (!company && res.company) company = res.company;
        if (!role && res.role) role = res.role;
        const out = { coverLetter: res.coverLetter, outreach: res.outreach };
        if (clOpts.generatePdf === true) {
          try {
            out.pdf = await renderWorkerPdfBase64(res.coverLetter, "cover_letter", clFmt, company, role, clOpts.template, { referenceCv: effectiveCv, embeddedLinks });
          } catch (e) {
            warnings.push({ module: "coverLetter.pdf", error: e instanceof Error ? e.message : "Gagal render PDF Cover Letter" });
          }
        }
        results.coverLetter = out;
      }],
      ["jobEvaluation", inc.jobEvaluation, async () => {
        const res = await runJob({ ...payload, jobType: "job_evaluation", referenceCv: effectiveCv, language: pickModLang("jobEvaluation") });
        usage = addUsage(usage, res.usage);
        if (!company && res.company) company = res.company;
        if (!role && res.role) role = res.role;
        results.jobEvaluation = { company: res.company || company, role: res.role || role, matchScore: normalizeMatchScore(res.matchScore), fitSummary: res.fitSummary, strengths: res.strengths, gaps: res.gaps, recommendation: res.recommendation };
      }],
      ["formAnswers", inc.formAnswers, async () => {
        if (!payload.formQuestions) {
          results.formAnswers = { answers: [] };
          return;
        }
        const res = await runJob({ ...payload, jobType: "form_answers", referenceCv: effectiveCv, language: pickModLang("formAnswers") });
        usage = addUsage(usage, res.usage);
        results.formAnswers = { answers: res.answers };
      }],
      ["applyPrefill", inc.applyPrefill, async () => {
        if (!payload.fields) { warnings.push({ module: "applyPrefill", error: "Field fields kosong, modul dilewati." }); return; }
        const res = await runJob({ ...payload, jobType: "apply_prefill", referenceCv: effectiveCv, language: pickModLang("applyPrefill") });
        usage = addUsage(usage, res.usage);
        results.applyPrefill = { fieldValues: res.fieldValues, unmatchedFields: res.unmatchedFields };
      }],
      ["cvStudioRewrite", inc.cvStudioRewrite, async () => {
        if (!payload.bullet || !payload.instruction) { warnings.push({ module: "cvStudioRewrite", error: "Field bullet/instruction kosong, modul dilewati." }); return; }
        const res = await runJob({ ...payload, jobType: "cv_studio_rewrite", referenceCv: effectiveCv, language: pickModLang("cvStudioRewrite") });
        usage = addUsage(usage, res.usage);
        results.cvStudioRewrite = { originalBullet: res.originalBullet, instruction: res.instruction, rewrittenBullet: res.rewrittenBullet, rationale: res.rationale };
      }],
    ];

    let succeededCount = 0;
    for (const [name, enabled, fn] of steps) {
      if (!enabled) continue;
      try {
        await fn();
        if (name in results && !(name === "formAnswers" && !payload.formQuestions)) succeededCount += 1;
      } catch (err) {
        warnings.push({ module: name, error: err instanceof Error ? err.message : `Gagal menjalankan ${name}` });
      }
    }
    if (succeededCount === 0 && warnings.length > 0) {
      const detail = warnings.map((w) => `${w.module}: ${w.error}`).join(" | ");
      const failErr = new Error(`Semua modul application_kit_v2 gagal: ${detail}`);
      failErr.warnings = warnings;
      throw failErr;
    }
    return { company, role, ...(refMeta ? { referenceCv: refMeta } : {}), included: inc, results, warnings, usage };
  }

  throw new Error(`jobType Public API tidak dikenal: ${jobType}`);
}

async function main() {
  const payloadPath = readArg("--payload");
  if (!payloadPath || !fs.existsSync(payloadPath)) {
    throw new Error("Argumen --payload wajib diisi dengan file JSON yang valid.");
  }
  const payload = JSON.parse(fs.readFileSync(payloadPath, "utf8"));
  const jobType = String(payload.jobType || "unknown");
  const requestId = String(payload.requestId || "");

  let result;
  try {
    result = await runJob(payload);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (payload.callbackUrl) {
      const failWarnings = Array.isArray(err?.warnings) ? err.warnings : undefined;
      const failCb = await deliverCallback(payload.callbackUrl, payload.callbackToken, {
        ok: false,
        status: "failed",
        event: `${jobType}.failed`,
        requestId,
        ...(payload.callbackToken ? { callbackToken: payload.callbackToken } : {}),
        error: msg,
        ...(failWarnings ? { warnings: failWarnings } : {}),
      }).catch((cbErr) => ({ ok: false, skipped: false, status: 0, preview: cbErr instanceof Error ? cbErr.message : String(cbErr) }));
      console.error(JSON.stringify({ ok: false, jobType, requestId, status: "failed", error: msg, callback: { ok: failCb.ok, status: failCb.status, preview: failCb.preview } }));
    } else {
      console.error(msg);
    }
    process.exit(1);
  }

  const body = {
    ok: true,
    status: "completed",
    event: `${jobType}.completed`,
    requestId,
    ...(payload.callbackToken ? { callbackToken: payload.callbackToken } : {}),
    ...result,
  };
  let callbackResult = null;
  if (payload.callbackUrl) {
    try {
      callbackResult = await deliverCallback(payload.callbackUrl, payload.callbackToken, body);
    } catch (cbErr) {
      const cbMsg = cbErr instanceof Error ? cbErr.message : String(cbErr);
      console.error(JSON.stringify({ ok: false, jobType, requestId, status: "callback_failed", error: cbMsg }));
      process.exit(1);
    }
    if (!callbackResult.ok && !callbackResult.skipped) {
      console.error(JSON.stringify({
        ok: false,
        jobType,
        requestId,
        status: "callback_failed",
        error: `Callback delivery failed (HTTP ${callbackResult.status}): ${callbackResult.preview}`,
        callback: { ok: false, status: callbackResult.status, preview: callbackResult.preview },
      }));
      process.exit(1);
    }
  }
  const warningsCount = Array.isArray(result?.warnings) ? result.warnings.length : 0;
  console.log(JSON.stringify({
    ok: true,
    jobType,
    requestId,
    status: "completed",
    ...(warningsCount > 0 ? { warningsCount } : {}),
    ...(callbackResult ? { callback: { ok: callbackResult.ok, status: callbackResult.status } } : {}),
  }));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
