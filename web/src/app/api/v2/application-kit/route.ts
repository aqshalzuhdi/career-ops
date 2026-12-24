import { NextResponse, type NextRequest } from "next/server";
import { normalizeMatchScore } from "@/lib/application-kit-contract.mjs";
import {
  DEFAULT_SYNC_DISABLED_MSG,
  parseApplicationKitModuleOptions,
  renderMarkdownPdfBase64,
} from "@/lib/application-kit-v2";
import { loadAllApiEndpointSettings } from "@/lib/api-registry";
import {
  addUsage,
  emptyUsage,
  extractCommonV1Options,
  extractJsonObject,
  handleV1Execution,
  parseJsonBody,
  parseRequiredReferenceCv,
  resolveV1AiEnv,
  runV1AiPrompt,
  V1_MAX_INPUT,
  type V1PipelineMeta,
} from "@/lib/public-api-v1";
import { withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

type IncludeFlags = {
  cvIngest: boolean;
  tailoredCv: boolean;
  coverLetter: boolean;
  jobEvaluation: boolean;
  formAnswers: boolean;
  applyPrefill: boolean;
  cvStudioRewrite: boolean;
};

function resolveIncludeFlags(raw: unknown): IncludeFlags {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return {
    cvIngest: obj.cvIngest !== false,
    tailoredCv: obj.tailoredCv !== false,
    coverLetter: obj.coverLetter !== false,
    jobEvaluation: obj.jobEvaluation !== false,
    formAnswers: obj.formAnswers !== false,
    applyPrefill: obj.applyPrefill === true,
    cvStudioRewrite: obj.cvStudioRewrite === true,
  };
}

function normalizeQuestions(raw: unknown): string {
  if (Array.isArray(raw)) {
    return raw.map((q, idx) => `${idx + 1}. ${String(q).trim()}`).filter((s) => s.length > 3).join("\n");
  }
  return String(raw || "").trim();
}

export async function POST(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user) return NextResponse.json({ error: "Autentikasi dibutuhkan." }, { status: 401 });
      const parsedBody = await parseJsonBody(req);
      if (!parsedBody.ok) return parsedBody.response;
      const body = parsedBody.body;

      const parsedCv = await parseRequiredReferenceCv(body);
      if (!parsedCv.ok) return parsedCv.response;
      const jobDescription = String(body.jobDescription || body.job_description || "").trim();
      if (!jobDescription) {
        return NextResponse.json({ error: "Field jobDescription wajib diisi." }, { status: 400 });
      }
      if (parsedCv.cv.text.length + jobDescription.length > V1_MAX_INPUT) {
        return NextResponse.json({ error: "Ukuran referenceCv + jobDescription terlalu besar." }, { status: 413 });
      }

      const opts = extractCommonV1Options(body);
      if (!opts.ok) return opts.response;

      // Check API Registry allowSyncMode gate for async: false
      if (!opts.runAsync) {
        const settingsMap = await loadAllApiEndpointSettings().catch(() => new Map());
        const setting = settingsMap.get("POST /api/v2/application-kit");
        if (setting && setting.allowSyncMode === false) {
          return NextResponse.json(
            {
              error: setting.syncDisabledMessage || DEFAULT_SYNC_DISABLED_MSG,
              code: "SYNC_MODE_DISABLED",
            },
            { status: 422 },
          );
        }
      }

      const globalLang = (typeof opts.language === "string" && opts.language.trim()) || "en";
      const pickModuleLang = (raw: unknown): string => {
        if (raw && typeof raw === "object" && !Array.isArray(raw)) {
          const v = (raw as Record<string, unknown>).language;
          if (typeof v === "string" && v.trim()) return v.trim();
        }
        return globalLang;
      };
      const moduleLanguages = {
        cvIngest: pickModuleLang(body.cvIngest),
        jobEvaluation: pickModuleLang(body.jobEvaluation),
        formAnswers: pickModuleLang(body.formAnswers),
        applyPrefill: pickModuleLang(body.applyPrefill),
        cvStudioRewrite: pickModuleLang(body.cvStudioRewrite),
      };
      const globalTone = typeof body.tone === "string" && body.tone.trim() ? body.tone.trim() : null;
      const tailoredCvOpts = parseApplicationKitModuleOptions(body.tailoredCv, globalLang, globalTone, opts.presetId, opts.promptId);
      const coverLetterOpts = parseApplicationKitModuleOptions(body.coverLetter, globalLang, globalTone, opts.presetId, opts.promptId);

      const included = resolveIncludeFlags(body.include);
      const questions = normalizeQuestions(body.formQuestions ?? body.form_questions ?? body.questions);
      const fields = body.fields ?? body.formFields ?? body.form_fields;
      const bullet = String(body.bullet || body.originalBullet || "").trim();
      const instruction = String(body.instruction || "").trim();
      const requestedCompany = typeof body.company === "string" && body.company.trim() ? body.company.trim() : "";
      const requestedRole = typeof body.role === "string" && body.role.trim() ? body.role.trim() : "";

      const aiEnv = await resolveV1AiEnv(user, body);
      if (!aiEnv.ok) return aiEnv.response;

      return handleV1Execution({
        username: user.username,
        jobType: "application_kit_v2",
        requestId: opts.requestId,
        slot: "application_kit",
        presetId: opts.presetId,
        promptId: opts.promptId,
        runAsync: opts.runAsync,
        callbackUrl: opts.callbackUrl,
        callbackToken: opts.callbackToken,
        referenceFormat: parsedCv.cv.format,
        model: aiEnv.aiModel,
        modelScope: aiEnv.modelScope,
        queuePayload: {
          referenceCv: parsedCv.cv.text,
          referenceFormat: parsedCv.cv.format,
          embeddedLinks: parsedCv.cv.links,
          jobDescription,
          included,
          tailoredCv: tailoredCvOpts,
          coverLetter: coverLetterOpts,
          company: requestedCompany || null,
          role: requestedRole || null,
          formQuestions: questions || null,
          fields: fields ?? null,
          bullet: bullet || null,
          instruction: instruction || null,
          language: globalLang,
          moduleLanguages,
          tone: globalTone,
          aiProvider: aiEnv.aiProvider || null,
          aiModel: aiEnv.aiModel || null,
          presetId: opts.presetId || null,
          promptId: opts.promptId || null,
        },
        executor: async () => {
          const results: Record<string, unknown> = {};
          const warnings: Array<{ module: string; error: string }> = [];
          const pipelineMeta: Record<string, V1PipelineMeta> = {};
          let totalUsage = emptyUsage();
          let effectiveCv = parsedCv.cv.text;
          let company = requestedCompany;
          let role = requestedRole;


          if (included.cvIngest) {
            try {
              const res = await runV1AiPrompt({
                username: user.username,
                slot: "cv_ingest",
                rawPrompt: `Convert the supplied CV into clean structured Markdown and metadata seed JSON. INVENT NOTHING. Use "--" instead of em dashes. Write generated prose in "${moduleLanguages.cvIngest}".\nReturn ONLY valid JSON: { "structuredCv": "...", "seed": { "title": "", "roles": [], "location": "" } }\n\nCV:\n"""\n${parsedCv.cv.text}\n"""`,
                untrustedText: parsedCv.cv.text,
                variables: { source: parsedCv.cv.text, language: moduleLanguages.cvIngest },
                childEnv: aiEnv.childEnv,
                aiProvider: aiEnv.aiProvider,
                aiModel: aiEnv.aiModel,
                presetId: opts.presetId,
                promptId: opts.promptId,
              });
              totalUsage = addUsage(totalUsage, res.usage);
              pipelineMeta.cvIngest = res.pipelineMeta;
              const obj = extractJsonObject(res.text);
              const structuredCv = typeof obj?.structuredCv === "string" ? obj.structuredCv : res.text.trim();
              const rawSeed = obj?.seed && typeof obj.seed === "object" ? (obj.seed as Record<string, unknown>) : {};
              effectiveCv = structuredCv || effectiveCv;
              results.cvIngest = {
                structuredCv,
                seed: {
                  title: typeof rawSeed.title === "string" ? rawSeed.title : "",
                  roles: Array.isArray(rawSeed.roles) ? rawSeed.roles.map((r) => String(r)) : [],
                  location: typeof rawSeed.location === "string" ? rawSeed.location : "",
                },
              };
            } catch (err) {
              warnings.push({ module: "cvIngest", error: err instanceof Error ? err.message : "Gagal menjalankan cvIngest." });
            }
          }

          if (included.tailoredCv) {
            try {
              const toneRule = tailoredCvOpts.tone ? ` Writing tone/style: "${tailoredCvOpts.tone}".` : "";
              const res = await runV1AiPrompt({
                username: user.username,
                slot: "tailored_cv",
                rawPrompt: `Tailor the candidate's CV for the target job description. INVENT NOTHING. Preserve metrics verbatim. Use "--" instead of em dashes. Write generated prose in "${tailoredCvOpts.language}".${toneRule}\nReturn ONLY valid JSON: { "company": "", "role": "", "tailoredCvMarkdown": "", "highlights": [] }\n\nCV:\n"""\n${effectiveCv}\n"""\n\nJOB DESCRIPTION:\n"""\n${jobDescription}\n"""`,
                untrustedText: `${effectiveCv}\n${jobDescription}`,
                variables: { cv_content: effectiveCv, job_description: jobDescription, language: tailoredCvOpts.language },
                childEnv: aiEnv.childEnv,
                aiProvider: aiEnv.aiProvider,
                aiModel: aiEnv.aiModel,
                presetId: tailoredCvOpts.presetId || undefined,
                promptId: tailoredCvOpts.promptId || undefined,
              });
              totalUsage = addUsage(totalUsage, res.usage);
              pipelineMeta.tailoredCv = res.pipelineMeta;
              const obj = extractJsonObject(res.text) || {};
              if (!company && typeof obj.company === "string") company = obj.company;
              if (!role && typeof obj.role === "string") role = obj.role;
              const md = typeof obj.tailoredCvMarkdown === "string" ? obj.tailoredCvMarkdown : res.text.trim();
              const out: Record<string, unknown> = {
                tailoredCvMarkdown: md,
                highlights: Array.isArray(obj.highlights) ? obj.highlights.map((h) => String(h)) : [],
              };
              if (tailoredCvOpts.generatePdf) {
                try {
                  out.pdf = await renderMarkdownPdfBase64({
                    markdown: md,
                    kind: "cv",
                    format: tailoredCvOpts.format,
                    template: tailoredCvOpts.template,
                    company,
                    role,
                    referenceCv: effectiveCv,
                    embeddedLinks: parsedCv.cv.links,
                  });
                } catch (pdfErr) {
                  warnings.push({
                    module: "tailoredCv.pdf",
                    error: pdfErr instanceof Error ? pdfErr.message : "Gagal merender PDF Tailored CV.",
                  });
                }
              }
              results.tailoredCv = out;
            } catch (err) {
              warnings.push({ module: "tailoredCv", error: err instanceof Error ? err.message : "Gagal menghasilkan tailoredCv." });
            }
          }

          if (included.coverLetter) {
            try {
              const toneRule = coverLetterOpts.tone ? ` Writing tone/style: "${coverLetterOpts.tone}".` : "";
              const res = await runV1AiPrompt({
                username: user.username,
                slot: "cover_letter",
                rawPrompt: `Generate a tailored cover letter and outreach messages strictly from the CV and JD. INVENT NOTHING. Use "--" instead of em dashes. Write generated prose in "${coverLetterOpts.language}".${toneRule}\nReturn ONLY valid JSON: { "company": "", "role": "", "coverLetter": "", "outreach": { "linkedinRecruiterNote": "", "linkedinHiringManagerMessage": "", "referralRequestMessage": "", "hiringManagerColdEmailSubject": "", "hiringManagerColdEmail": "", "postApplicationEmailSubject": "", "postApplicationEmail": "" } }\n\nCV:\n"""\n${effectiveCv}\n"""\n\nJOB DESCRIPTION:\n"""\n${jobDescription}\n"""`,
                untrustedText: `${effectiveCv}\n${jobDescription}`,
                variables: { cv_content: effectiveCv, job_description: jobDescription, company, role, language: coverLetterOpts.language },
                childEnv: aiEnv.childEnv,
                aiProvider: aiEnv.aiProvider,
                aiModel: aiEnv.aiModel,
                presetId: coverLetterOpts.presetId || undefined,
                promptId: coverLetterOpts.promptId || undefined,
              });
              totalUsage = addUsage(totalUsage, res.usage);
              pipelineMeta.coverLetter = res.pipelineMeta;
              const obj = extractJsonObject(res.text) || {};
              if (!company && typeof obj.company === "string") company = obj.company;
              if (!role && typeof obj.role === "string") role = obj.role;
              const letterText = typeof obj.coverLetter === "string" ? obj.coverLetter : res.text.trim();
              const out: Record<string, unknown> = {
                coverLetter: letterText,
                outreach: obj.outreach && typeof obj.outreach === "object" ? obj.outreach : {},
              };
              if (coverLetterOpts.generatePdf) {
                try {
                  out.pdf = await renderMarkdownPdfBase64({
                    markdown: letterText,
                    kind: "cover_letter",
                    format: coverLetterOpts.format,
                    template: coverLetterOpts.template,
                    company,
                    role,
                    referenceCv: effectiveCv,
                    embeddedLinks: parsedCv.cv.links,
                  });
                } catch (pdfErr) {
                  warnings.push({
                    module: "coverLetter.pdf",
                    error: pdfErr instanceof Error ? pdfErr.message : "Gagal merender PDF Cover Letter.",
                  });
                }
              }
              results.coverLetter = out;
            } catch (err) {
              warnings.push({ module: "coverLetter", error: err instanceof Error ? err.message : "Gagal menghasilkan coverLetter." });
            }
          }

          if (included.jobEvaluation) {
            try {
              const res = await runV1AiPrompt({
                username: user.username,
                slot: "job_evaluate",
                rawPrompt: `Evaluate CV fit against the job description. INVENT NOTHING. Use "--" instead of em dashes. Write generated prose in "${moduleLanguages.jobEvaluation}". matchScore must be a number from 0 to 5 (e.g. 3.5; never 0 to 100).\nReturn ONLY valid JSON: { "company": "", "role": "", "matchScore": 0, "fitSummary": "", "strengths": [], "gaps": [], "recommendation": "" }\n\nCV:\n"""\n${effectiveCv}\n"""\n\nJOB DESCRIPTION:\n"""\n${jobDescription}\n"""`,
                untrustedText: `${effectiveCv}\n${jobDescription}`,
                variables: { cv_content: effectiveCv, job_description: jobDescription, language: moduleLanguages.jobEvaluation },
                childEnv: aiEnv.childEnv,
                aiProvider: aiEnv.aiProvider,
                aiModel: aiEnv.aiModel,
                presetId: opts.presetId,
                promptId: opts.promptId,
              });
              totalUsage = addUsage(totalUsage, res.usage);
              pipelineMeta.jobEvaluation = res.pipelineMeta;
              const obj = extractJsonObject(res.text) || {};
              if (!company && typeof obj.company === "string") company = obj.company;
              if (!role && typeof obj.role === "string") role = obj.role;
              results.jobEvaluation = {
                company: typeof obj.company === "string" && obj.company ? obj.company : company,
                role: typeof obj.role === "string" && obj.role ? obj.role : role,
                matchScore: normalizeMatchScore(obj.matchScore),
                fitSummary: typeof obj.fitSummary === "string" ? obj.fitSummary : "",
                strengths: Array.isArray(obj.strengths) ? obj.strengths.map((s) => String(s)) : [],
                gaps: Array.isArray(obj.gaps) ? obj.gaps.map((g) => String(g)) : [],
                recommendation: typeof obj.recommendation === "string" ? obj.recommendation : "",
              };
            } catch (err) {
              warnings.push({ module: "jobEvaluation", error: err instanceof Error ? err.message : "Gagal menghasilkan jobEvaluation." });
            }
          }

          if (included.formAnswers) {
            if (!questions) {
              results.formAnswers = { answers: [] };
            } else {
              try {
                const res = await runV1AiPrompt({
                  username: user.username,
                  slot: "form_answers",
                  rawPrompt: `Answer each application question strictly from the CV and JD. INVENT NOTHING. If unsupported by sources, write "Needs your confirmation" and set needsConfirmation=true. Write generated prose in "${moduleLanguages.formAnswers}".\nReturn ONLY valid JSON: { "answers": [{ "question": "", "answer": "", "needsConfirmation": false }] }\n\nQUESTIONS:\n"""\n${questions}\n"""\n\nCV:\n"""\n${effectiveCv}\n"""\n\nJOB DESCRIPTION:\n"""\n${jobDescription}\n"""`,
                  untrustedText: `${effectiveCv}\n${questions}`,
                  variables: { cv_content: effectiveCv, job_description: jobDescription, questions, language: moduleLanguages.formAnswers },
                  childEnv: aiEnv.childEnv,
                  aiProvider: aiEnv.aiProvider,
                  aiModel: aiEnv.aiModel,
                  presetId: opts.presetId,
                  promptId: opts.promptId,
                });
                totalUsage = addUsage(totalUsage, res.usage);
                pipelineMeta.formAnswers = res.pipelineMeta;
                const obj = extractJsonObject(res.text) || {};
                results.formAnswers = { answers: Array.isArray(obj.answers) ? obj.answers : [] };
              } catch (err) {
                warnings.push({ module: "formAnswers", error: err instanceof Error ? err.message : "Gagal menghasilkan formAnswers." });
              }
            }
          }

          if (included.applyPrefill) {
            if (!fields || (Array.isArray(fields) && fields.length === 0)) {
              warnings.push({ module: "applyPrefill", error: "Field fields kosong, modul dilewati." });
            } else {
              try {
                const res = await runV1AiPrompt({
                  username: user.username,
                  slot: "apply_prefill",
                  rawPrompt: `Map CV facts into the requested form fields. INVENT NOTHING. Write generated prose in "${moduleLanguages.applyPrefill}".\nReturn ONLY valid JSON: { "fieldValues": [], "unmatchedFields": [] }\n\nFIELDS:\n${JSON.stringify(fields)}\n\nCV:\n"""\n${effectiveCv}\n"""`,
                  untrustedText: `${effectiveCv}\n${JSON.stringify(fields)}`,
                  variables: { cv_content: effectiveCv, fields: JSON.stringify(fields), language: moduleLanguages.applyPrefill },
                  childEnv: aiEnv.childEnv,
                  aiProvider: aiEnv.aiProvider,
                  aiModel: aiEnv.aiModel,
                  presetId: opts.presetId,
                  promptId: opts.promptId,
                });
                totalUsage = addUsage(totalUsage, res.usage);
                pipelineMeta.applyPrefill = res.pipelineMeta;
                const obj = extractJsonObject(res.text) || {};
                results.applyPrefill = {
                  fieldValues: Array.isArray(obj.fieldValues) ? obj.fieldValues : [],
                  unmatchedFields: Array.isArray(obj.unmatchedFields) ? obj.unmatchedFields.map((x) => String(x)) : [],
                };
              } catch (err) {
                warnings.push({ module: "applyPrefill", error: err instanceof Error ? err.message : "Gagal menghasilkan applyPrefill." });
              }
            }
          }

          if (included.cvStudioRewrite) {
            if (!bullet || !instruction) {
              warnings.push({ module: "cvStudioRewrite", error: "Field bullet dan instruction wajib diisi untuk cvStudioRewrite, modul dilewati." });
            } else {
              try {
                const res = await runV1AiPrompt({
                  username: user.username,
                  slot: "cv_rewrite",
                  rawPrompt: `Rewrite the CV bullet according to the instruction without inventing facts. Write generated prose in "${moduleLanguages.cvStudioRewrite}".\nReturn ONLY valid JSON: { "rewrittenBullet": "", "rationale": "" }\n\nBULLET: ${bullet}\nINSTRUCTION: ${instruction}\nCV:\n"""\n${effectiveCv}\n"""`,
                  untrustedText: `${bullet}\n${instruction}`,
                  variables: { bullet, instruction, cv_content: effectiveCv, language: moduleLanguages.cvStudioRewrite },
                  childEnv: aiEnv.childEnv,
                  aiProvider: aiEnv.aiProvider,
                  aiModel: aiEnv.aiModel,
                  presetId: opts.presetId,
                  promptId: opts.promptId,
                });
                totalUsage = addUsage(totalUsage, res.usage);
                pipelineMeta.cvStudioRewrite = res.pipelineMeta;
                const obj = extractJsonObject(res.text) || {};
                results.cvStudioRewrite = {
                  originalBullet: bullet,
                  instruction,
                  rewrittenBullet: typeof obj.rewrittenBullet === "string" ? obj.rewrittenBullet : res.text.trim(),
                  rationale: typeof obj.rationale === "string" ? obj.rationale : "",
                };
              } catch (err) {
                warnings.push({ module: "cvStudioRewrite", error: err instanceof Error ? err.message : "Gagal menghasilkan cvStudioRewrite." });
              }
            }
          }

          const realModules = Object.keys(results).filter((k) => !(k === "formAnswers" && !questions));
          if (realModules.length === 0 && warnings.length > 0) {
            const detail = warnings.map((w) => `${w.module}: ${w.error}`).join(" | ");
            throw new Error(`Semua modul application-kit gagal: ${detail}`);
          }

          return {
            company,
            role,
            referenceCv: { format: parsedCv.cv.format, links: parsedCv.cv.links },
            included,
            results,
            warnings,
            usage: totalUsage,
            pipelineMeta,
          };
        },
      });
    },
    "api.application_kit.execute",
  );
}
