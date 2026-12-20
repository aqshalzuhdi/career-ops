"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Target, X, Settings } from "@/components/icons";
import { SETUP_BANNER_KEY, bannerStaysDismissed, setupBannerDismissKey, setupPaths } from "@/lib/home/setup-banner.mjs";
import { readSavedCliId, resolveCliId } from "@/lib/saved-cli";
import { useT } from "@/components/i18n-provider";
import { rich } from "@/lib/i18n/rich";

type Doctor = { available: boolean; onboardingNeeded: boolean; missing: string[]; unpersonalized?: { path: string; reason: string }[]; warnings: string[] };

const LABELS: Record<string, string> = {
  "cv.md": "your CV",
  "config/profile.yml": "your profile - target roles, comp, location",
  "modes/_profile.md": "your personalization",
  "portals.yml": "the companies to scan",
};

export function OnboardingBanner() {
  const t = useT();
  const [d, setD] = useState<Doctor | null>(null);
  const [dismissed, setDismissed] = useState(false);

  const [cli, setCli] = useState<boolean | null>(null);

  useEffect(() => {

    let live = true;

    resolveCliId().then((id) => { if (live) setCli(!!id && readSavedCliId() === id); });

    const refresh = () => {
      fetch("/api/doctor")
        .then((r) => r.json())
        .then((doctor: Doctor) => {
          setD(doctor);
          try {
            setDismissed(bannerStaysDismissed(localStorage.getItem(SETUP_BANNER_KEY), setupPaths(doctor)));
          } catch {

            setDismissed(false);
          }
        })
        .catch(() => {});
    };
    refresh();
    window.addEventListener("co-onboarding-changed", refresh);
    return () => {
      live = false;
      window.removeEventListener("co-onboarding-changed", refresh);
    };
  }, []);

  if (dismissed || !d || !d.onboardingNeeded) return null;
  const paths = setupPaths(d);
  const items = paths.map(path => LABELS[path] ? LABELS[path] + " (" + path + ")" : path);
  const kickoff =
    `Help me finish setting up career-ops. I still need to add ${items.join(", ")} - walk me through just those, conversationally, and write the files for me. Don't ask me for anything that's already set up (for example, don't ask for my CV if it's already saved).`;

  return (
    <div className=" relative mb-6 overflow-hidden rounded-md border border-brand/30 p-5">
      <button
        onClick={() => {
          try {
            localStorage.setItem(SETUP_BANNER_KEY, setupBannerDismissKey(paths));
          } catch {

          }
          setDismissed(true);
        }}
        className="absolute right-3 top-3 text-faint transition-colors hover:text-foreground"
        aria-label={t("Dismiss")}
      >
        <X className="size-4" />
      </button>
      <h2 className="font-display text-xl text-landing">{t("Let's finish setting you up")}</h2>
      <p className="mt-1.5 max-w-xl text-sm text-muted">
        {rich(
          t("career-ops works best when it knows you. We still need {items}. <b>No YAML to edit</b> - answer in plain language and the assistant writes it for you."),
          { items: items.join(", "), b: (c) => <span className="text-foreground">{c}</span> },
        )}
      </p>
      {cli !== false ? (
        <button
          disabled={cli === null}
          onClick={() => window.dispatchEvent(new CustomEvent("co-assistant", { detail: { message: kickoff } }))}
          className="mt-4 inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2 text-sm font-medium text-brand-foreground transition-colors hover:bg-brand-200 disabled:cursor-wait disabled:opacity-60"
        >
          <Target className="size-4" /> {t("Set me up with the assistant")}
        </button>
      ) : (

        <Link
          href="/config"
          className="mt-4 inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2 text-sm font-medium text-brand-foreground transition-colors hover:bg-brand-200"
        >
          <Settings className="size-4" /> {t("Connect your AI CLI to get started")}
        </Link>
      )}
    </div>
  );
}
