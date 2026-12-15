"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Loader2, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { TemplateEditor } from "@/components/templates/template-editor";
import { editLocks, editingAfterReload, latestOnly, loadFailureView, pendingAfterReload, settleChoice } from "@/lib/templates-state.mjs";

type Template = { name: string; displayName: string; layer: "user" | "system"; isDefault: boolean };
type Pending = { name: string; mode: "duplicate" | "rename" | "delete" };

const NAME_HINT = "Lowercase letters and digits, joined by single hyphens.";

const PAGE_WIDTH = 816;
const PAGE_HEIGHT = 1056;
const THUMB_WIDTH = 200;

const COPY = {
  cv: { id: "cv-templates-heading", title: "CV templates", note: "Previews use a made-up resume, not yours. The default is used for new CVs." },
  cover: { id: "cover-templates-heading", title: "Cover letter templates", note: "Previews use a made-up letter, not yours. The default is used for new cover letters." },
} as const;

export function TemplatesSection({ kind = "cv" }: { kind?: "cv" | "cover" }) {
  const copy = COPY[kind];
  const [templates, setTemplates] = useState<Template[] | null>(null);

  const [loadError, setLoadError] = useState<false | "replace" | "alongside">(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<{ name: string; title: string; html: string | null; error: string | null } | null>(null);

  const [rev, setRev] = useState(0);

  const guardRef = useRef(latestOnly());

  const hasListRef = useRef(false);

  const returnFocus = useRef<HTMLElement | null>(null);

  const load = useCallback((listIsCurrent = false) => {
    setLoadError(false);
    const current = guardRef.current();
    fetch(`/api/templates?kind=${kind}`)
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      })
      .then((d) => {
        if (!current()) return;
        const list: Template[] = Array.isArray(d?.templates) ? d.templates : [];
        setTemplates(list);
        hasListRef.current = true;
        setPending((p) => pendingAfterReload(p, list));
        setEditing((e) => editingAfterReload(e, list));
      })
      .catch(() => {
        if (current()) setLoadError(loadFailureView(listIsCurrent, hasListRef.current));
      });
  }, [kind]);
  useEffect(() => {
    const guard = guardRef.current;
    load();
    return () => guard.stop();
  }, [load]);

  const choose = async (name: string) => {
    setBusy(name);
    setError(null);
    await settleChoice(
      async () => {
        const res = await fetch("/api/templates/default", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, kind }),
        });
        const j = await res.json().catch(() => ({}));
        return { ok: res.ok, error: typeof j.error === "string" ? j.error : undefined };
      },
      {
        applied: () => setTemplates((prev) => prev && prev.map((t) => ({ ...t, isDefault: t.name === name }))),

        reload: () => load(true),
        failed: setError,
      },
    );
    setBusy(null);
  };

  const manage = async () => {
    if (!pending) return;
    setBusy(pending.name);
    setError(null);
    const body =
      pending.mode === "duplicate" ? { kind, from: pending.name, name: draft.trim() }
      : pending.mode === "rename" ? { kind, name: pending.name, to: draft.trim() }
      : { kind, name: pending.name };
    try {
      const res = await fetch(`/api/templates/${pending.mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) setError(typeof j.error === "string" ? j.error : "Could not save.");
      else {
        setPending(null);
        setDraft("");
      }
      if (res.ok || res.status === 409) load();
    } catch {
      setError("Could not save.");
    }
    setBusy(null);
  };

  const openPreview = async (name: string, title: string) => {
    setPreviewDoc({ name, title, html: null, error: null });
    try {
      const r = await fetch(`/api/templates/preview?kind=${kind}&name=${encodeURIComponent(name)}`);
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        setPreviewDoc({ name, title, html: null, error: typeof j.error === "string" ? j.error : "Could not render preview." });
        return;
      }
      setPreviewDoc({ name, title, html: await r.text(), error: null });
    } catch {
      setPreviewDoc({ name, title, html: null, error: "Could not render preview." });
    }
  };

  const ask = (name: string, mode: Pending["mode"]) => {
    setError(null);
    setPending({ name, mode });
    setDraft("");
  };

  return (
    <section aria-labelledby={copy.id} className="mt-8">
      <h2 id={copy.id} className="text-base font-semibold">
        {copy.title}
      </h2>
      <p className="mt-1 text-sm text-muted">{copy.note}</p>
      <p id={`${copy.id}-hint`} className="sr-only">
        {NAME_HINT}
      </p>

      {loadError === "replace" ? (
        <p role="alert" className="mt-3 text-sm text-destructive">
          Could not load the templates.{" "}
          <button type="button" className="underline" onClick={() => load(false)}>
            Retry
          </button>
        </p>
      ) : templates === null ? (
        <Loader2 className="mt-3 size-4 animate-spin text-muted" aria-label="Loading templates" />
      ) : (
        <ul className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-4">
          {templates.map((t) => (
            <li key={t.name} className="rounded-md border border-border bg-surface p-3">
              <button type="button" onClick={() => void openPreview(t.name, t.displayName)} className="block w-full text-left cursor-pointer" title="Click to preview rendered document">
                <Thumb key={`${t.name}-${rev}`} kind={kind} name={t.name} title={`${t.displayName} preview`} />
              </button>
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="truncate text-sm font-medium">{t.displayName}</span>
                {t.isDefault ? (
                  <span className="inline-flex items-center gap-1 text-xs text-muted">
                    <Check className="size-3" aria-hidden /> Default
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => choose(t.name)}
                    className={cn("rounded-md border border-border px-2 py-1 text-xs hover:bg-surface", busy !== null && "opacity-60")}
                  >
                    {busy === t.name ? "Saving…" : "Make default"}
                  </button>
                )}
              </div>
              {pending?.name === t.name ? (
                <form
                  className="mt-2 space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void manage();
                  }}
                >
                  {pending.mode === "delete" ? (
                    <p className="text-xs">Delete {t.displayName}? This removes its file.</p>
                  ) : (
                    <input
                      autoFocus
                      disabled={busy !== null}
                      aria-label={pending.mode === "rename" ? "New name" : "Name for the copy"}
                      aria-describedby={`${copy.id}-hint`}
                      value={draft}
                      onChange={(e) => {
                        setDraft(e.target.value);
                        setError(null);
                      }}
                      placeholder={pending.mode === "rename" ? "new-name" : "copy-name"}
                      className="w-full rounded-md border border-border bg-transparent px-2 py-1 text-xs"
                    />
                  )}
                  <div className="flex gap-2">
                    <button type="submit" disabled={busy !== null} className="rounded-md border border-border px-2 py-1 text-xs hover:bg-surface">
                      {busy === t.name ? "Working…" : pending.mode === "delete" ? "Delete" : pending.mode === "rename" ? "Rename" : "Duplicate"}
                    </button>
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => {
                        setPending(null);
                        setError(null);
                      }}
                      className="rounded-md px-2 py-1 text-xs underline disabled:opacity-60"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <div className="mt-2 flex flex-wrap gap-3 text-xs">
                  <button type="button" onClick={() => void openPreview(t.name, t.displayName)} className="rounded border border-border px-2 py-0.5 hover:bg-surface-hover">
                    Preview
                  </button>
                  <button type="button" disabled={busy !== null} onClick={() => ask(t.name, "duplicate")} className="underline">
                    Duplicate
                  </button>
                  {t.layer === "user" && (
                    <>
                      <button type="button" disabled={busy !== null || editLocks(editing, t.name).edit} title={editLocks(editing, t.name).edit ? "Close the open editor first" : undefined} onClick={(e) => {
                          returnFocus.current = e.currentTarget;
                          setEditing(t.name);
                        }} className="underline">
                        Edit
                      </button>
                      <button type="button" disabled={busy !== null || editLocks(editing, t.name).rename} title={editLocks(editing, t.name).rename ? "Close the editor first" : undefined} onClick={() => ask(t.name, "rename")} className="underline">
                        Rename
                      </button>
                      <button type="button" disabled={busy !== null || t.isDefault || editLocks(editing, t.name).remove} title={t.isDefault ? "Make another template the default first" : editLocks(editing, t.name).remove ? "Close the editor first" : undefined} onClick={() => ask(t.name, "delete")} className="underline">
                        Delete
                      </button>
                    </>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {loadError === "alongside" && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          Could not refresh the templates; the list above may be out of date.{" "}
          <button type="button" className="underline" onClick={() => load(true)}>
            Retry
          </button>
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      )}
      {editing && templates?.some((t) => t.name === editing) && (
        <TemplateEditor
          key={editing}
          kind={kind}
          name={editing}
          title={templates.find((t) => t.name === editing)?.displayName ?? editing}
          onClose={() => {
            setEditing(null);
            returnFocus.current?.focus();
            returnFocus.current = null;
          }}
          onSaved={() => setRev((n) => n + 1)}
        />
      )}
      {previewDoc && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${previewDoc.title} preview`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="flex h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-md border border-border bg-surface shadow-lg">
            <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
              <span className="text-sm font-medium">{previewDoc.title} - Rendered Preview</span>
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                className="rounded-md p-1 text-muted hover:bg-surface-hover hover:text-foreground"
                aria-label="Close preview"
              >
                <X className="size-4" />
              </button>
            </div>
            {previewDoc.error ? (
              <div role="alert" className="p-4 text-sm text-destructive">{previewDoc.error}</div>
            ) : previewDoc.html ? (
              <iframe
                title={`${previewDoc.title} rendered preview`}
                sandbox=""
                srcDoc={previewDoc.html}
                className="h-full w-full flex-1 bg-white"
              />
            ) : (
              <div className="flex flex-1 items-center justify-center gap-2 text-sm text-muted">
                <Loader2 className="size-4 animate-spin" /> Rendering preview…
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function Thumb({ kind, name, title }: { kind: "cv" | "cover"; name: string; title: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [html, setHtml] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e?.isIntersecting && setVisible(true), { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let live = true;
    fetch(`/api/templates/preview?kind=${kind}&name=${encodeURIComponent(name)}`)
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.text();
      })
      .then((h) => live && setHtml(h))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [visible, kind, name]);

  return (
    <div
      ref={box}
      className="relative overflow-hidden rounded-md bg-white"
      style={{ width: THUMB_WIDTH, height: (PAGE_HEIGHT * THUMB_WIDTH) / PAGE_WIDTH }}
    >
      {failed && <p className="p-3 text-xs text-muted">Preview unavailable.</p>}
      {html !== null && (
        <iframe
          title={title}
          srcDoc={html}
          sandbox=""
          tabIndex={-1}
          style={{
            width: PAGE_WIDTH,
            height: PAGE_HEIGHT,
            border: 0,
            transform: `scale(${THUMB_WIDTH / PAGE_WIDTH})`,
            transformOrigin: "top left",
            pointerEvents: "none",
          }}
        />
      )}
    </div>
  );
}
