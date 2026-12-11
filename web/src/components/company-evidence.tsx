"use client";

import { useEffect, useState } from "react";
import { Building2, CircleCheck, CircleSlash, CircleHelp } from "lucide-react";
import { companyCardModel, isConclusion, factLine } from "@/lib/company-history.mjs";
import type { CompanyCardModel, Verdict } from "@/lib/company-history.mjs";

const ICON = {
  finding: CircleCheck,
  absence: CircleSlash,
  "not-checked": CircleHelp,
} as const;

export function CompanyEvidence({ company }: { company: string }) {
  const [model, setModel] = useState<CompanyCardModel | null>(null);

  useEffect(() => {
    let alive = true;
    fetch(`/api/company-history?company=${encodeURIComponent(company)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => alive && setModel(companyCardModel(d)))
      .catch(() => alive && setModel(companyCardModel(null)));
    return () => {
      alive = false;
    };
  }, [company]);

  if (!model) {
    return (
      <section className="mt-8 rounded-lg border border-border bg-surface/40 px-5 py-4">
        <div className="h-5 w-40 animate-pulse rounded bg-muted/25" aria-hidden />
        <div className="mt-3 h-12 w-full animate-pulse rounded bg-muted/25" aria-hidden />
      </section>
    );
  }

  if (!model.available) return null;

  const factLines = model.facts
    .slice(0, 5)
    .map((f) => factLine(f))
    .filter((l): l is string => typeof l === "string");

  return (
    <section className="mt-8 rounded-lg border border-border bg-surface/40 px-5 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <Building2 className="size-4 text-brand-text" />
        <h2 className="font-display text-base text-landing">What you already know about {model.company ?? company}</h2>
      </div>

      <div className="mt-3 grid gap-2.5">
        <Row verdict={model.responsiveness} />
        <Row verdict={model.churn} />
      </div>

      
      {factLines.length > 0 && (
        <ul className="mt-3 grid gap-1">
          {factLines.map((line, i) => (
            <li key={i} className="text-xs text-faint">
              {line}
            </li>
          ))}
        </ul>
      )}

      {model.explanations.map((e, i) => (
        <p key={i} className="mt-3 text-xs text-muted">
          {e}
        </p>
      ))}
    </section>
  );
}

function Row({ verdict }: { verdict: Verdict | null }) {
  if (!verdict) return null;
  const Icon = ICON[verdict.kind] ?? CircleHelp;
  return (
    <div className="flex items-start gap-2.5">
      <Icon
        className={`mt-0.5 size-4 shrink-0 ${isConclusion(verdict) ? "text-brand-text" : "text-faint"}`}
        aria-hidden
      />
      <div className="min-w-0">
        
        <p className={isConclusion(verdict) ? "text-sm text-foreground" : "text-sm text-muted"}>{verdict.headline}</p>
        {verdict.detail && <p className="text-xs text-faint">{verdict.detail}</p>}
      </div>
    </div>
  );
}
