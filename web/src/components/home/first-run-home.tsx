"use client";

import { instrumentSerif } from "@/lib/fonts";
import { CvIngest } from "@/components/cv/cv-ingest";
import { LinkedInPaste } from "@/components/linkedin-paste";
import { OnboardingProgress } from "@/components/home/onboarding-progress";
import { useT } from "@/components/i18n-provider";
import { rich } from "@/lib/i18n/rich";

export function FirstRunHome() {
  const t = useT();
  return (
    <div className="mx-auto max-w-3xl px-6 py-10 md:py-16">
      <section className="relative overflow-hidden rounded-lg border border-border bg-surface px-7 py-10 md:px-10 md:py-12">
                
        <div className="relative z-10">
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-muted">
            {t("local-first · your machine")}
          </p>
          <h1 className={`${instrumentSerif.className} mt-3 text-4xl leading-[1.05] text-landing md:text-5xl`}>
            {t("Drop your CV. See who's hiring you in 60 seconds.")}
          </h1>
          <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-muted">
            {rich(
              t("No account. Paste text or drop a .md / .txt file to start. A PDF needs an AI CLI in <cfg>Config</cfg> first. The market scan is <b>free</b>. You only spend tokens when you choose to score a role."),
              {
                cfg: (c) => (
                  <a href="/config" className="text-foreground underline-offset-2 hover:underline">
                    {c}
                  </a>
                ),
                b: (c) => <span className="text-foreground">{c}</span>,
              },
            )}
          </p>
          <div className="mt-7">
            <CvIngest />
          </div>
        </div>
      </section>
      <LinkedInPaste />
      
      <div className="mt-6">
        <OnboardingProgress compact />
      </div>
    </div>
  );
}
