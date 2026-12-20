"use client";

import { useMemo, useRef } from "react";
import { AlignLeft, CheckCircle2, AlertCircle } from "@/components/icons";
import { Badge } from "@/components/ui/badge";

export function JsonCodeEditor({
  value,
  onChange,
  disabled,
  placeholder,
  rows = 7,
  onPrettyFeedback,
}: {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  placeholder?: string;
  rows?: number;
  onPrettyFeedback?: (ok: boolean, message: string) => void;
}) {
  const gutterRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const validation = useMemo(() => {
    const trimmed = value.trim();
    if (!trimmed) return { state: "empty" as const, error: "" };
    try {
      JSON.parse(trimmed);
      return { state: "valid" as const, error: "" };
    } catch (err) {
      return {
        state: "invalid" as const,
        error: err instanceof Error ? err.message : "Format JSON tidak valid.",
      };
    }
  }, [value]);

  const lineCount = useMemo(() => Math.max(rows, value.split("\n").length), [value, rows]);

  function handlePrettier() {
    const trimmed = value.trim();
    if (!trimmed) return;
    try {
      const parsed = JSON.parse(trimmed);
      onChange(JSON.stringify(parsed, null, 2));
      onPrettyFeedback?.(true, "JSON berhasil dirapikan.");
    } catch (err) {
      onPrettyFeedback?.(
        false,
        err instanceof Error ? `JSON belum valid: ${err.message}` : "JSON belum valid.",
      );
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Tab") {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next = `${value.slice(0, start)}  ${value.slice(end)}`;
      onChange(next);
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.selectionStart = start + 2;
          textareaRef.current.selectionEnd = start + 2;
        }
      });
    }
  }

  function handleScroll() {
    if (gutterRef.current && textareaRef.current) {
      gutterRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  }

  return (
    <div className="overflow-hidden rounded-md border border-border bg-bg">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface px-2.5 py-1.5">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-wide text-faint">JSON</span>
          {validation.state === "valid" && (
            <Badge tone="good" className="text-[10px]">
              <CheckCircle2 className="size-3" /> Valid
            </Badge>
          )}
          {validation.state === "invalid" && (
            <Badge tone="bad" className="text-[10px]">
              <AlertCircle className="size-3" /> Invalid
            </Badge>
          )}
        </div>
        <button
          type="button"
          disabled={disabled || !value.trim()}
          onClick={handlePrettier}
          className="inline-flex cursor-pointer items-center gap-1 rounded border border-border bg-bg px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-40"
        >
          <AlignLeft className="size-3" /> Prettier JSON
        </button>
      </div>
      <div className="relative flex font-mono text-[11px] leading-[1.6]">
        <div
          ref={gutterRef}
          aria-hidden="true"
          className="select-none overflow-hidden border-r border-border bg-surface/60 px-2 py-2.5 text-right text-faint"
          style={{ minWidth: "2.25rem", maxHeight: `${Math.min(rows + 8, 18) * 1.6}em` }}
        >
          {Array.from({ length: lineCount }, (_, idx) => (
            <div key={idx}>{idx + 1}</div>
          ))}
        </div>
        <textarea
          ref={textareaRef}
          rows={rows}
          spellCheck={false}
          disabled={disabled}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onScroll={handleScroll}
          className="w-full resize-y bg-bg p-2.5 font-mono text-[11px] leading-[1.6] text-foreground outline-none placeholder:text-faint"
        />
      </div>
      {validation.state === "invalid" && (
        <div className="border-t border-destructive-border bg-destructive-soft/40 px-2.5 py-1 font-mono text-[10px] text-destructive">
          {validation.error}
        </div>
      )}
    </div>
  );
}
