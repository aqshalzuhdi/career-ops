"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { GraduationCap, TriangleAlert } from "lucide-react";
import { skillGapModel, barPct, blockerText } from "@/lib/skill-gaps.mjs";
import type { SkillGapModel } from "@/lib/skill-gaps.mjs";

const TIER_CLASS: Record<string, string> = {
  High: "text-brand-text",
  Medium: "text-foreground",
  Low: "text-muted",
};

export function SkillGaps() {
  const [model, setModel] = useState<SkillGapModel | null>(null);

  const generation = useRef(0);

  const load = useCallback(() => {
    const mine = ++generation.current;
    const isLatest = () => mine === generation.current;
    fetch("/api/upskill")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => { if (isLatest()) setModel(skillGapModel(d)); })
      .catch(() => { if (isLatest()) setModel(skillGapModel(null)); });
  }, []);

  useEffect(() => {
    load();

    const onSaved = () => load();
    window.addEventListener("co-cv-saved", onSaved);
    return () => {
      window.removeEventListener("co-cv-saved", onSaved);

      generation.current += 1;
    };
  }, [load]);

  if (!model) {
    return (
      <section className="mt-8 rounded-lg border border-border bg-surface/40 px-5 py-4">
        <div className="h-5 w-48 animate-pulse rounded bg-muted/25" aria-hidden />
        <div className="mt-3 h-24 w-full animate-pulse rounded bg-muted/25" aria-hidden />
      </section>
    );
  }

  if (!model.available) return null;

  if (model.gaps.length === 0) {
    return (
      <section className="mt-8 rounded-lg border border-border bg-surface/40 px-5 py-4">
        <Header />
        <p className="mt-2 text-sm text-muted">
          No recurring gaps yet. These are read from each report&apos;s Machine Summary and Gap table, so they appear
          once a few evaluations are in.
        </p>
        
        <Caveats caveats={model.caveats} />
        <SkipBlockers blockers={model.blockers} skips={model.skips} />
      </section>
    );
  }

  return (
    <section className="mt-8 rounded-lg border border-border bg-surface/40 px-5 py-4">
      <Header />

      <Caveats caveats={model.caveats} />

      <div className="mt-4 grid gap-2.5">
        {model.gaps.map((g) => (
          <div key={g.skill} className="flex items-center gap-3">
            <span className="w-36 shrink-0 truncate text-sm text-foreground" title={g.skill}>
              {g.skill}
            </span>
            <div className="h-3.5 flex-1 overflow-hidden rounded-full bg-surface">
              <div className="h-full rounded-full bg-brand/60" style={{ width: `${barPct(g, model.gaps)}%` }} />
            </div>
            <span className={`w-16 shrink-0 text-right text-xs tabular-nums ${TIER_CLASS[g.tier] ?? "text-muted"}`}>
              {g.tier ?? "-"}
            </span>
            <span className="w-24 shrink-0 text-right text-xs tabular-nums text-faint">
              {g.reports} report{g.reports === 1 ? "" : "s"}
            </span>
          </div>
        ))}
      </div>

      <p className="mt-4 text-xs text-faint">
        Weighted by fit - a low-scoring role says more about a gap than a high-scoring one. Nothing here is added to your
        CV; close the gap first, then write it.{" "}
        <Link href="/pipeline" className="text-muted underline-offset-2 hover:underline">
          See the reports
        </Link>
      </p>

      <SkipBlockers blockers={model.blockers} skips={model.skips} />
    </section>
  );
}

function SkipBlockers({ blockers, skips }: { blockers: SkillGapModel["blockers"]; skips: number }) {
  if (blockers.length === 0) return null;
  return (
    <div className="mt-5 border-t border-border pt-4">
      <h3 className="text-sm text-foreground">What blocked your last {skips} skips</h3>
      <p className="mt-0.5 text-xs text-faint">Critical or high requirements the evaluator marked missing or partial.</p>
      <ul className="mt-3 grid gap-3">
        {blockers.map((b) => {
          const { verdict, nudge } = blockerText(b);
          return (
            <li key={b.label}>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="text-sm text-foreground">{b.label}</span>
                <span className="text-xs tabular-nums text-brand-text">
                  {b.skips} of {skips}
                </span>
                <span className="text-xs text-muted">{verdict}</span>
                <span className="ml-auto flex gap-2 text-xs tabular-nums text-faint">
                  {b.reports.slice(0, 3).map((n) => (
                    <Link key={n} href={`/pipeline/${n}`} className="underline-offset-2 hover:underline">
                      #{n}
                    </Link>
                  ))}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-faint">{nudge}</p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Caveats({ caveats }: { caveats: SkillGapModel["caveats"] }) {
  return (
    <>
      {caveats.map((c) => (
        <p key={c.kind} className="mt-2 flex items-start gap-2 text-xs text-muted">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-faint" aria-hidden />
          <span>{c.text}</span>
        </p>
      ))}
    </>
  );
}

function Header() {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <GraduationCap className="size-4 text-brand-text" />
      <h2 className="font-display text-base text-landing">What keeps costing you roles</h2>
      <span className="text-xs text-faint">across your tracked evaluations</span>
    </div>
  );
}
