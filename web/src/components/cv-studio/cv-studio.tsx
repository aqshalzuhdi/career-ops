"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, Check, FileText, Loader2, Pencil, Plus, RotateCcw, Trash2, Undo2 } from "@/components/icons";
import { AiModelPicker } from "@/components/ai-model-picker";
import { PromptPipelinePicker, readFeaturePipelineOverride } from "@/components/prompt-pipeline-picker";
import { confirmAction, toastError, toastSuccess } from "@/lib/swal";
import { RecommendationCard } from "./recommendation-card";
import { HeaderEditor } from "./header-editor";
import { cn } from "@/lib/cn";
import { BackLink } from "@/components/back-link";
import { CvPdfFileActions } from "@/components/cv-pdf-file-actions";
import { pipelineQuery } from "@/lib/pipeline-navigation.mjs";
import { arrange, parseCvHeader, renderBlocks, type BlockTree } from "@/lib/cv-studio/html-blocks.mjs";
import { applyRecordedEdit, emptyEdits, isStudioUndoKey, resolveStudio, studioReducer, type StudioAction, type StudioDoc, type StudioEdits } from "@/lib/cv-studio/studio.mjs";
import { editSaveStatus, inflightEdits, ownsStatus, postWroteEdits, shouldPutAfterPost, shouldSendEdits } from "@/lib/cv-studio/put-order.mjs";
import { SectionCard } from "./section-card";
import { PageEstimate, ReferencePanel } from "./reference-panel";
import { CoverageMeter } from "./coverage-meter";

export type StudioReference = { jd: ReactNode; report: ReactNode };

type Loaded = { ok: true; reportNum: string; company: string; file: string; tree: BlockTree; doc: StudioDoc; edits: StudioEdits; stale: boolean; hasBase: boolean; pdfExport?: { ok: false; error: string } | null };
type LoadState = { kind: "loading" } | { kind: "error"; reason: string } | { kind: "ready"; data: Loaded };
type SaveState =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; pdf: string; indexed: boolean; warnings: string[] }
  | { kind: "outdated"; pdf: string }
  | { kind: "failed"; error: string };

const REASONS: Record<string, { title: string; body: string }> = {
  "no-tailored-cv": { title: "No tailored CV yet", body: "Generate a tailored CV from the report page first. The Studio opens it for review once it exists." },
  "unreadable-layout": { title: "This CV layout is not supported yet", body: "The Studio reads CVs built from the career-ops templates. Open the PDF from the report page instead." },
  "no-report": { title: "Report not found", body: "There is no evaluation report with this number." },
};

const STALE = "This CV was regenerated in another tab. Reload the Studio.";
const KEEPALIVE_BYTES = 60_000;
const SAVE_ERRORS: Record<string, string> = { stale: STALE, busy: "This CV is already being saved. Wait for that save to finish." };

export function CvStudio({ n, reference }: { n: string; reference: StudioReference }) {
  const listQuery = pipelineQuery(useSearchParams().toString());
  const reportHref = `/pipeline/${encodeURIComponent(n)}${listQuery ? `?${listQuery}` : ""}`;
  const [load, setLoad] = useState<LoadState>({ kind: "loading" });
  useEffect(() => {
    let live = true;
    fetch(`/api/cv-studio/${encodeURIComponent(n)}`)
      .then(async (r) => (r.ok ? { kind: "ready" as const, data: (await r.json()) as Loaded } : { kind: "error" as const, reason: ((await r.json().catch(() => ({}))) as { error?: string }).error ?? "failed" }))
      .catch(() => ({ kind: "error" as const, reason: "failed" }))
      .then((s) => live && setLoad(s));
    return () => {
      live = false;
    };
  }, [n]);

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6">
      <BackLink href={reportHref} className="inline-flex items-center gap-1.5 text-sm text-muted transition-colors hover:text-brand-text">
        <ArrowLeft className="size-4" /> Report #{n}
      </BackLink>
      {load.kind === "loading" && <div className="mt-6 h-[70vh] animate-pulse rounded-lg bg-muted/15" aria-label="Loading the CV Studio" />}
      {load.kind === "error" && (
        <div className="mt-8 max-w-xl rounded-md border border-border bg-surface px-6 py-5">
          <h1 className="font-display text-xl text-landing">{REASONS[load.reason]?.title ?? "The CV Studio could not open this CV"}</h1>
          <p className="mt-2 text-sm text-muted">{REASONS[load.reason]?.body ?? "Reload the page to try again."}</p>
        </div>
      )}
      {load.kind === "ready" && <Studio n={n} data={load.data} reference={reference} />}
    </div>
  );
}

function Studio({ n, data, reference }: { n: string; data: Loaded; reference: StudioReference }) {
  const { doc, tree } = data;
  const [edits, dispatchEdit] = useReducer((e: StudioEdits, a: StudioAction) => studioReducer(e, a, doc), data.edits);
  const history = useRef<StudioEdits[]>([]);
  const editsRef = useRef(edits);
  const [canUndo, setCanUndo] = useState(false);

  const latestEdits = useRef(edits);
  useLayoutEffect(() => {
    latestEdits.current = edits;
    editsRef.current = edits;
  }, [edits]);
  const recordEdit = useCallback((action: StudioAction) => {
    const applied = applyRecordedEdit(latestEdits.current, action, doc, history.current);
    if (!applied.recorded) return;
    history.current = applied.history;
    latestEdits.current = applied.edits;
    editsRef.current = applied.edits;
    setCanUndo(true);
    dispatchEdit(action);
  }, [doc]);
  const undo = useCallback(() => {
    const prev = history.current.pop();
    setCanUndo(history.current.length > 0);
    if (!prev) return;
    latestEdits.current = prev;
    editsRef.current = prev;
    dispatchEdit({ type: "replace", edits: prev });
  }, []);
  const rejectedOnLoad = data.pdfExport?.ok === false;
  const [pdfRejected, setPdfRejected] = useState(rejectedOnLoad);
  const [save, setSave] = useState<SaveState>(rejectedOnLoad ? { kind: "failed", error: data.pdfExport?.error ?? "Saving failed." } : { kind: "idle" });
  const [autosaveError, setAutosaveError] = useState<string | null>(null);
  const [recLang, setRecLang] = useState<"id" | "en">("id");
  const [tailorLang, setTailorLang] = useState<"id" | "en">("id");
  const [syncingBase, setSyncingBase] = useState(false);
  const [newSectionTitle, setNewSectionTitle] = useState("");
  const [newSectionKind, setNewSectionKind] = useState<"other" | "summary" | "experience" | "projects" | "competencies">("other");
  const resolved = useMemo(() => resolveStudio(doc, edits), [doc, edits]);
  const initialHeader = useMemo(() => parseCvHeader(tree.html), [tree.html]);
  const activeHeader = edits.header ?? initialHeader;
  const html = useMemo(() => renderBlocks(tree, resolved.view, { added: resolved.added, customSections: resolved.customSections, header: edits.header }), [tree, resolved, edits.header]);
  const tailoredPresent = useMemo(() => resolveStudio(doc, emptyEdits(doc.sourceHash)).coverage.present, [doc]);
  const dropped = tailoredPresent.filter((k) => resolved.coverage.missing.includes(k));

  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const send = useCallback(
    (method: "PUT" | "POST", body: object, keepalive = false) => {
      const payload = JSON.stringify(body);
      const bytes = new TextEncoder().encode(payload).length;
      const start = () =>
        fetch(`/api/cv-studio/${encodeURIComponent(n)}`, {
          method,
          headers: { "Content-Type": "application/json" },
          body: payload,
          keepalive: keepalive && bytes < KEEPALIVE_BYTES,
        });

      const sent = keepalive ? start() : queue.current.then(start);
      queue.current = Promise.all([queue.current, sent]).catch(() => {});
      return sent;
    },
    [n],
  );

  const savedJsonRef = useRef(JSON.stringify(data.edits));

  const statusEpoch = useRef(0);
  const autosaveUncertainRef = useRef(false);
  const savingJsonRef = useRef<string | null>(null);
  const postingJsonRef = useRef<string | null>(null);
  const tabRef = useRef(Math.random().toString(36).slice(2, 12));
  const revRef = useRef(0);
  const [, rerender] = useState(0);
  const showStatus = useCallback(() => rerender((n) => n + 1), []);

  const putEdits = useCallback(
    (payload: StudioEdits, keepalive: boolean) => {
      const serialized = JSON.stringify(payload);
      const inflight = inflightEdits(savingJsonRef.current, postingJsonRef.current, serialized);
      if (!shouldSendEdits(savedJsonRef.current, serialized, inflight, keepalive, autosaveUncertainRef.current)) return;
      savingJsonRef.current = serialized;
      showStatus();
      revRef.current += 1;
      send("PUT", { edits: payload, tab: tabRef.current, rev: revRef.current }, keepalive)
        .then((r) => {
          if (savingJsonRef.current !== serialized) return;
          savingJsonRef.current = null;
          if (!r.ok) {
            setAutosaveError(r.status === 409 ? STALE : "Autosave failed. Your latest changes are not saved yet.");
            showStatus();
            return;
          }

          const latest = JSON.stringify(editsRef.current);
          setAutosaveError(null);
          savedJsonRef.current = serialized;
          autosaveUncertainRef.current = false;
          if (latest !== serialized) putEdits(editsRef.current, keepalive);
          showStatus();
        })
        .catch(() => {
          if (savingJsonRef.current === serialized) savingJsonRef.current = null;

          autosaveUncertainRef.current = true;
          setAutosaveError("Autosave failed. Is the dashboard still running?");
          showStatus();
        });
    },
    [showStatus, send],
  );

  useEffect(() => {
    const flush = () => putEdits(editsRef.current, true);
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [putEdits]);

  useEffect(() => {
    const serialized = JSON.stringify(edits);
    const sameAsSaved = !autosaveUncertainRef.current && serialized === savedJsonRef.current;
    if (sameAsSaved || serialized === savingJsonRef.current || serialized === postingJsonRef.current) return;
    setSave((s) => (s.kind === "saved" || s.kind === "outdated" ? { kind: "idle" } : s));
    const timer = setTimeout(() => putEdits(edits, false), 500);
    return () => clearTimeout(timer);
  }, [edits, putEdits]);

  const editsJson = JSON.stringify(edits);
  const editStatus = editSaveStatus(savedJsonRef.current, editsJson, savingJsonRef.current, postingJsonRef.current, autosaveUncertainRef.current, pdfRejected);

  const saveForApply = useCallback(async () => {
    statusEpoch.current += 1;
    const epoch = statusEpoch.current;
    const publishStatus = (next: SaveState) => {
      if (ownsStatus(epoch, statusEpoch.current)) setSave(next);
    };
    const publishRejected = (rejected: boolean) => {
      if (ownsStatus(epoch, statusEpoch.current)) setPdfRejected(rejected);
    };
    publishStatus({ kind: "saving" });
    const sent = edits;
    const serialized = JSON.stringify(sent);

    postingJsonRef.current = serialized;
    try {
      revRef.current += 1;
      const r = await send("POST", { op: "save", edits: sent, tab: tabRef.current, rev: revRef.current });
      const body = (await r.json()) as { pdf?: string; indexed?: boolean; warnings?: string[]; error?: string; superseded?: boolean };
      const wrote = postWroteEdits(r.status, body.superseded === true, body.error);

      if (postingJsonRef.current === serialized) postingJsonRef.current = null;
      if (wrote) {
        savedJsonRef.current = serialized;
        autosaveUncertainRef.current = false;
        setAutosaveError(null);
      }
      if (shouldPutAfterPost(wrote, serialized, JSON.stringify(editsRef.current))) putEdits(editsRef.current, false);
      if (body.superseded) {
        publishStatus({ kind: "failed", error: "A newer edit was saved while this one was sending. Save again to export the latest." });
        return;
      }
      if (!r.ok || !body.pdf) {
        publishRejected(true);
        publishStatus({ kind: "failed", error: SAVE_ERRORS[body.error ?? ""] ?? body.error ?? "Saving failed." });
      } else if (latestEdits.current !== sent) {
        publishRejected(false);
        publishStatus({ kind: "outdated", pdf: body.pdf });
      } else {
        publishRejected(false);
        publishStatus({ kind: "saved", pdf: body.pdf, indexed: body.indexed === true, warnings: body.warnings ?? [] });
      }
    } catch {

      putEdits(editsRef.current, true);
      if (postingJsonRef.current === serialized) postingJsonRef.current = null;
      publishStatus({ kind: "failed", error: "Saving failed. Is the dashboard still running?" });
    }
  }, [edits, putEdits, send]);

  useEffect(() => {
    const undoShortcut = (event: KeyboardEvent) => {
      if (!isStudioUndoKey(event)) return;
      const target = event.target;
      if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement || (target instanceof HTMLElement && target.isContentEditable)) return;
      event.preventDefault();
      undo();
    };
    window.addEventListener("keydown", undoShortcut);
    return () => window.removeEventListener("keydown", undoShortcut);
  }, [undo]);

  const resetStudio = useCallback(() => {
    statusEpoch.current += 1;
    const epoch = statusEpoch.current;
    recordEdit({ type: "reset" });
    setSave({ kind: "idle" });
    void send("POST", { op: "restore-full-pdf" }).then(async (r) => {
      if (!ownsStatus(epoch, statusEpoch.current)) return;
      if (!r.ok) throw new Error("restore-full-pdf failed");
      const body = (await r.json().catch(() => ({}))) as { restored?: boolean; reason?: string };
      if (!ownsStatus(epoch, statusEpoch.current)) return;
      if (body.reason === "missing") {
        setSave({ kind: "failed", error: "Reset cleared the preview. Apply still has the shortened PDF, because the full PDF is not on disk." });
        return;
      }
      setPdfRejected(false);
      setSave({ kind: "idle" });
    }).catch(() => {
      if (!ownsStatus(epoch, statusEpoch.current)) return;
      setSave({ kind: "failed", error: "Reset cleared the preview. Apply may still have the shortened PDF." });
    });
  }, [recordEdit, send]);

  const buildBaseMarkdown = () => {
    const parts: string[] = [];
    if (edits.header && (edits.header.name.trim() || edits.header.contacts.length)) {
      if (edits.header.name.trim()) parts.push(`# CV -- ${edits.header.name.trim()}`);
      if (edits.header.title.trim()) parts.push(`**Headline:** ${edits.header.title.trim()}`);
      for (const c of edits.header.contacts) {
        const label = c.label.trim();
        if (!label) continue;
        const href = c.href.trim();
        if (href && /^https?:\/\/(?:wa\.me|api\.whatsapp\.com|whatsapp\.com)\//i.test(href)) {
          parts.push(`**Phone:** [${label}](${href})`);
        } else if (href && /^tel:/i.test(href)) {
          parts.push(`**Phone:** ${label}`);
        } else if (href && /^mailto:/i.test(href)) {
          parts.push(`**Email:** ${label}`);
        } else if (/linkedin\.com/i.test(href) || /linkedin/i.test(label)) {
          parts.push(`**LinkedIn:** ${href ? `[${label}](${href})` : label}`);
        } else if (/github\.com/i.test(href) || /github/i.test(label)) {
          parts.push(`**GitHub:** ${href ? `[${label}](${href})` : label}`);
        } else if (href) {
          parts.push(`**Portfolio:** [${label}](${href})`);
        } else {
          parts.push(`**Location:** ${label}`);
        }
      }
      parts.push("");
    }
    for (const s of arrange(doc.sections, edits.order.root)) {
      if (resolved.view.hidden.has(s.id)) continue;
      parts.push(`## ${edits.sectionTitles?.[s.id] ?? s.title ?? "Section"}`);
      for (const item of arrange(s.items, edits.order[s.id])) {
        if (resolved.view.hidden.has(item.id)) continue;
        const itemLabel = edits.itemLabels?.[item.id] ?? item.label;
        if (item.kind === "entry" && itemLabel) parts.push(`### ${itemLabel}`);
        for (const b of item.bullets) {
          if (resolved.view.hidden.has(b.id)) continue;
          const t = resolved.view.text[b.id] ?? b.tailored;
          parts.push(s.kind === "summary" ? t : `- ${t}`);
        }
        for (const a of resolved.added[item.id] ?? []) {
          parts.push(s.kind === "summary" ? a.text : `- ${a.text}`);
        }
      }
      parts.push("");
    }
    for (const s of resolved.customSections ?? []) {
      parts.push(`## ${s.title}`);
      for (const r of s.rows ?? []) {
        parts.push(s.kind === "summary" ? r.text : `- ${r.text}`);
      }
      parts.push("");
    }
    return parts.join("\n").trim();
  };

  const syncToBaseCv = async () => {
    const ok = await confirmAction({
      title: "Perbarui CV utama?",
      text: "Tindakan opsional ini akan mengganti isi CV utama dengan hasil CV Studio saat ini (versi lama dicadangkan otomatis).",
      confirmText: "Ya, perbarui CV utama",
      cancelText: "Batal",
    });
    if (!ok) return;
    setSyncingBase(true);
    try {
      const r = await fetch(`/api/cv-studio/${encodeURIComponent(n)}/sync-base-cv`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markdown: buildBaseMarkdown() }),
      });
      if (!r.ok) {
        const d = (await r.json().catch(() => ({}))) as { error?: string };
        toastError("Gagal memperbarui CV utama", d.error);
        return;
      }
      toastSuccess("CV utama berhasil diperbarui");
    } finally {
      setSyncingBase(false);
    }
  };

  const addCustomSection = () => {
    const title = newSectionTitle.trim();
    if (!title) return;
    recordEdit({ type: "add_section", id: `sec_${Date.now().toString(36)}`, title, kind: newSectionKind });
    setNewSectionTitle("");
  };

  const applyRecommendation = async (rec: { section: string; issue: string; suggestion: string }): Promise<{ ok: boolean; error?: string }> => {
    try {
      const pipe = readFeaturePipelineOverride("cv_rewrite");
      const res = await fetch(`/api/cv-studio/${encodeURIComponent(n)}/apply-recommendation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recommendation: rec,
          language: tailorLang,
          currentCvMarkdown: buildBaseMarkdown(),
          missingKeywords: resolved.coverage.missing,
          presetId: pipe.presetId,
          promptId: pipe.promptId,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        action?: "update_bullet" | "add_row" | "add_section_row";
        sectionId?: string;
        itemId?: string;
        bulletId?: string;
        sectionTitle?: string;
        text?: string;
        explanation?: string;
        error?: string;
      };
      if (!res.ok || !body.text) {
        return { ok: false, error: body.error || "Gagal menerapkan rekomendasi." };
      }
      const keywords = await fetch(`/api/cv-studio/${encodeURIComponent(n)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "keywords", text: body.text }),
      })
        .then((r) => (r.ok ? (r.json() as Promise<{ keywords: string[] }>) : { keywords: [] }))
        .then((b) => b.keywords, () => []);

      const hasBullet = body.bulletId && doc.sections.some((s) => s.items.some((i) => i.bullets.some((b) => b.id === body.bulletId)));
      const hasItem = body.itemId && doc.sections.some((s) => s.items.some((i) => i.id === body.itemId));

      if (body.action === "update_bullet" && hasBullet && body.bulletId) {
        recordEdit({ type: "use", id: body.bulletId, use: { kind: "custom", text: body.text, keywords } });
      } else if (hasItem && body.itemId) {
        recordEdit({ type: "add_row", item: body.itemId, id: `${body.itemId}r${Date.now().toString(36)}`, text: body.text, keywords });
      } else {
        const title = body.sectionTitle || rec.section || "Catatan Tambahan";
        const existing = (editsRef.current.customSections ?? []).find((s) => s.title.toLowerCase() === title.toLowerCase());
        if (existing) {
          recordEdit({ type: "add_section_row", sectionId: existing.id, id: `${existing.id}_r${Date.now().toString(36)}`, text: body.text, keywords });
        } else {
          const secId = `sec_${Date.now().toString(36)}`;
          recordEdit({ type: "add_section", id: secId, title, kind: "other" });
          recordEdit({ type: "add_section_row", sectionId: secId, id: `${secId}_r${Date.now().toString(36)}`, text: body.text, keywords });
        }
      }
      toastSuccess("Rekomendasi diterapkan ke CV Studio", body.explanation || undefined);
      return { ok: true };
    } catch {
      return { ok: false, error: "Gagal menghubungi server." };
    }
  };

  const changed = doc.sections.flatMap((s) => s.items.flatMap((i) => i.bullets)).filter((b) => b.change !== "same").length;
  const pdfHref = `/api/cv-pdf?n=${encodeURIComponent(data.reportNum)}`;

  return (
    <>
      <header className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-faint">CV Studio</p>
          <h1 className="mt-1 break-words font-display text-3xl tracking-tight text-landing [overflow-wrap:anywhere]">{data.company}</h1>
          <p className="mt-1 text-sm text-muted">
            {changed} {changed === 1 ? "change" : "changes"} from your base CV. Review each one, then save the version you will send.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented label="Length" value={edits.preset.length} options={[["full", "Full"], ["one-page", "One page"]]} onChange={(v) => recordEdit({ type: "preset", preset: { length: v as "full" | "one-page" } })} />
          <Segmented label="Tone" value={edits.preset.tone} options={[["tailored", "Tailored"], ["conservative", "Conservative"]]} onChange={(v) => recordEdit({ type: "preset", preset: { tone: v as "tailored" | "conservative" } })} />
          <AiModelPicker featureKey="cv-rewrite" compact />
          <PromptPipelinePicker slot="cv_rewrite" compact />
          <select
            aria-label="Bahasa teks tailored CV"
            value={tailorLang}
            onChange={(e) => setTailorLang(e.target.value === "en" ? "en" : "id")}
            className="h-8 rounded-md border border-border bg-surface px-2 text-xs text-foreground outline-none focus:border-brand"
          >
            <option value="id">CV: ID</option>
            <option value="en">CV: EN</option>
          </select>
          <button type="button" onClick={() => void syncToBaseCv()} disabled={syncingBase} className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs text-muted transition-colors hover:border-brand-border hover:text-brand-text disabled:opacity-50">
            {syncingBase ? <Loader2 className="size-3.5 animate-spin" /> : <FileText className="size-3.5" />} Perbarui CV utama
          </button>
          <button type="button" onClick={undo} disabled={!canUndo} className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs text-muted transition-colors hover:border-brand/40 hover:text-brand-text disabled:opacity-40">
            <Undo2 className="size-3.5" /> Undo
          </button>
          <button type="button" onClick={resetStudio} className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs text-muted transition-colors hover:border-brand/40 hover:text-brand-text">
            <RotateCcw className="size-3.5" /> Reset
          </button>
          <p role="status" className="text-xs text-muted">{editStatus}</p>
          <button
            onClick={saveForApply}
            disabled={save.kind === "saving"}
            className="inline-flex items-center gap-1.5 rounded-md bg-brand px-4 py-1.5 text-sm font-medium text-brand-foreground transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {save.kind === "saving" ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />} Save for apply
          </button>
        </div>
      </header>

      {data.stale && <Notice tone="warn">This CV was regenerated since your last visit, so earlier edits were cleared.</Notice>}
      {!data.hasBase && <Notice tone="warn">CV utama belum tersedia, sehingga perubahan belum dapat dibandingkan.</Notice>}
      {save.kind === "saved" && (
        <Notice tone={save.indexed ? "ok" : "warn"}>
          {save.indexed ? (
            <>
              Saved. Apply now uploads this version.{" "}
              <a href={pdfHref} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium underline">
                <FileText className="size-3.5" /> Open {save.pdf}
              </a>{" "}
              <CvPdfFileActions viewHref={pdfHref} className="inline-flex items-center gap-1 font-medium underline" />
            </>
          ) : (
            <>Saved {save.pdf}, but data/pdf-index.tsv was not updated, so Apply still uploads the earlier PDF.</>
          )}
          {save.warnings.filter((w) => !/cv-facts\.json/.test(w)).map((w) => (
            <span key={w} className="mt-1 block text-xs opacity-80">{w}</span>
          ))}
        </Notice>
      )}
      {save.kind === "outdated" && (
        <Notice tone="warn">Saved {save.pdf} from the CV as it was when you clicked Save. You changed it since, so Save for apply again before you apply.</Notice>
      )}
      {save.kind === "failed" && <Notice tone="error">{save.error}</Notice>}
      {autosaveError && <Notice tone="error">{autosaveError}</Notice>}

      <StudioLayout
        editor={
          <>
            <CoverageMeter coverage={resolved.coverage} dropped={dropped} />
            <RecommendationCard n={n} missing={resolved.coverage.missing} dropped={dropped} recLang={recLang} onRecLangChange={setRecLang} getCurrentCvMarkdown={buildBaseMarkdown} onApplyRecommendation={applyRecommendation} />
            <HeaderEditor
              header={activeHeader}
              isEdited={Boolean(edits.header)}
              onChange={(header) => recordEdit({ type: "set_header", header })}
              onReset={() => recordEdit({ type: "reset_header" })}
            />
            {arrange(doc.sections, edits.order.root).map((s, k, all) => (
              <SectionCard key={s.id} n={n} section={s} edits={edits} hidden={resolved.view.hidden} dispatch={recordEdit} missingKeywords={resolved.coverage.missing} outputLang={tailorLang} siblings={all.map((x) => x.id)} first={k === 0} last={k === all.length - 1} />
            ))}
            {(edits.customSections ?? []).map((sec) => (
              <CustomSectionEditor key={sec.id} n={n} section={sec} dispatch={recordEdit} />
            ))}
            <div className="rounded-md border border-dashed border-border bg-surface p-3">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={newSectionTitle}
                  onChange={(e) => setNewSectionTitle(e.target.value)}
                  placeholder="Judul section baru (mis. Ringkasan, Sertifikasi, Proyek)"
                  className="h-8 w-full min-w-0 flex-1 sm:min-w-[220px] rounded-md border border-border bg-background px-2.5 text-xs text-foreground outline-none focus:border-brand"
                />
                <select
                  aria-label="Jenis section baru"
                  value={newSectionKind}
                  onChange={(e) => setNewSectionKind(e.target.value as "other" | "summary" | "experience" | "projects" | "competencies")}
                  className="h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:border-brand"
                >
                  <option value="other">Umum</option>
                  <option value="summary">Summary</option>
                  <option value="experience">Pengalaman</option>
                  <option value="projects">Proyek</option>
                  <option value="competencies">Keahlian</option>
                </select>
                <button
                  type="button"
                  onClick={addCustomSection}
                  disabled={!newSectionTitle.trim()}
                  className="inline-flex h-8 items-center gap-1 rounded-md bg-brand px-3 text-xs font-medium text-brand-foreground disabled:opacity-50"
                >
                  <Plus className="size-3.5" /> Tambah section
                </button>
              </div>
            </div>
          </>
        }
        html={html}
        reference={reference}
      />
    </>
  );
}

const WIDE = "(min-width: 64rem)";
const subscribeWide = (onChange: () => void) => {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};

function StudioLayout({ editor, html, reference }: { editor: ReactNode; html: string; reference: StudioReference }) {
  const [view, setView] = useState<"edit" | "reference">("edit");
  const [pages, setPages] = useState<number | null>(null);
  const wide = useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => true);

  const referenceAway = !wide && view === "edit";
  return (
    <>
      <div className="mt-5 flex flex-wrap items-center gap-3 lg:hidden">
        <div role="group" aria-label="Studio view" className="inline-flex rounded-md border border-border bg-surface p-0.5">
          {([["edit", "Edit CV"], ["reference", "Reference"]] as const).map(([v, text]) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={cn(
                "min-h-[40px] rounded-md px-4 text-sm font-medium transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand",
                view === v ? "bg-brand text-brand-foreground" : "text-muted hover:text-foreground",
              )}
            >
              {text}
            </button>
          ))}
        </div>
        {view === "edit" && pages !== null && <PageEstimate pages={pages} testId="studio-page-estimate-narrow" />}
      </div>
      <div className="relative mt-5 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)]">
        <section aria-label="CV editor" className={cn("min-w-0 space-y-4", view === "reference" && "max-lg:hidden")}>
          {editor}
        </section>
        <div
          inert={referenceAway}
          aria-hidden={referenceAway || undefined}
          className={cn("min-w-0 lg:sticky lg:top-4 lg:self-start lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto", referenceAway && "pointer-events-none absolute inset-x-0 top-0 h-0 overflow-hidden")}
        >
          <ReferencePanel html={html} jd={reference.jd} report={reference.report} pages={pages} onPages={setPages} />
        </div>
      </div>
    </>
  );
}

function Segmented({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-md border border-border p-0.5">
      {options.map(([v, text]) => (
        <button
          key={v}
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={cn("rounded-md px-3 py-1 text-xs transition-colors", value === v ? "bg-brand-soft font-medium text-brand-text" : "text-muted hover:text-foreground")}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

function Notice({ tone, children }: { tone: "ok" | "warn" | "error"; children: React.ReactNode }) {
  const styles = {
    ok: "border-success-border bg-success-soft text-success",
    warn: "border-warning-border bg-warning-soft text-warning",
    error: "border-destructive-border bg-destructive-soft text-destructive",
  }[tone];
  return <div role={tone === "error" ? "alert" : "status"} className={cn("mt-4 rounded-md border px-4 py-2.5 text-sm", styles)}>{children}</div>;
}

function CustomSectionEditor({
  n,
  section,
  dispatch,
}: {
  n: string;
  section: { id: string; title: string; kind: string; rows: Array<{ id: string; text: string; keywords: string[] }> };
  dispatch: (a: StudioAction) => void;
}) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(section.title);
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [rowDraft, setRowDraft] = useState("");

  const saveRow = async (rowId: string) => {
    const text = rowDraft.trim();
    if (!text) return setEditingRowId(null);
    const keywords = await fetch(`/api/cv-studio/${encodeURIComponent(n)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op: "keywords", text }),
    })
      .then((r) => (r.ok ? (r.json() as Promise<{ keywords: string[] }>) : { keywords: [] }))
      .then((b) => b.keywords, () => []);
    dispatch({ type: "update_section_row", sectionId: section.id, id: rowId, text, keywords });
    setEditingRowId(null);
  };

  const addRow = async () => {
    const text = draft.trim();
    if (!text || busy) return;
    setBusy(true);
    const keywords = await fetch(`/api/cv-studio/${encodeURIComponent(n)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op: "keywords", text }),
    })
      .then((r) => (r.ok ? (r.json() as Promise<{ keywords: string[] }>) : { keywords: [] }))
      .then((b) => b.keywords, () => []);
    dispatch({ type: "add_section_row", sectionId: section.id, id: `${section.id}_r${Date.now().toString(36)}`, text, keywords });
    setDraft("");
    setBusy(false);
  };

  return (
    <section className="rounded-md border border-brand-border bg-surface px-4 py-3">
      <header className="flex items-center gap-2">
        {editingTitle ? (
          <form
            className="flex min-w-0 flex-1 items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              const next = titleDraft.trim();
              if (next) dispatch({ type: "rename_section", id: section.id, title: next });
              setEditingTitle(false);
            }}
          >
            <input
              autoFocus
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") setEditingTitle(false); }}
              className="h-7 min-w-0 flex-1 rounded-md border border-border bg-background px-2 font-mono text-xs uppercase tracking-[0.12em] text-foreground outline-none focus:border-brand"
            />
            <button type="submit" className="h-7 rounded-md bg-brand px-2.5 text-[11px] font-medium text-brand-foreground">Simpan</button>
            <button type="button" onClick={() => setEditingTitle(false)} className="h-7 rounded-md px-2 text-[11px] text-muted hover:text-foreground">Batal</button>
          </form>
        ) : (
          <h2 className="min-w-0 flex-1 truncate font-mono text-xs uppercase tracking-[0.16em] text-brand-text" title={section.title}>{section.title}</h2>
        )}
        {!editingTitle && (
          <button
            type="button"
            aria-label={`Ubah judul section ${section.title}`}
            onClick={() => { setTitleDraft(section.title); setEditingTitle(true); }}
            className="inline-flex size-7 items-center justify-center rounded-md text-faint hover:bg-surface-hover hover:text-foreground"
          >
            <Pencil className="size-3.5" />
          </button>
        )}
        <button
          type="button"
          aria-label={`Hapus section ${section.title}`}
          onClick={() => dispatch({ type: "remove_section", id: section.id })}
          className="inline-flex size-7 items-center justify-center rounded-md text-faint hover:bg-destructive-soft hover:text-destructive"
        >
          <Trash2 className="size-3.5" />
        </button>
      </header>
      <ul className="mt-2 space-y-1.5">
        {section.rows.length === 0 && (
          <li className="rounded-md border border-dashed border-border px-3 py-2 text-xs text-faint">
            Belum ada baris di section ini. Tambahkan baris pertama di bawah.
          </li>
        )}
        {section.rows.map((row) => (
          <li key={row.id} className="flex items-start gap-2 rounded-md border border-border bg-background px-3 py-2 text-sm">
            {editingRowId === row.id ? (
              <form
                className="flex min-w-0 flex-1 flex-col gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  void saveRow(row.id);
                }}
              >
                <textarea
                  autoFocus
                  rows={2}
                  value={rowDraft}
                  onChange={(e) => setRowDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Escape") setEditingRowId(null); }}
                  className="w-full rounded-md border border-border bg-surface px-2 py-1 text-sm text-foreground outline-none focus:border-brand"
                />
                <div className="flex gap-1.5">
                  <button type="submit" className="rounded-md bg-brand px-2.5 py-0.5 text-xs font-medium text-brand-foreground">Simpan</button>
                  <button type="button" onClick={() => setEditingRowId(null)} className="rounded-md px-2 py-0.5 text-xs text-muted hover:text-foreground">Batal</button>
                </div>
              </form>
            ) : (
              <>
                <span className="min-w-0 flex-1 break-words text-foreground [overflow-wrap:anywhere]">{row.text}</span>
                <button
                  type="button"
                  aria-label="Edit baris"
                  onClick={() => { setRowDraft(row.text); setEditingRowId(row.id); }}
                  className="inline-flex size-6 items-center justify-center rounded text-faint hover:text-foreground"
                >
                  <Pencil className="size-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Hapus baris"
                  onClick={() => dispatch({ type: "remove_section_row", sectionId: section.id, id: row.id })}
                  className="inline-flex size-6 items-center justify-center rounded text-faint hover:text-destructive"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-2 flex gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void addRow();
            }
          }}
          placeholder="Tambah baris baru di section ini..."
          className="h-8 flex-1 rounded-md border border-border bg-background px-2.5 text-xs text-foreground outline-none focus:border-brand"
        />
        <button
          type="button"
          disabled={busy || !draft.trim()}
          onClick={() => void addRow()}
          className="inline-flex h-8 items-center gap-1 rounded-md bg-brand px-3 text-xs font-medium text-brand-foreground disabled:opacity-50"
        >
          <Plus className="size-3.5" /> Tambah
        </button>
      </div>
    </section>
  );
}
