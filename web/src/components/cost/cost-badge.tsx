"use client";

import { Leaf, Coins, Target } from "@/components/icons";
import { useT } from "@/components/i18n-provider";
import type { CostClass } from "@/lib/explore-cost";
import type { T } from "@/lib/i18n";

function costCopy(t: T, kind: CostClass): { label: string; tip: string } {
  switch (kind) {
    case "free-network":
      return {
        label: t("Free"),
        tip: t("Scans the public ATS network over HTTP. No AI, no tokens, nothing sent - and it writes nothing until you choose to add a role."),
      };
    case "free":
      return {
        label: t("Free"),
        tip: t("No tokens. Reads or writes local files only."),
      };
    case "spend":
      return {
        label: t("Uses tokens"),
        tip: t("Runs a real A–F evaluation on your own AI. This is the only thing that spends tokens - and only when you pick a role."),
      };
    case "free-gemini":
      return {
        label: t("Free · Gemini"),
        tip: t("Evaluate with Google's free Gemini tier - no token cost."),
      };
  }
}

export function CostBadge({ kind, size = "sm", className = "" }: { kind: CostClass; size?: "xs" | "sm"; className?: string }) {
  const tone = kind === "spend" ? "spend" : "free";
  const Icon = kind === "spend" ? Coins : kind === "free-gemini" ? Target : Leaf;
  const t = useT();
  const meta = costCopy(t, kind);
  return (
    <span className={`co-cost ${className}`} data-tone={tone} data-size={size} title={meta.tip}>
      <Icon aria-hidden />
      {meta.label}
    </span>
  );
}
