"use client";

import { useState } from "react";
import { Check, Clock, FileText, Loader2 } from "@/components/icons";
import { cn } from "@/lib/cn";
import { CompanyLogo } from "@/components/company-logo";
import { NextDateDialog } from "@/components/followups/next-date-dialog";
import { useT } from "@/components/i18n-provider";

export type FollowUp = {
  num?: number;
  company: string;
  role?: string;
  status?: string;
  appliedDate?: string;
  notes?: string;

  urgency?: "urgent" | "overdue" | "waiting" | "cold";
  nextFollowupDate?: string | null;
  nextOverride?: string | null;
  daysUntilNext?: number | null;
};

export function FollowUpCard({ followup, onLogged }: { followup: FollowUp; onLogged?: () => void }) {
  const t = useT();
  const [state, setState] = useState<"idle" | "logging" | "done" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showNextDate, setShowNextDate] = useState(false);
  if (state === "done") return null;

  const log = async () => {
    setState("logging");
    setErrorMsg(null);
    try {
      const res = await fetch("/api/followups/log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appNum: followup.num,
          company: followup.company,
          role: followup.role,
          channel: "Other",
          notes: "Followed up",
        }),
      });

      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        setErrorMsg(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
        setState("error");
        return;
      }
      onLogged?.();
      setState("done");
    } catch {
      setState("error");
    }
  };

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-border bg-surface px-3.5 py-3 transition hover:border-brand/30">
      <div className="flex min-w-0 flex-[1_1_55%] items-center gap-3">
        <CompanyLogo name={followup.company} size={22} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm">
            <span className="font-medium text-foreground">{followup.company}</span>
            {followup.role && <span className="text-muted"> · {followup.role}</span>}
          </p>
          <p className="flex items-center gap-1 text-[11px] text-faint">
            <Clock className="size-3" /> {followup.appliedDate ? t("applied {date}", { date: followup.appliedDate }) : t("follow-up due")}
          </p>
        </div>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        <button
          type="button"
          disabled={state === "logging"}
          onClick={log}
          title={state === "error" && errorMsg ? errorMsg : undefined}
          className={cn(
            "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-surface-hover px-2.5 py-1.5 text-xs font-medium text-foreground transition hover:bg-brand-soft hover:text-brand-text max-sm:min-h-[44px]",
            state === "error" && "text-destructive hover:text-destructive",
          )}
        >
          {state === "logging" ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}{" "}
          <span className="hidden max-w-48 truncate sm:inline">{state === "error" ? t("{error} - retry", { error: errorMsg ?? t("Failed") }) : t("Mark followed up")}</span>
          <span className="sm:hidden">{state === "error" ? t("Retry") : t("Followed up")}</span>
        </button>
        {followup.num != null && (
          <a href={`/pipeline/${followup.num}`} title={t("Open report")} aria-label={t("Open report for {company}", { company: followup.company })} className="inline-flex shrink-0 items-center justify-center gap-1 rounded p-1 text-xs text-faint transition hover:text-brand-text max-sm:min-h-[44px] max-sm:min-w-[44px]">
            <FileText className="size-4" />
            <span>{t("Open")}</span>
          </a>
        )}
        <button
          type="button"
          disabled={state === "logging" || followup.num == null}
          onClick={() => setShowNextDate(true)}
          title={followup.num == null ? t("An application number is required to snooze this follow-up.") : t("Choose the next follow-up date")}
          className="inline-flex shrink-0 items-center justify-center text-[11px] text-faint transition hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60 max-sm:min-h-[44px] max-sm:min-w-[44px]"
        >
          {t("Snooze")}
        </button>
      </div>
      {showNextDate && followup.num != null && (
        <NextDateDialog
          entry={{ ...followup, num: followup.num }}
          onClose={() => setShowNextDate(false)}
          onChanged={() => onLogged?.()}
        />
      )}
    </div>
  );
}
