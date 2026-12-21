"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, Loader2, Pencil, Plus, Target, TriangleAlert, Undo2 } from "@/components/icons";
import { readSavedCliId } from "@/lib/saved-cli";
import { readFeaturePipelineOverride } from "@/components/prompt-pipeline-picker";
import { cn } from "@/lib/cn";
import { arrange } from "@/lib/cv-studio/html-blocks.mjs";
import { bulletShown, restoredId, wordDiff, type StudioAction, type StudioBullet, type StudioEdits, type StudioItem, type StudioSection } from "@/lib/cv-studio/studio.mjs";

type Dispatch = (a: StudioAction) => void;

type AddedRow = { id: string; index: number; text: string };

const REWRITE_FLOOR = 0.45;
const FIELD_LABELS: Record<string, string> = {
  role: "Jabatan",
  period: "Periode",
  context: "Deskripsi",
  location: "Lokasi",
  badge: "Badge",
  desc: "Deskripsi",
  tech: "Teknologi",
  org: "Institusi",
  year: "Tahun",
  skills: "Daftar skill",
  text: "Isi",
};
const NO_REWRITE_FIELDS = new Set(["period", "year", "location", "badge"]);
type Common = { n: string; edits: StudioEdits; hidden: Set<string>; dispatch: Dispatch; missingKeywords?: string[]; outputLang?: "id" | "en" };

const iconButton = "inline-flex size-7 items-center justify-center rounded-md text-faint transition-colors hover:bg-surface-hover hover:text-foreground disabled:opacity-30 max-sm:size-11";

function MoveButtons({ parent, id, siblings, first, last, dispatch, label }: { parent: string; id: string; siblings: string[]; first: boolean; last: boolean; dispatch: Dispatch; label: string }) {
  return (
    <>
      <button className={iconButton} disabled={first} aria-label={`Move ${label} up`} onClick={() => dispatch({ type: "move", parent, id, by: -1, siblings })}>
        <ArrowUp className="size-3.5" />
      </button>
      <button className={iconButton} disabled={last} aria-label={`Move ${label} down`} onClick={() => dispatch({ type: "move", parent, id, by: 1, siblings })}>
        <ArrowDown className="size-3.5" />
      </button>
    </>
  );
}

function HideButton({ id, hidden, dispatch, label }: { id: string; hidden: boolean; dispatch: Dispatch; label: string }) {
  return (
    <button className={iconButton} aria-label={hidden ? `Show ${label}` : `Hide ${label}`} aria-pressed={hidden} onClick={() => dispatch({ type: "toggle", id })}>
      {hidden ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
    </button>
  );
}

export function SectionCard({ section, siblings, first, last, ...common }: Common & { section: StudioSection; siblings: string[]; first: boolean; last: boolean }) {
  const { hidden, dispatch, edits } = common;
  const isHidden = hidden.has(section.id);
  const items = arrange(section.items, edits.order[section.id]);
  const displayTitle = edits.sectionTitles?.[section.id] ?? section.title ?? "Section";
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(displayTitle);
  const [editingTagId, setEditingTagId] = useState<string | null>(null);
  const [tagDraft, setTagDraft] = useState("");
  const saveTitle = () => {
    const next = titleDraft.trim();
    dispatch({ type: "rename_doc_section", id: section.id, title: next || section.title });
    setEditingTitle(false);
  };
  return (
    <section aria-label={displayTitle} className={cn("rounded-md border border-border bg-surface px-4 py-3 transition-opacity", isHidden && "opacity-50")}>
      <header className="flex items-center gap-1">
        {editingTitle ? (
          <form className="flex min-w-0 flex-1 items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); saveTitle(); }}>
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
          <h2 className="min-w-0 flex-1 truncate font-mono text-xs uppercase tracking-[0.16em] text-faint" title={displayTitle}>{displayTitle || "Section"}</h2>
        )}
        {!editingTitle && (
          <button
            type="button"
            className={iconButton}
            aria-label={`Ubah judul section ${displayTitle}`}
            onClick={() => { setTitleDraft(displayTitle); setEditingTitle(true); }}
          >
            <Pencil className="size-3.5" />
          </button>
        )}
        <MoveButtons parent="root" id={section.id} siblings={siblings} first={first} last={last} dispatch={dispatch} label={`${displayTitle} section`} />
        <HideButton id={section.id} hidden={isHidden} dispatch={dispatch} label={`${displayTitle} section`} />
      </header>
      {!isHidden && section.kind === "competencies" && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {items.map((t) => {
            const label = edits.itemLabels?.[t.id] ?? t.label;
            if (editingTagId === t.id) {
              return (
                <form
                  key={t.id}
                  className="inline-flex items-center gap-1"
                  onSubmit={(e) => {
                    e.preventDefault();
                    dispatch({ type: "rename_item", id: t.id, label: tagDraft.trim() || t.label });
                    setEditingTagId(null);
                  }}
                >
                  <input
                    autoFocus
                    value={tagDraft}
                    onChange={(e) => setTagDraft(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Escape") setEditingTagId(null); }}
                    className="h-6 w-36 rounded-md border border-brand bg-background px-2 text-xs text-foreground outline-none"
                  />
                  <button type="submit" className="h-6 rounded bg-brand px-2 text-[10px] font-medium text-brand-foreground">OK</button>
                </form>
              );
            }
            return (
              <span key={t.id} className={cn("inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs transition-colors", hidden.has(t.id) ? "border-dashed border-border text-faint line-through" : "border-brand/30 bg-brand-soft text-brand-text")}>
                <button type="button" aria-pressed={!hidden.has(t.id)} onClick={() => dispatch({ type: "toggle", id: t.id })} className="text-left">
                  {label}
                </button>
                <button type="button" aria-label={`Edit ${label}`} onClick={() => { setTagDraft(label); setEditingTagId(t.id); }} className="opacity-60 hover:opacity-100">
                  <Pencil className="size-2.5" />
                </button>
              </span>
            );
          })}
        </div>
      )}
      {!isHidden && section.kind !== "competencies" && (
        <div className="mt-1 divide-y divide-border/60">
          {items.map((item, k) => (
            <ItemBlock key={item.id} item={item} section={section} siblings={items.map((i) => i.id)} first={k === 0} last={k === items.length - 1} {...common} />
          ))}
        </div>
      )}
    </section>
  );
}

function ItemBlock({ item, section, siblings, first, last, ...common }: Common & { item: StudioItem; section: StudioSection; siblings: string[]; first: boolean; last: boolean }) {
  const { hidden, dispatch, edits } = common;
  const isHidden = hidden.has(item.id);
  const restored = edits.restored[item.id] ?? [];
  const customRows = edits.customRows?.[item.id] ?? [];
  const [addingRow, setAddingRow] = useState(false);
  const [newRowText, setNewRowText] = useState("");
  const [addingBusy, setAddingBusy] = useState(false);

  const addCustomRow = async () => {
    if (addingBusy) return;
    const text = newRowText.trim();
    if (!text) return;
    setAddingBusy(true);
    const keywords = await fetch(`/api/cv-studio/${encodeURIComponent(common.n)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op: "keywords", text }),
    })
      .then((r) => (r.ok ? (r.json() as Promise<{ keywords: string[] }>) : { keywords: [] }))
      .then((b) => b.keywords, () => []);
    dispatch({ type: "add_row", item: item.id, id: `${item.id}c${Date.now().toString(36)}`, text, keywords });
    setNewRowText("");
    setAddingBusy(false);
    setAddingRow(false);
  };

  const added: AddedRow[] = restored.filter((idx) => item.restorable[idx]).map((idx) => ({ id: restoredId(item.id, idx), index: idx, text: item.restorable[idx].text }));
  const rows = arrange([...item.bullets, ...added] as (StudioBullet | AddedRow)[], edits.order[item.id]);
  const rowIds = rows.map((r) => r.id);
  const movable = item.kind === "entry";
  const displayLabel = edits.itemLabels?.[item.id] ?? item.label;
  const [editingLabel, setEditingLabel] = useState(false);
  const [labelDraft, setLabelDraft] = useState(displayLabel);
  const showHeader = item.kind === "entry";
  return (
    <div className={cn("py-2", isHidden && "opacity-50")}>
      {showHeader && (
        <div className="flex items-center gap-1">
          {editingLabel ? (
            <form
              className="flex min-w-0 flex-1 items-center gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                dispatch({ type: "rename_item", id: item.id, label: labelDraft.trim() || item.label });
                setEditingLabel(false);
              }}
            >
              <input
                autoFocus
                value={labelDraft}
                onChange={(e) => setLabelDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Escape") setEditingLabel(false); }}
                className="h-7 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-sm text-foreground outline-none focus:border-brand"
              />
              <button type="submit" className="h-7 rounded-md bg-brand px-2.5 text-[11px] font-medium text-brand-foreground">Simpan</button>
              <button type="button" onClick={() => setEditingLabel(false)} className="h-7 rounded-md px-2 text-[11px] text-muted hover:text-foreground">Batal</button>
            </form>
          ) : (
            <p className="min-w-0 flex-1 truncate text-sm font-medium text-foreground" title={displayLabel}>{displayLabel}</p>
          )}
          {!editingLabel && (
            <button
              type="button"
              className={iconButton}
              aria-label={`Edit label ${displayLabel}`}
              onClick={() => { setLabelDraft(displayLabel); setEditingLabel(true); }}
            >
              <Pencil className="size-3.5" />
            </button>
          )}
          {section.items.length > 1 && <MoveButtons parent={section.id} id={item.id} siblings={siblings} first={first} last={last} dispatch={dispatch} label={displayLabel} />}
          <HideButton id={item.id} hidden={isHidden} dispatch={dispatch} label={displayLabel} />
        </div>
      )}
      {!isHidden && (
        <>
        <ul className="mt-1 space-y-1.5">
          {rows.map((b, k) =>
            "index" in b ? (
              <li key={b.id} data-bullet={b.id} className="flex items-start gap-2 rounded-md border border-success-border bg-success-soft px-3 py-2 text-sm">
                <span className="flex-1 text-foreground">{b.text}</span>
                {movable && <MoveButtons parent={item.id} id={b.id} siblings={rowIds} first={k === 0} last={k === rows.length - 1} dispatch={dispatch} label="added-back bullet" />}
                <button className={iconButton} aria-label="Remove the added-back bullet" onClick={() => dispatch({ type: "unrestore", item: item.id, index: b.index })}>
                  <Undo2 className="size-3.5" />
                </button>
              </li>
            ) : (
              <BulletRow key={b.id} bullet={b} parent={item.id} siblings={rowIds} first={k === 0} last={k === rows.length - 1} movable={movable} {...common} />
            ),
          )}
          {customRows.map((row) => (
            <li key={row.id} className="flex items-start gap-2 rounded-md border border-brand-border bg-brand-soft/60 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1 break-words text-foreground [overflow-wrap:anywhere]">{row.text}</span>
              <button
                type="button"
                className={iconButton}
                aria-label="Hapus baris tambahan"
                onClick={() => dispatch({ type: "remove_row", item: item.id, id: row.id })}
              >
                <Undo2 className="size-3.5" />
              </button>
            </li>
          ))}
          {item.restorable.map((r, idx) =>
            restored.includes(idx) ? null : (
              <li key={`r${idx}`} className="flex items-start gap-2 rounded-md border border-dashed border-border px-3 py-2 text-sm text-faint">
                <span className="flex-1">
                  <span className="mr-1.5 text-[10px] font-medium uppercase tracking-wide">Dropped by the tailor</span>
                  {r.text}
                </span>
                <button className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-0.5 text-xs text-muted hover:border-brand/40 hover:text-brand-text" onClick={() => dispatch({ type: "restore", item: item.id, index: idx })}>
                  <Plus className="size-3" /> Add back
                </button>
              </li>
            ),
          )}
        </ul>
        <div className="mt-2">
          {addingRow ? (
            <div className="space-y-1.5 rounded-md border border-border bg-background p-2">
              <textarea
                rows={2}
                value={newRowText}
                onChange={(e) => setNewRowText(e.target.value)}
                placeholder={section.kind === "summary" ? "Tulis baris ringkasan baru..." : "Tulis poin/baris baru..."}
                className="w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm text-foreground outline-none focus:border-brand"
              />
              <div className="flex gap-2">
                <button type="button" disabled={addingBusy} onClick={() => void addCustomRow()} className="rounded-md bg-brand px-3 py-1 text-xs font-medium text-brand-foreground disabled:opacity-60">
                  {addingBusy ? "Menyimpan..." : "Tambahkan baris"}
                </button>
                <button type="button" onClick={() => { setAddingRow(false); setNewRowText(""); }} className="rounded-md px-2.5 py-1 text-xs text-muted hover:text-foreground">
                  Batal
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAddingRow(true)}
              className="inline-flex items-center gap-1 rounded-md border border-dashed border-border px-2.5 py-1 text-xs text-muted transition-colors hover:border-brand-border hover:text-brand-text"
            >
              <Plus className="size-3" /> Tambah baris
            </button>
          )}
        </div>
        </>
      )}
    </div>
  );
}

function BulletRow({ n, bullet, parent, siblings, first, last, movable, edits, hidden, dispatch, missingKeywords, outputLang }: Common & { bullet: StudioBullet; parent: string; siblings: string[]; first: boolean; last: boolean; movable: boolean }) {
  const shown = bulletShown(bullet, edits);
  const isHidden = hidden.has(bullet.id);
  const fieldKind = bullet.field && bullet.field !== "bullet" ? bullet.field : null;
  const fieldLabel = fieldKind ? FIELD_LABELS[fieldKind] ?? fieldKind : null;
  const isMetaRow = Boolean(fieldKind);
  const canRewrite = !fieldKind || !NO_REWRITE_FIELDS.has(fieldKind);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(shown.text);
  const [busy, setBusy] = useState(false);
  const [rewriting, setRewriting] = useState(false);

  const saveDraft = async () => {
    if (busy) return;
    const text = draft.trim();
    if (!text || text === shown.text) return setEditing(false);
    setBusy(true);
    const keywords = await fetch(`/api/cv-studio/${encodeURIComponent(n)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "keywords", text }) })
      .then((r) => (r.ok ? (r.json() as Promise<{ keywords: string[] }>) : { keywords: [] }))
      .then((b) => b.keywords, () => []);
    dispatch({ type: "use", id: bullet.id, use: { kind: "custom", text, keywords } });
    setBusy(false);
    setEditing(false);
  };

  return (
    <li data-bullet={bullet.id} className={cn("group rounded-md border px-3 py-2 text-sm transition-colors", isHidden ? "border-dashed border-border opacity-50" : "border-transparent hover:border-border")}>
      {editing ? (
        <div>
          <textarea
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) saveDraft();
              if (e.key === "Escape") setEditing(false);
            }}
            rows={3}
            aria-label="Edit bullet"
            className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm text-foreground focus:border-brand focus:outline-none"
          />
          <div className="mt-1.5 flex gap-2">
            <button disabled={busy} onClick={saveDraft} className="rounded-md bg-brand px-3 py-0.5 text-xs font-medium text-brand-foreground disabled:opacity-60">
              Use this wording
            </button>
            <button onClick={() => setEditing(false)} className="rounded-md px-3 py-0.5 text-xs text-muted hover:text-foreground">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="min-w-0">
          {fieldLabel && (
            <span className="mb-0.5 inline-block rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-faint">
              {fieldLabel}
            </span>
          )}
          <p className={cn("min-w-0 break-words leading-relaxed [overflow-wrap:anywhere]", isHidden ? "text-faint line-through" : "text-foreground")}>
            {shown.source === "tailored" && bullet.change === "edited" && bullet.base !== null && bullet.similarity >= REWRITE_FLOOR ? <Diff before={bullet.base} after={bullet.tailored} /> : shown.text}
          </p>
        </div>
      )}
      {!editing && shown.source === "tailored" && bullet.change === "edited" && bullet.base !== null && bullet.similarity < REWRITE_FLOOR && (
        <p className="mt-1 min-w-0 break-words text-xs text-faint [overflow-wrap:anywhere]">
          <span className="font-medium uppercase tracking-wide">Rewritten from</span> {bullet.base}
        </p>
      )}
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        {!isMetaRow && bullet.change === "new" && shown.source === "tailored" && (
          <span className="inline-flex items-center gap-1 rounded-md bg-warning-soft px-2 py-0.5 text-[11px] text-warning" title="Belum ada baris serupa di CV utama. Pastikan faktanya akurat sebelum dikirim.">
            <TriangleAlert className="size-3" /> Not in your base CV
          </span>
        )}
        {shown.source === "tailored" &&
          bullet.drivenBy.map((k) => (
            <span key={k} className="rounded-md bg-brand-soft px-2 py-0.5 text-[11px] text-brand-text" title="Job keyword this rewrite added">
              +{k}
            </span>
          ))}
        {shown.source === "custom" && <span className="rounded-md bg-surface-hover px-2 py-0.5 text-[11px] text-muted">Your wording</span>}
        <span className="flex-1" />
        {bullet.base !== null && bullet.change !== "same" && (
          <div role="radiogroup" aria-label="Wording" className="inline-flex rounded-md border border-border p-0.5 text-[11px]">
            {(["tailored", "base"] as const).map((kind) => (
              <button
                key={kind}
                role="radio"
                aria-checked={shown.source === kind}
                onClick={() => dispatch({ type: "use", id: bullet.id, use: { kind } })}
                className={cn("rounded-md px-2 py-0.5 transition-colors", shown.source === kind ? "bg-brand-soft font-medium text-brand-text" : "text-muted hover:text-foreground")}
              >
                {kind === "tailored" ? "Tailored" : "Original"}
              </button>
            ))}
          </div>
        )}
        {canRewrite && (
          <button className={iconButton} aria-label="Rewrite with AI" aria-expanded={rewriting} onClick={() => setRewriting((v) => !v)}>
            <Target className="size-3.5" />
          </button>
        )}
        <button
          className={iconButton}
          aria-label="Edit wording"
          onClick={() => {
            setDraft(shown.text);
            setEditing(true);
          }}
        >
          <Pencil className="size-3.5" />
        </button>
        {movable && !isMetaRow && <MoveButtons parent={parent} id={bullet.id} siblings={siblings} first={first} last={last} dispatch={dispatch} label="bullet" />}
        {movable && <HideButton id={bullet.id} hidden={isHidden} dispatch={dispatch} label={fieldLabel ?? "bullet"} />}
      </div>
      {rewriting && <RewritePanel n={n} bullet={bullet} current={shown.text} missingKeywords={missingKeywords} outputLang={outputLang} onUse={(text, keywords) => { dispatch({ type: "use", id: bullet.id, use: { kind: "custom", text, keywords } }); setRewriting(false); }} />}
    </li>
  );
}

type Proposal = { kind: "idle" } | { kind: "running" } | { kind: "ready"; text: string; keywords: string[]; warning: string | null } | { kind: "failed"; error: string };
const QUICK = ["Shorter", "Lead with the result", "Plainer wording", "Use a job keyword only if it is true"];

function RewritePanel({ n, bullet, current, missingKeywords = [], outputLang = "id", onUse }: { n: string; bullet: StudioBullet; current: string; missingKeywords?: string[]; outputLang?: "id" | "en"; onUse: (text: string, keywords: string[]) => void }) {
  const [instruction, setInstruction] = useState("");
  const [proposal, setProposal] = useState<Proposal>({ kind: "idle" });
  const run = async (text: string) => {
    if (proposal.kind === "running") return;
    const cliId = readSavedCliId();
    if (!cliId) return setProposal({ kind: "failed", error: "No AI CLI is set up. Choose one in Config, or edit the wording by hand." });
    setProposal({ kind: "running" });
    try {
      const pipe = readFeaturePipelineOverride("cv_rewrite");
      const r = await fetch(`/api/cv-studio/${encodeURIComponent(n)}/rewrite`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bulletId: bullet.id, instruction: text, cliId, presetId: pipe.presetId, promptId: pipe.promptId, language: outputLang }) });
      const body = (await r.json().catch(() => ({}))) as { text?: string; keywords?: string[]; warning?: string | null; error?: string };
      setProposal(r.ok && body.text ? { kind: "ready", text: body.text, keywords: body.keywords ?? [], warning: body.warning ?? null } : { kind: "failed", error: body.error ?? "The rewrite failed." });
    } catch {
      setProposal({ kind: "failed", error: "The rewrite failed. Is the dashboard still running?" });
    }
  };
  return (
    <div className="mt-2 rounded-md border border-brand/30 bg-brand-soft/40 p-2.5" data-testid="rewrite-panel">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (instruction.trim()) run(instruction.trim());
        }}
      >
        <input
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          maxLength={300}
          placeholder="How should this bullet change?"
          aria-label="Rewrite instruction"
          className="min-w-0 flex-1 rounded-md border border-border bg-background px-2 py-1 text-sm text-foreground focus:border-brand focus:outline-none"
        />
        <button type="submit" disabled={proposal.kind === "running" || !instruction.trim()} className="inline-flex items-center gap-1 rounded-md bg-brand px-3 py-1 text-xs font-medium text-brand-foreground disabled:opacity-50">
          {proposal.kind === "running" ? <Loader2 className="size-3.5 animate-spin" /> : <Target className="size-3.5" />} Rewrite
        </button>
      </form>
      <div className="mt-1.5 flex flex-wrap gap-1">
        {QUICK.map((q) => (
          <button key={q} type="button" disabled={proposal.kind === "running"} onClick={() => { setInstruction(q); run(q); }} className="rounded-md border border-border bg-background px-2 py-0.5 text-[11px] text-muted hover:border-brand/40 hover:text-brand-text disabled:opacity-50">
            {q}
          </button>
        ))}
      </div>
      {proposal.kind === "running" && <p className="mt-2 text-xs text-muted">Your AI CLI is drafting a rewrite. This uses tokens and can take a minute.</p>}
      {proposal.kind === "failed" && <p role="alert" className="mt-2 text-xs text-destructive">{proposal.error}</p>}
      {proposal.kind === "ready" && (
        <div className="mt-2 rounded-md border border-border bg-background p-2 text-sm">
          <p className="leading-relaxed text-foreground" aria-label="Suggested rewrite">
            <Diff before={current} after={proposal.text} />
          </p>
          {proposal.warning && <p role="status" className="mt-1.5 text-xs text-warning">{proposal.warning}. It could read or change files while drafting this.</p>}
          <div className="mt-1.5 flex gap-2">
            <button onClick={() => onUse(proposal.text, proposal.keywords)} className="rounded-md bg-brand px-3 py-0.5 text-xs font-medium text-brand-foreground">Accept</button>
            <button onClick={() => setProposal({ kind: "idle" })} className="rounded-md px-3 py-0.5 text-xs text-muted hover:text-foreground">Reject</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Diff({ before, after }: { before: string; after: string }) {
  return (
    <>
      {wordDiff(before, after).map((part, k) =>
        part.op === "same" ? (
          <span key={k}>{part.text}</span>
        ) : part.op === "del" ? (
          <del key={k} className="rounded bg-destructive-soft text-destructive decoration-red-400/70">{part.text}</del>
        ) : (
          <ins key={k} className="rounded bg-success-soft text-success no-underline">{part.text}</ins>
        ),
      )}
    </>
  );
}
