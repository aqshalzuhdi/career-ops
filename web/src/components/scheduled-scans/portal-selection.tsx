"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertCircle, Search } from "@/components/icons";
import type { PortalSelection } from "@/lib/scheduled-jobs";

interface PortalItem {
  id: string;
  name: string;
  careers_url: string;
  provider?: string;
  enabled: boolean;
  extraction_status?: string;
}

function getDomain(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export function PortalSelectionPicker({
  value,
  onChange,
}: {
  value: PortalSelection;
  onChange: (next: PortalSelection) => void;
}) {
  const [portals, setPortals] = useState<PortalItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/portals", { cache: "no-store" })
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        setPortals(Array.isArray(data.companies) ? data.companies : []);
      })
      .catch(() => {
        if (active) setPortals([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const selectedIds = useMemo(() => new Set(value.portalIds || []), [value.portalIds]);
  const portalMap = useMemo(() => new Map(portals.map((p) => [p.id, p])), [portals]);

  const missingIds = useMemo(() => {
    if (loading || value.mode !== "selected") return [];
    return (value.portalIds || []).filter((id) => !portalMap.has(id));
  }, [loading, portalMap, value.mode, value.portalIds]);

  const disabledIds = useMemo(() => {
    if (loading || value.mode !== "selected") return [];
    return (value.portalIds || []).filter((id) => portalMap.has(id) && portalMap.get(id)?.enabled === false);
  }, [loading, portalMap, value.mode, value.portalIds]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return portals;
    return portals.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        getDomain(p.careers_url).toLowerCase().includes(q) ||
        String(p.provider || "").toLowerCase().includes(q)
    );
  }, [portals, search]);

  function togglePortal(id: string) {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange({ mode: "selected", portalIds: [...next] });
  }

  return (
    <div className="space-y-3 rounded-md border border-border bg-surface p-4 text-xs">
      <div>
        <div className="text-[13px] font-medium text-foreground">Portal Sources</div>
        <p className="mt-0.5 text-[11px] text-faint">
          Choose whether this schedule runs all enabled portals or only selected ones.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => onChange({ mode: "all_enabled" })}
          className={`rounded-md border px-3 py-1.5 font-medium transition-colors motion-reduce:transition-none ${
            value.mode === "all_enabled"
              ? "border-brand bg-brand-soft text-brand-text"
              : "border-border bg-background text-muted hover:text-foreground"
          }`}
        >
          All Enabled Portals
        </button>
        <button
          type="button"
          onClick={() => onChange({ mode: "selected", portalIds: value.portalIds || [] })}
          className={`rounded-md border px-3 py-1.5 font-medium transition-colors motion-reduce:transition-none ${
            value.mode === "selected"
              ? "border-brand bg-brand-soft text-brand-text"
              : "border-border bg-background text-muted hover:text-foreground"
          }`}
        >
          Selected Portals ({value.portalIds?.length || 0})
        </button>
      </div>

      {value.mode === "selected" && (
        <div className="space-y-2">
          {missingIds.length > 0 && (
            <div className="flex items-center gap-2 rounded border border-destructive-border bg-destructive-soft px-2.5 py-1.5 text-[11px] text-destructive">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{missingIds.length} selected portal(s) no longer exist in portals.yml.</span>
            </div>
          )}
          {disabledIds.length > 0 && (
            <div className="flex items-center gap-2 rounded border border-warning-border bg-warning-soft px-2.5 py-1.5 text-[11px] text-warning">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{disabledIds.length} selected portal(s) are currently disabled and will be skipped.</span>
            </div>
          )}

          <div className="relative">
            <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-faint" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search portals by name, domain, or provider..."
              className="w-full rounded-md border border-border bg-background py-1.5 pr-3 pl-8 text-xs text-foreground"
            />
          </div>

          {loading ? (
            <div className="py-3 text-center text-[11px] text-faint">Loading portals...</div>
          ) : filtered.length === 0 ? (
            <div className="py-3 text-center text-[11px] text-faint">No matching portals found.</div>
          ) : (
            <div className="max-h-48 space-y-1 overflow-y-auto rounded border border-border bg-background p-2">
              {filtered.map((p) => {
                const checked = selectedIds.has(p.id);
                return (
                  <label
                    key={p.id}
                    className={`flex cursor-pointer items-start gap-2 rounded p-2 ${
                      p.enabled ? "hover:bg-surface-hover" : "opacity-55"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!p.enabled && !checked}
                      onChange={() => togglePortal(p.id)}
                      className="mt-0.5 h-3.5 w-3.5 accent-brand"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium text-foreground">{p.name}</span>
                        <span className="rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] text-muted">
                          {p.extraction_status || "Provider Default"}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap gap-2 font-mono text-[10px] text-faint">
                        <span>{getDomain(p.careers_url)}</span>
                        <span>Provider: {p.provider || "auto"}</span>
                        {!p.enabled && <span className="text-warning">Disabled</span>}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
