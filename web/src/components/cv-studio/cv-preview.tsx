"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { contentHeightPx, frameHeightAfterProbe, frameHeightPx } from "@/lib/cv-studio/page-estimate.mjs";
import { previewHtml } from "@/lib/cv-studio/preview-html.mjs";

type PaperSpec = { label: "A4" | "Letter"; width: number; height: number };
type Margins = { top: number; right: number; bottom: number; left: number };

const PAPER_A4: PaperSpec = { label: "A4", width: 794, height: 1123 };
const PAPER_LETTER: PaperSpec = { label: "Letter", width: 816, height: 1056 };
const DEFAULT_MARGIN_PX = 57.6; // 0.6in @ 96dpi
const DEFAULT_MARGINS: Margins = { top: DEFAULT_MARGIN_PX, right: DEFAULT_MARGIN_PX, bottom: DEFAULT_MARGIN_PX, left: DEFAULT_MARGIN_PX };
const DESK_PAD_X = 24;

function detectPaper(html: string): PaperSpec {
  return /size:\s*a4|210mm/i.test(html) ? PAPER_A4 : PAPER_LETTER;
}

function readTemplateMargins(doc: Document): Margins {
  try {
    const view = doc.defaultView;
    if (!view || typeof view.getComputedStyle !== "function") return DEFAULT_MARGINS;
    const probe = doc.createElement("div");
    probe.style.cssText = "position:absolute;visibility:hidden;pointer-events:none;padding:var(--page-margin, 0.6in);";
    doc.documentElement.appendChild(probe);
    const cs = view.getComputedStyle(probe);
    const m: Margins = {
      top: parseFloat(cs.paddingTop) || DEFAULT_MARGIN_PX,
      right: parseFloat(cs.paddingRight) || DEFAULT_MARGIN_PX,
      bottom: parseFloat(cs.paddingBottom) || DEFAULT_MARGIN_PX,
      left: parseFloat(cs.paddingLeft) || DEFAULT_MARGIN_PX,
    };
    probe.remove();
    return m;
  } catch {
    return DEFAULT_MARGINS;
  }
}

export function CvPreview({ html, onPages }: { html: string; onPages?: (pages: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const paper = useMemo(() => detectPaper(html), [html]);
  const [scale, setScale] = useState(0.65);
  const [margins, setMargins] = useState<Margins>(DEFAULT_MARGINS);
  const [contentPx, setContentPx] = useState(0);
  const [framePx, setFramePx] = useState(0);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const available = Math.max(200, e.contentRect.width - DESK_PAD_X);
      setScale(Math.min(1, available / paper.width));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [paper.width]);

  const printableW = Math.max(200, Math.round(paper.width - margins.left - margins.right));
  const printableH = Math.max(200, Math.round(paper.height - margins.top - margins.bottom));

  const measure = () => {
    const frameEl = frame.current;
    const doc = frameEl?.contentDocument;
    if (!frameEl || !doc) return;

    const detected = readTemplateMargins(doc);
    setMargins((prev) =>
      prev.top === detected.top && prev.right === detected.right && prev.bottom === detected.bottom && prev.left === detected.left
        ? prev
        : detected,
    );
    const curPrintableH = Math.max(200, Math.round(paper.height - detected.top - detected.bottom));

    frameEl.style.height = `${curPrintableH}px`;
    const content = contentHeightPx(doc);
    const nextFrame = frameHeightPx(doc);

    frameEl.style.height = `${frameHeightAfterProbe(nextFrame, frameHeight)}px`;
    if (content > 0) setContentPx(content);
    if (nextFrame > 0) setFramePx(nextFrame);
  };

  const srcDoc = useMemo(() => previewHtml(html), [html]);
  const frameHeight = framePx > 0 ? framePx : printableH;
  const pages = contentPx > 0 ? Math.max(1, Math.ceil(contentPx / printableH)) : 1;
  const pageIndices = Array.from({ length: pages }, (_, i) => i);

  useEffect(() => {
    if (contentPx > 0) onPages?.(pages);
  }, [contentPx, pages, onPages]);

  const scaledPaperW = paper.width * scale;
  const scaledPaperH = paper.height * scale;
  const scaledClipW = printableW * scale;
  const scaledClipH = printableH * scale;
  const scaledLeft = margins.left * scale;
  const scaledTop = margins.top * scale;

  return (
    <section aria-label="Live preview" className="rounded-md border border-border bg-surface p-3">
      <div className="mb-2 flex items-center justify-between px-1 text-xs text-muted">
        <span>Live preview</span>
        <span>{pages} page{pages === 1 ? "" : "s"} (estimate)</span>
      </div>
      <div ref={box} className="max-h-[82vh] overflow-auto rounded-md border border-border/60 bg-bg/90 px-3 py-4">
        <div className="flex flex-col items-center gap-4">
          {pageIndices.map((pageIdx) => {
            const isFirst = pageIdx === 0;
            const offsetY = pageIdx * printableH;
            return (
              <div
                key={pageIdx}
                data-preview-page={pageIdx + 1}
                data-paper-format={paper.label}
                className="relative shrink-0 overflow-hidden bg-white shadow-[0_1px_4px_rgba(0,0,0,0.12),0_0_0_1px_rgba(0,0,0,0.06)]"
                style={{ width: scaledPaperW, height: scaledPaperH }}
              >
                <div
                  className="absolute overflow-hidden"
                  style={{ left: scaledLeft, top: scaledTop, width: scaledClipW, height: scaledClipH }}
                >
                  <iframe
                    ref={isFirst ? frame : undefined}
                    title={isFirst ? "Tailored CV preview" : `Tailored CV preview page ${pageIdx + 1}`}
                    aria-hidden={isFirst ? undefined : true}
                    tabIndex={isFirst ? undefined : -1}
                    srcDoc={srcDoc}
                    onLoad={isFirst ? measure : undefined}
                    sandbox="allow-same-origin"
                    style={{
                      width: printableW,
                      height: Math.max(frameHeight, pages * printableH),
                      transform: `scale(${scale}) translateY(-${offsetY}px)`,
                      transformOrigin: "top left",
                      border: 0,
                      pointerEvents: isFirst ? "auto" : "none",
                    }}
                  />
                </div>
                {pages > 1 && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-2 right-3 select-none text-[10px] font-medium text-neutral-400"
                  >
                    {pageIdx + 1} / {pages}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
