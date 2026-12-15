"use client";

import { useEffect, useState } from "react";
import { ArrowUp } from "lucide-react";
import { cn } from "@/lib/cn";
import { useT } from "@/components/i18n-provider";
import { shouldShowBackToTop, scrollBehaviorFor } from "@/lib/scroll-to-top.mjs";

export function BackToTop() {
  const t = useT();
  const [visible, setVisible] = useState(false);
  const [assistantHidden, setAssistantHidden] = useState(false);

  useEffect(() => {
    const onScroll = () => setVisible(shouldShowBackToTop(window.scrollY));
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    try {
      setAssistantHidden(localStorage.getItem("career-ops:assistant-hidden") === "1");
    } catch {
    }
    const onVis = (e: Event) => {
      const detail = (e as CustomEvent<{ hidden?: boolean }>).detail;
      if (typeof detail?.hidden === "boolean") setAssistantHidden(detail.hidden);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === "career-ops:assistant-hidden") {
        setAssistantHidden(e.newValue === "1");
      }
    };
    window.addEventListener("career-ops:assistant-visibility", onVis);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("career-ops:assistant-visibility", onVis);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const toTop = () => {
    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: scrollBehaviorFor(prefersReducedMotion) });
  };

  return (
    <button
      type="button"
      onClick={toTop}
      aria-label={t("Back to top")}
      aria-hidden={!visible}
      tabIndex={visible ? 0 : -1}
      className={cn(
        "fixed bottom-4 z-40 flex size-9 items-center justify-center rounded-md",
        assistantHidden ? "right-4" : "right-[9.5rem]",
        "border border-border bg-surface/90 text-muted shadow-sm backdrop-blur-sm",
        "transition-[opacity,transform,color,background-color,right] duration-200",
        "hover:bg-surface-hover hover:text-foreground",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50",
        visible ? "opacity-100 translate-y-0" : "pointer-events-none translate-y-2 opacity-0",
      )}
    >
      <ArrowUp className="size-4" aria-hidden />
    </button>
  );
}
