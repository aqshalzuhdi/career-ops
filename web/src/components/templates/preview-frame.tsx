"use client";

import { useEffect, useRef, useState } from "react";

const BASE_WIDTH = 860;

export function PreviewFrame({ html, title }: { html: string; title: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: BASE_WIDTH, h: 600 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ w: rect.width, h: rect.height });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const scale = Math.min(1, size.w / BASE_WIDTH);
  const frameWidth = Math.round(size.w / scale);
  const frameHeight = Math.round(size.h / scale);

  return (
    <div ref={containerRef} className="relative h-full w-full flex-1 overflow-hidden bg-surface-hover">
      <iframe
        title={title}
        sandbox=""
        srcDoc={html}
        style={{
          width: frameWidth,
          height: frameHeight,
          transform: `scale(${scale})`,
          transformOrigin: "top left",
        }}
        className="border-0 bg-surface-hover"
      />
    </div>
  );
}
