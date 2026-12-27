"use client";

import { formatDateTimeDisplay } from "@/lib/datetime-format";
import { useState } from "react";
import { Check, Copy, Download, ExternalLink, FileText, X } from "@/components/icons";
import { pdfDownloadHref, pdfRevealHref } from "@/lib/cv-pdf-query.mjs";

type HeadlessFileInfo = {
  mode: "headless";
  fileName: string;
  relativePath: string;
  folder: string;
  sizeBytes: number | null;
  updatedAt: string | null;
};

function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return "-";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function CvPdfFileActions({ viewHref, className }: { viewHref: string; className: string }) {
  const [error, setError] = useState("");
  const [fileInfo, setFileInfo] = useState<HeadlessFileInfo | null>(null);
  const [copied, setCopied] = useState(false);

  async function reveal() {
    setError("");
    try {
      const res = await fetch(pdfRevealHref(viewHref), { method: "POST" });
      if (!res.ok) {
        const text = (await res.text()).trim();
        setError(text || "Could not reveal the file.");
        return;
      }
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (ct.includes("application/json")) {
        const data = (await res.json()) as HeadlessFileInfo;
        if (data?.mode === "headless" && data.relativePath) {
          setFileInfo(data);
        }
      }
    } catch {
      setError("Could not reveal the file.");
    }
  }

  async function copyPath() {
    if (!fileInfo) return;
    try {
      await navigator.clipboard.writeText(fileInfo.relativePath);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  }

  return (
    <>
      <a href={pdfDownloadHref(viewHref)} className={className}>
        Download PDF
      </a>
      <button type="button" className={className} title="Reveal the file" onClick={reveal}>
        Show in Finder
      </button>
      {error ? (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      ) : null}

      {fileInfo ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Informasi File PDF"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setFileInfo(null);
          }}
        >
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-md border border-border bg-surface shadow-lg">
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
              <div className="flex min-w-0 items-center gap-2">
                <FileText className="size-4 shrink-0 text-muted" />
                <h3 className="truncate text-sm font-medium text-foreground">{fileInfo.fileName}</h3>
              </div>
              <button
                type="button"
                onClick={() => setFileInfo(null)}
                aria-label="Tutup"
                className="rounded p-1 text-muted transition-colors hover:bg-background hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2 border-b border-border bg-background/60 px-4 py-3 text-xs sm:grid-cols-2">
              <div className="min-w-0 sm:col-span-2">
                <span className="text-muted">Path relatif: </span>
                <code className="break-all font-mono text-foreground">{fileInfo.relativePath}</code>
              </div>
              <div>
                <span className="text-muted">Ukuran: </span>
                <span className="tabular-nums text-foreground">{formatBytes(fileInfo.sizeBytes)}</span>
              </div>
              <div>
                <span className="text-muted">Diperbarui: </span>
                <span className="tabular-nums text-foreground">
                  {formatDateTimeDisplay(fileInfo.updatedAt, { showTzLabel: true })}
                </span>
              </div>
            </div>

            <div className="min-h-[320px] flex-1 bg-background p-2">
              <iframe
                src={viewHref}
                title={fileInfo.fileName}
                className="h-[52vh] w-full rounded border border-border bg-white"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-3">
              <button
                type="button"
                onClick={copyPath}
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-background"
              >
                {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                {copied ? "Copied" : "Copy path"}
              </button>
              <a
                href={viewHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-background"
              >
                <ExternalLink className="size-3.5" />
                Open PDF
              </a>
              <a
                href={pdfDownloadHref(viewHref)}
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-foreground px-3 py-1.5 text-xs font-medium text-background transition-opacity hover:opacity-90"
              >
                <Download className="size-3.5" />
                Download PDF
              </a>
              <button
                type="button"
                onClick={() => setFileInfo(null)}
                className="rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-muted transition-colors hover:text-foreground"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
