"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, X } from "lucide-react";

export interface SearchableSelectOption {
  value: string;
  label: string;
  description?: string;
  badge?: string;
}

interface SearchableSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SearchableSelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  className?: string;
}

type MenuCoords = {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  openUp: boolean;
};

export function SearchableSelect({
  value,
  onChange,
  options,
  placeholder = "Pilih opsi...",
  searchPlaceholder = "Cari...",
  emptyText = "Tidak ada opsi yang cocok.",
  disabled = false,
  className = "",
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [coords, setCoords] = useState<MenuCoords | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const selected = useMemo(
    () => options.find((opt) => opt.value === value) || null,
    [options, value],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => {
      const hay = `${opt.label} ${opt.description || ""} ${opt.badge || ""} ${opt.value}`.toLowerCase();
      return hay.includes(q);
    });
  }, [options, query]);

  const updateCoords = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const spaceAbove = rect.top - 8;
    const openUp = spaceBelow < 220 && spaceAbove > spaceBelow;
    const available = openUp ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(140, Math.min(280, available - 42));
    const width = Math.max(rect.width, 220);
    const left = Math.min(rect.left, Math.max(8, window.innerWidth - width - 8));
    setCoords({
      top: openUp ? rect.top - 4 : rect.bottom + 4,
      left,
      width,
      maxHeight,
      openUp,
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    updateCoords();
    const timer = setTimeout(() => {
      inputRef.current?.focus();
    }, 10);
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      const inContainer = containerRef.current && containerRef.current.contains(target);
      const inMenu = menuRef.current && menuRef.current.contains(target);
      if (!inContainer && !inMenu) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const handleReposition = () => updateCoords();

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", handleReposition, true);
    window.addEventListener("resize", handleReposition);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleReposition, true);
      window.removeEventListener("resize", handleReposition);
    };
  }, [open, updateCoords]);

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-expanded={open}
        onClick={() => {
          if (disabled) return;
          setOpen((prev) => {
            const next = !prev;
            if (!next) setQuery("");
            return next;
          });
        }}
        className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-border bg-bg px-3 py-2 text-left text-xs text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-50"
      >
        <span className="truncate font-medium">
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown className={`size-3.5 shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open &&
        coords &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: "fixed",
              top: coords.top,
              left: coords.left,
              width: coords.width,
              transform: coords.openUp ? "translateY(-100%)" : undefined,
            }}
            className="z-[9999] overflow-hidden rounded-md border border-border bg-surface text-foreground shadow-xl"
          >
            <div className="flex items-center gap-1.5 border-b border-border bg-bg px-2.5 py-1.5">
              <Search className="size-3.5 shrink-0 text-faint" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full bg-transparent text-xs text-foreground placeholder:text-faint focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="cursor-pointer rounded p-0.5 text-faint hover:text-foreground"
                  aria-label="Hapus pencarian"
                >
                  <X className="size-3" />
                </button>
              )}
            </div>

            <div style={{ maxHeight: coords.maxHeight }} className="overflow-y-auto p-1">
              {filtered.length === 0 ? (
                <div className="px-2.5 py-3 text-center text-xs text-faint">{emptyText}</div>
              ) : (
                filtered.map((opt) => {
                  const isSelected = opt.value === value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        onChange(opt.value);
                        setOpen(false);
                        setQuery("");
                      }}
                      className={`flex w-full cursor-pointer items-start justify-between gap-2 rounded px-2.5 py-1.5 text-left text-xs transition-colors ${
                        isSelected
                          ? "bg-foreground/10 text-foreground"
                          : "text-foreground hover:bg-surface-hover"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-medium">{opt.label}</span>
                          {opt.badge && (
                            <span className="shrink-0 rounded border border-border px-1 py-0.2 text-[10px] text-faint">
                              {opt.badge}
                            </span>
                          )}
                        </div>
                        {opt.description && (
                          <div className="mt-0.5 line-clamp-1 text-[11px] text-faint">{opt.description}</div>
                        )}
                      </div>
                      {isSelected && <Check className="mt-0.5 size-3.5 shrink-0 text-foreground" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
