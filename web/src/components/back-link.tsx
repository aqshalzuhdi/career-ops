"use client";

import type { MouseEvent, ReactNode } from "react";
import Link from "next/link";
import { previousMatchIndex } from "@/lib/history-back.mjs";

export function BackLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  function onClick(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!("navigation" in window)) return;
    const current = window.navigation.currentEntry;
    if (!current) return;
    const match = previousMatchIndex(href, location.href, current.index, window.navigation.entries());
    if (match < 0) return;
    event.preventDefault();

    window.history.go(match - current.index);
  }

  return (
    <Link href={href} className={className} onClick={onClick}>
      {children}
    </Link>
  );
}
