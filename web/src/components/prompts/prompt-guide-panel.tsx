"use client";

import { useEffect, useMemo, useState } from "react";
import { BookOpen, Loader2, X } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MarkdownLite } from "@/components/prompts/markdown-lite";
import {
  DEFAULT_PROMPT_GUIDE_ITEMS,
  type PromptGuideItem,
} from "@/lib/prompt-guide-defaults";

const TAB_ORDER = ["tutorial", "preset", "konsep", "api"];

export function PromptGuidePanel({ onClose }: { onClose: () => void }) {
  const [items, setItems] = useState<PromptGuideItem[]>(DEFAULT_PROMPT_GUIDE_ITEMS);
  const [source, setSource] = useState<"loading" | "mysql" | "fallback">("loading");
  const [activeTab, setActiveTab] = useState<string>("tutorial");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/prompts/guide")
      .then(async (res) => {
        if (!res.ok) throw new Error("fetch failed");
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        if (Array.isArray(data.items) && data.items.length > 0) {
          setItems(data.items as PromptGuideItem[]);
          setSource(data.source === "mysql" ? "mysql" : "fallback");
        } else {
          setItems(DEFAULT_PROMPT_GUIDE_ITEMS);
          setSource("fallback");
        }
      })
      .catch(() => {
        if (cancelled) return;
        setItems(DEFAULT_PROMPT_GUIDE_ITEMS);
        setSource("fallback");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const tabs = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of items) {
      if (!map.has(item.tabKey)) {
        map.set(item.tabKey, item.tabLabel || item.tabKey);
      }
    }
    return Array.from(map.entries())
      .map(([key, label]) => ({ key, label }))
      .sort((a, b) => {
        const ia = TAB_ORDER.indexOf(a.key);
        const ib = TAB_ORDER.indexOf(b.key);
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return a.label.localeCompare(b.label);
      });
  }, [items]);

  const currentTab = tabs.some((t) => t.key === activeTab) ? activeTab : tabs[0]?.key || "tutorial";
  const tabItems = useMemo(
    () => items.filter((it) => it.tabKey === currentTab).sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id)),
    [items, currentTab],
  );
  const cardItems = tabItems.filter((it) => it.itemType === "card");
  const tableRows = tabItems.filter((it) => it.itemType === "table_row");

  return (
    <div className="space-y-4 rounded-md border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <BookOpen className="size-4 text-foreground" />
          <h2 className="text-sm font-semibold text-foreground">Panduan Penggunaan Prompt &amp; AI Pipeline</h2>
          <Badge variant="outline">How-to-Use</Badge>
          {source === "loading" && <Loader2 className="size-3.5 animate-spin text-faint" />}
          {source === "fallback" && <Badge tone="muted" className="text-[10px]">Default Offline</Badge>}
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          <X className="size-3.5" /> Tutup Panduan
        </Button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setActiveTab(t.key)}
            className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              currentTab === t.key
                ? "bg-foreground text-background"
                : "border border-border bg-bg text-muted hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {cardItems.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2">
          {cardItems.map((it) => (
            <div key={it.id} className="space-y-1.5 rounded border border-border bg-bg p-3">
              <div className="text-xs font-semibold text-foreground">{it.title}</div>
              <MarkdownLite content={it.contentMd} />
            </div>
          ))}
        </div>
      )}

      {tableRows.length > 0 && (
        <div className="overflow-x-auto rounded border border-border">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-bg text-[11px] uppercase text-faint">
              <tr>
                <th className="px-3 py-2">Nama Preset</th>
                <th className="px-3 py-2">Temp</th>
                <th className="px-3 py-2">Humanize</th>
                <th className="px-3 py-2">Karakteristik</th>
                <th className="px-3 py-2">Cocok Untuk</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border bg-bg/50">
              {tableRows.map((row) => (
                <tr key={row.id}>
                  <td className="whitespace-nowrap px-3 py-2 font-medium text-foreground">{row.meta?.name || row.title}</td>
                  <td className="px-3 py-2 font-mono text-muted">{row.meta?.temp || "-"}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-muted">{row.meta?.humanize || "-"}</td>
                  <td className="px-3 py-2 text-muted">{row.meta?.desc || "-"}</td>
                  <td className="px-3 py-2 text-muted">{row.meta?.bestFor || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
