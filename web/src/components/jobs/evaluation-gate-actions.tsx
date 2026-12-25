"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Bot, ClipboardPaste, Play, Send, Sparkles } from "@/components/icons";
import { useJobs } from "@/components/jobs/job-store";
import { useT } from "@/components/i18n-provider";

type DynamicOptionKind = "retry_alone" | "paste_jd" | "ai_action";

type DynamicGateOption = {
  id: string;
  label: string;
  fullText: string;
  kind: DynamicOptionKind;
};

function classifyOptionKind(text: string): DynamicOptionKind {
  if (/paste.*(?:job|jd|text|description)|salin.*(?:jd|teks)|command-line|\/career-ops/i.test(text)) {
    return "paste_jd";
  }
  if (/on its own|try.*alone|coba lagi|ulang|retry/i.test(text)) {
    return "retry_alone";
  }
  return "ai_action";
}

function shortOptionLabel(raw: string): string {
  const cleaned = raw.replace(/\s+/g, " ").trim();
  const optPrefix = /^(Option\s*\d+|Opsi\s*\d+)\s*[:.-]\s*/i.exec(cleaned);
  if (optPrefix) {
    const rest = cleaned.slice(optPrefix[0].length);
    const shortRest = rest.length > 44 ? `${rest.slice(0, 41)}...` : rest;
    return `${optPrefix[1]}: ${shortRest}`;
  }
  return cleaned.length > 52 ? `${cleaned.slice(0, 49)}...` : cleaned;
}

export function parseDynamicGateOptions(message: string): DynamicGateOption[] {
  const lines = String(message || "").split(/\r?\n/);
  const out: DynamicGateOption[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const m = /^(?:[-*•]\s*)?(?:(Option\s*\d+|Opsi\s*\d+|\d+[.)])\s*[:.-]?\s*)(.+)$/i.exec(line);
    const bullet = !m ? /^[-*•]\s+(.+)$/.exec(line) : null;
    const body = m ? `${m[1].replace(/[.)]$/, "")}: ${m[2].trim()}` : bullet ? bullet[1].trim() : "";
    if (!body || body.length < 6) continue;
    out.push({
      id: `opt-${i}`,
      label: shortOptionLabel(body),
      fullText: body,
      kind: classifyOptionKind(body),
    });
  }
  return out.slice(0, 5);
}

export function EvaluationGateActions({
  jobId,
  pipelineId,
  cvSource,
  title,
  subtitle,
  input,
  page,
  evaluationSections,
  gateMessage,
  onOpenAssistant,
  compact = false,
}: {
  jobId?: string;
  pipelineId?: string;
  cvSource?: "cv_md" | "tailored_cv" | "upload";
  title: string;
  subtitle?: string;
  input?: string;
  page?: string;
  evaluationSections?: string[];
  gateMessage: string;
  onOpenAssistant?: (prompt: string) => void;
  compact?: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const { startJob } = useJobs();
  const [pasteOpen, setPasteOpen] = useState(false);
  const [jdText, setJdText] = useState("");
  const [customReply, setCustomReply] = useState("");

  const dynamicOptions = useMemo(() => parseDynamicGateOptions(gateMessage), [gateMessage]);

  function launchEvaluation(extraContext?: string) {
    const base = (input || "").trim();
    if (!base && !extraContext) return;
    const nextInput = extraContext ? (base ? `${base}\n\n${extraContext}` : extraContext) : base;
    const nextId = startJob({
      reuseJobId: jobId,
      pipelineId,
      cvSource,
      title,
      subtitle,
      kind: "evaluate",
      input: nextInput,
      page: page || "/pipeline",
      evaluationSections,
      overrideGate: true,
    });
    if (nextId && nextId !== jobId) router.push(`/jobs/${nextId}`);
  }

  function triggerAssistant(prompt: string) {
    if (onOpenAssistant) {
      onOpenAssistant(prompt);
    } else {
      window.dispatchEvent(new CustomEvent("co-assistant"));
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent("co-pipeline-assistant", { detail: { message: prompt } }));
      }, 120);
    }
  }

  function handleOptionClick(opt: DynamicGateOption) {
    if (opt.kind === "paste_jd") {
      setPasteOpen(true);
      return;
    }
    if (opt.kind === "retry_alone") {
      launchEvaluation(`--- USER DECISION ---\n${opt.fullText}`);
      return;
    }
    if (input?.trim()) {
      launchEvaluation(`--- USER DECISION ---\n${opt.fullText}`);
    } else {
      triggerAssistant(`Follow up on "${title}" (${gateMessage}) with chosen option: ${opt.fullText}`);
    }
  }

  return (
    <div className={compact ? "mt-2.5 space-y-2.5" : "mt-3 space-y-3"}>
      {dynamicOptions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {dynamicOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              title={opt.fullText}
              onClick={() => handleOptionClick(opt)}
              className="inline-flex items-center gap-1.5 rounded-md border border-brand/40 bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-brand hover:bg-brand-soft"
            >
              {opt.kind === "paste_jd" ? (
                <ClipboardPaste className="size-3.5 text-brand-text" />
              ) : (
                <Sparkles className="size-3.5 text-brand-text" />
              )}
              {opt.label}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {input?.trim() && (
          <button
            type="button"
            onClick={() => launchEvaluation()}
            className="inline-flex items-center gap-1.5 rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-brand-foreground transition-colors hover:bg-brand-200"
          >
            <Play className="size-3.5" />
            {t("Continue evaluation anyway")}
          </button>
        )}
        <button
          type="button"
          onClick={() => setPasteOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover"
        >
          <ClipboardPaste className="size-3.5" />
          {pasteOpen ? "Tutup Tempel JD" : "Tempel Teks JD"}
        </button>
        <button
          type="button"
          onClick={() =>
            triggerAssistant(
              `Review why "${title}" stopped: "${gateMessage}". Generate and run the best next action for me.`,
            )
          }
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover"
        >
          <Bot className="size-3.5" />
          {t("Open assistant to review")}
        </button>
      </div>

      {pasteOpen && (
        <div className="space-y-2 rounded-md border border-border bg-background p-3">
          <label className="block text-xs font-medium text-foreground">
            Tempel Teks Lowongan (Job Description) agar AI langsung mengevaluasi tanpa gagal fetch:
          </label>
          <textarea
            rows={5}
            value={jdText}
            onChange={(e) => setJdText(e.target.value)}
            placeholder="Salin dan tempel deskripsi pekerjaan lengkap dari browser ke sini..."
            className="w-full rounded-md border border-border bg-surface px-3 py-2 text-xs text-foreground placeholder:text-faint focus:border-brand focus:outline-none"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={!jdText.trim()}
              onClick={() => launchEvaluation(`--- JOB DESCRIPTION (PROVIDED BY USER) ---\n${jdText.trim()}`)}
              className="inline-flex items-center gap-1.5 rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-brand-foreground transition-colors hover:bg-brand-200 disabled:opacity-50"
            >
              <Sparkles className="size-3.5" />
              Evaluasi JD Ini (AI)
            </button>
          </div>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          const txt = customReply.trim();
          if (!txt) return;
          launchEvaluation(`--- USER DECISION ---\n${txt}`);
        }}
        className="flex flex-wrap items-center gap-2"
      >
        <input
          type="text"
          value={customReply}
          onChange={(e) => setCustomReply(e.target.value)}
          placeholder="Ketik instruksi atau konfirmasi ke AI untuk langkah berikutnya..."
          className="w-full min-w-0 flex-1 sm:min-w-[220px] rounded-md border border-border bg-background px-3 py-1.5 text-xs text-foreground placeholder:text-faint focus:border-brand focus:outline-none"
        />
        <button
          type="submit"
          disabled={!customReply.trim()}
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-brand/40 hover:text-brand-text disabled:opacity-50"
        >
          <Send className="size-3" />
          Kirim ke AI
        </button>
      </form>
    </div>
  );
}
