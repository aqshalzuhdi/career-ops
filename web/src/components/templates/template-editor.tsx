"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Eye, Loader2, Maximize2, RefreshCw, X } from "lucide-react";

type Props = {
  kind: "cv" | "cover";
  name: string;
  title: string;
  onClose: () => void;
  onSaved: () => void;
};

export function TemplateEditor({ kind, name, title, onClose, onSaved }: Props) {
  const fieldId = useId();
  const [text, setText] = useState<string | null>(null);
  const [version, setVersion] = useState("");
  const [saved, setSaved] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const previewSeqRef = useRef(0);

  const renderPreview = useCallback(
    async (draftText: string) => {
      if (!draftText.trim()) return;
      const seq = ++previewSeqRef.current;
      setPreviewBusy(true);
      setPreviewError(null);
      try {
        const res = await fetch("/api/templates/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind, text: draftText }),
        });
        const j = await res.json().catch(() => ({}));
        if (seq !== previewSeqRef.current) return;
        if (!res.ok) {
          setPreviewError(typeof j.error === "string" ? j.error : "Could not render preview.");
        } else if (typeof j.html === "string") {
          setPreviewHtml(j.html);
        }
      } catch {
        if (seq === previewSeqRef.current) {
          setPreviewError("Could not render preview.");
        }
      }
      if (seq === previewSeqRef.current) setPreviewBusy(false);
    },
    [kind],
  );

  useEffect(() => {
    let live = true;
    fetch(`/api/templates/file?kind=${kind}&name=${encodeURIComponent(name)}`)
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(typeof j.error === "string" ? j.error : "Could not open the template.");
        return j as { text: string; version: string };
      })
      .then((j) => {
        if (!live) return;
        setText(j.text);
        setSaved(j.text);
        setVersion(j.version);
      })
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [kind, name]);

  useEffect(() => {
    if (text === null) return;
    const timer = setTimeout(() => {
      void renderPreview(text);
    }, 600);
    return () => clearTimeout(timer);
  }, [text, renderPreview]);

  const save = async () => {
    if (text === null) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/templates/file", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, name, text, version }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) setError(typeof j.error === "string" ? j.error : "Could not save.");
      else {
        setVersion(j.version);
        setSaved(text);
        onSaved();
      }
    } catch {
      setError("Could not save.");
    }
    setBusy(false);
  };

  const dirty = text !== null && text !== saved;
  const loaded = text !== null;
  const areaRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (loaded) areaRef.current?.focus();
  }, [loaded]);

  return (
    <section aria-label={`Edit ${title}`} className="mt-4 rounded-md border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={fieldId} className="text-sm font-medium">
          {title} (HTML)
        </label>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={text === null || previewBusy}
            onClick={() => text !== null && void renderPreview(text)}
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs hover:bg-surface-hover disabled:opacity-60"
          >
            <RefreshCw className={`size-3 ${previewBusy ? "animate-spin" : ""}`} />
            Refresh preview
          </button>
          <button
            type="button"
            disabled={!previewHtml}
            onClick={() => setExpanded(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs hover:bg-surface-hover disabled:opacity-60"
          >
            <Maximize2 className="size-3" />
            Expand
          </button>
        </div>
      </div>

      {text === null && !error ? (
        <Loader2 className="mt-3 size-4 animate-spin text-muted" aria-label="Opening template" />
      ) : (
        <div className="mt-3 grid gap-4 lg:grid-cols-2">
          <div>
            <textarea
              ref={areaRef}
              id={fieldId}
              value={text ?? ""}
              onChange={(e) => setText(e.target.value)}
              spellCheck={false}
              disabled={text === null}
              className="h-[460px] w-full rounded-md border border-border bg-transparent p-2.5 font-mono text-xs leading-relaxed"
            />
          </div>
          <div className="flex h-[460px] flex-col rounded-md border border-border bg-background overflow-hidden">
            <div className="flex items-center justify-between border-b border-border bg-surface px-3 py-1.5 text-xs text-muted">
              <span className="inline-flex items-center gap-1.5">
                <Eye className="size-3.5" />
                Live preview (unsaved draft)
              </span>
              {previewBusy && <Loader2 className="size-3.5 animate-spin" />}
            </div>
            {previewError ? (
              <div role="alert" className="p-3 text-xs text-destructive whitespace-pre-wrap overflow-auto">
                {previewError}
              </div>
            ) : previewHtml ? (
              <iframe
                title={`${title} live preview`}
                sandbox=""
                srcDoc={previewHtml}
                className="h-full w-full flex-1 bg-white"
              />
            ) : (
              <div className="flex flex-1 items-center justify-center text-xs text-muted">
                Rendering preview…
              </div>
            )}
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-2 whitespace-pre-wrap text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="mt-3 flex items-center gap-3">
        <button
          type="button"
          disabled={busy || !dirty}
          onClick={() => void save()}
          className="rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-surface-hover disabled:opacity-60"
        >
          {busy ? "Saving…" : "Save"}
        </button>
        <button type="button" disabled={busy} onClick={onClose} className="text-xs underline disabled:opacity-60">
          {dirty ? "Discard and close" : "Close"}
        </button>
        {dirty && <span className="text-xs text-muted">Unsaved changes</span>}
      </div>

      {expanded && previewHtml && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${title} preview`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="flex h-[90vh] w-full max-w-4xl flex-col rounded-md border border-border bg-surface shadow-lg overflow-hidden">
            <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
              <span className="text-sm font-medium">{title} — Rendered Preview</span>
              <button
                type="button"
                onClick={() => setExpanded(false)}
                className="rounded-md p-1 text-muted hover:bg-surface-hover hover:text-foreground"
                aria-label="Close preview"
              >
                <X className="size-4" />
              </button>
            </div>
            <iframe
              title={`${title} full preview`}
              sandbox=""
              srcDoc={previewHtml}
              className="h-full w-full flex-1 bg-white"
            />
          </div>
        </div>
      )}
    </section>
  );
}
