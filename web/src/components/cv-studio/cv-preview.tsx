"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { contentHeightPx, frameHeightAfterProbe, frameHeightPx, PREVIEW_PAGE_PX, previewPageCount } from "@/lib/cv-studio/page-estimate.mjs";
import { previewHtml } from "@/lib/cv-studio/preview-html.mjs";

const PAGE_WIDTH = 816;
const PAGE_GUTTER_X = 24;

export function CvPreview({ html, onPages }: { html: string; onPages?: (pages: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [scale, setScale] = useState(0.7);
  const [contentPx, setContentPx] = useState(0);
  const [framePx, setFramePx] = useState(0);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const available = Math.max(200, e.contentRect.width - PAGE_GUTTER_X * 2);
      setScale(Math.min(1, available / PAGE_WIDTH));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const measure = () => {
    const frameEl = frame.current;
    const doc = frameEl?.contentDocument;
    if (!frameEl || !doc) return;

    frameEl.style.height = `${PREVIEW_PAGE_PX}px`;
    const content = contentHeightPx(doc);
    const nextFrame = frameHeightPx(doc);

    frameEl.style.height = `${frameHeightAfterProbe(nextFrame, frameHeight)}px`;
    if (content > 0) setContentPx(content);
    if (nextFrame > 0) setFramePx(nextFrame);
  };

  const srcDoc = useMemo(() => previewHtml(html), [html]);
  const frameHeight = framePx > 0 ? framePx : PREVIEW_PAGE_PX;
  const pages = previewPageCount(contentPx);
  const sheetHeight = pages > 1 ? Math.max(frameHeight, pages * PREVIEW_PAGE_PX) : frameHeight;
  const scaledWidth = PAGE_WIDTH * scale;
  const scaledHeight = sheetHeight * scale;
  const pageBreaks = Array.from({ length: Math.max(0, pages - 1) }, (_, idx) => idx + 1);

  useEffect(() => {
    if (contentPx > 0) onPages?.(pages);
  }, [contentPx, pages, onPages]);

  return (
    <section aria-label="Live preview" className="rounded-md border border-border bg-surface p-3">
      <div className="mb-2 flex items-center justify-between px-1 text-xs text-muted">
        <span>Live preview</span>
        <span>{pages} page{pages === 1 ? "" : "s"} (estimate)</span>
      </div>
      <div ref={box} className="max-h-[80vh] overflow-auto rounded-md border border-border/70 bg-bg/80 p-4 sm:p-5">
        <div
          className="relative mx-auto overflow-hidden rounded-sm border border-border/80 bg-white shadow-sm"
          style={{ width: scaledWidth, height: scaledHeight }}
        >
          <iframe
            ref={frame}
            title="Tailored CV preview"
            srcDoc={srcDoc}
            onLoad={measure}
            sandbox="allow-same-origin"
            style={{ width: PAGE_WIDTH, height: sheetHeight, transform: `scale(${scale})`, transformOrigin: "top left", border: 0 }}
          />
          {pageBreaks.map((pageNum) => (
            <div
              key={pageNum}
              aria-hidden="true"
              data-page-break={pageNum + 1}
              className="pointer-events-none absolute inset-x-0 z-10 flex -translate-y-1/2 items-center"
              style={{ top: pageNum * PREVIEW_PAGE_PX * scale }}
            >
              <div className="w-full border-t border-dashed border-amber-500/80" />
              <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap rounded border border-border bg-surface px-2 py-0.5 text-[10px] font-medium text-muted shadow-xs">
                Page {pageNum + 1} break
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
