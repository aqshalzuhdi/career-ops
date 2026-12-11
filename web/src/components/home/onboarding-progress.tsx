"use client";

import { useCallback, useEffect, useState } from "react";
import { Target, Check, Circle, CircleDashed } from "lucide-react";
import { readSavedCliId, resolveCliId } from "@/lib/saved-cli";
import { PREREQS } from "@/lib/home/onboarding-checklist.mjs";
import { setupPanelLabel, setupPanelMode } from "@/lib/home/setup-panel.mjs";

type Doctor = { available: boolean; onboardingNeeded: boolean; missing: string[] };
type Section = { id: string; heading: string; state: "filled" | "template" | "missing" };

export function OnboardingProgress({ compact = false }: { compact?: boolean }) {
  const [doctor, setDoctor] = useState<Doctor | null>(null);
  const [sections, setSections] = useState<Section[] | null>(null);

  const [cli, setCli] = useState<boolean | null>(null);
  const [optionalOpen, setOptionalOpen] = useState(false);

  const refetch = useCallback(() => {
    fetch("/api/doctor").then((r) => r.json()).then(setDoctor).catch(() => {});

    fetch("/api/personalization").then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))).then((d) => setSections(Array.isArray(d.sections) ? d.sections : null)).catch(() => setSections(null));
  }, []);

  useEffect(() => {

    let live = true;

    resolveCliId().then((id) => { if (live) setCli(!!id && readSavedCliId() === id); });
    refetch();
    window.addEventListener("co-onboarding-changed", refetch);
    window.addEventListener("co-job-done", refetch);
    return () => {
      live = false;
      window.removeEventListener("co-onboarding-changed", refetch);
      window.removeEventListener("co-job-done", refetch);
    };
  }, [refetch]);

  if (!doctor || !sections) return null;

  if (!doctor.available) return null;

  const missing = new Set(doctor.missing);

  const panel = setupPanelMode({ missing: doctor.missing, sections, compact });
  if (panel.mode === "hidden") return null;
  if (panel.mode === "link" && !optionalOpen) {
    return (
      <button
        type="button"
        onClick={() => setOptionalOpen(true)}
        className="text-sm font-medium text-muted underline-offset-2 hover:text-brand-text hover:underline"
      >
        {setupPanelLabel(panel)}
      </button>
    );
  }

  const { showSections, done, total, asks } = panel;
  const kickoff = `Let's finish setting me up. Still to do: ${asks.join("; ")}. Walk me through it like a recruiter building my brief - one or two things at a time, propose what you infer from my CV, and let me confirm each piece. Don't ask for anything already on file.`;
  const visibleSections = panel.mode === "link" ? sections.filter((s) => s.state !== "filled") : sections;

  return (
    <aside className={`rounded-lg border border-border bg-surface/40 ${compact ? "p-4" : "p-5"}`} aria-label="Setup progress">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-medium text-foreground">
          {panel.mode === "link" ? "Optional profile details" : "Your profile, as it takes shape"}
        </h2>
        {panel.mode === "checklist" ? (
          <span className="font-mono text-xs text-muted">{done}/{total}</span>
        ) : (
          <button type="button" onClick={() => setOptionalOpen(false)} className="text-xs text-muted hover:text-foreground">
            Hide
          </button>
        )}
      </div>
      {panel.mode === "checklist" && (
        <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-surface-hover">
          <div className="h-full rounded-full bg-brand transition-[width]" style={{ width: `${Math.round((done / total) * 100)}%` }} />
        </div>
      )}

      <ul className="mt-4 space-y-1.5 text-sm">
        {panel.mode === "checklist" && PREREQS.map((p) => (
          <Row key={p.key} state={missing.has(p.key) ? "missing" : "filled"} label={p.label} />
        ))}
        {showSections && panel.mode === "checklist" && (
          <li className="pt-2 font-mono text-[10px] uppercase tracking-[0.18em] text-faint">personalization - what evaluations score against</li>
        )}
        {showSections && visibleSections.map((s) => (
          <Row key={s.id} state={s.state} label={s.heading.replace(/^## Your /, "")} />
        ))}
      </ul>

      {cli !== false ? (
        <button
          disabled={cli === null}
          onClick={() => window.dispatchEvent(new CustomEvent("co-assistant", { detail: { message: kickoff } }))}
          className="mt-4 inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2 text-sm font-medium text-brand-foreground transition-colors hover:bg-brand-200 disabled:cursor-wait disabled:opacity-60"
        >
          <Target className="size-4" /> Continue with the assistant
        </button>
      ) : (
        <p className="mt-4 text-xs text-muted">
          Connect your AI CLI in <a href="/config" className="text-foreground underline-offset-2 hover:underline">Config</a> and the assistant fills this in with you.
        </p>
      )}
    </aside>
  );
}

function Row({ state, label }: { state: "filled" | "template" | "missing"; label: string }) {
  const Icon = state === "filled" ? Check : state === "template" ? CircleDashed : Circle;
  const tone = state === "filled" ? "text-foreground" : "text-muted";
  const hint = state === "template" ? "still the example" : state === "missing" ? "not yet" : "";
  return (
    <li className={`flex items-center gap-2 ${tone}`}>
      <Icon className={`size-3.5 shrink-0 ${state === "filled" ? "text-brand-text" : "text-faint"}`} aria-hidden />
      <span className="truncate">{label}</span>
      {hint && <span className="ml-auto shrink-0 text-[11px] text-faint">{hint}</span>}
    </li>
  );
}
