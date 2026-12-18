import { runWithServerUser } from "@/lib/user-context";
import { readApplications, readInbox, requestReportReader, doctorState, withCloseDates, withAppliedDates, readAwaitingAges } from "@/lib/career-ops";
import { pickAwaitingDecision, pickApplyNext, includeApplyTarget, localDay } from "@/lib/home/awaiting.mjs";
import { cardReason } from "@/lib/machine-summary.mjs";
import type { CardReason } from "@/lib/machine-summary.mjs";
import { todaySnapshot } from "@/lib/home/today-snapshot.mjs";
import { homeLead, showFirstRunHome } from "@/lib/home/home-lead.mjs";
import { scoreNum, parseReport } from "@/lib/format";
import { reportNumberFor } from "@/lib/apply-checklist.mjs";
import { readCvDiskForRows } from "@/lib/read-cv-disk";
import { applyPostingUrl } from "@/lib/posting-url.mjs";
import { OnboardingBanner } from "@/components/onboarding-banner";
import { OnboardingProgress } from "@/components/home/onboarding-progress";
import { FirstRunHome } from "@/components/home/first-run-home";
import { TodayDashboard } from "@/components/home/today-dashboard";

export const dynamic = "force-dynamic";

async function _HomeImpl() {
  const withDates = await withAppliedDates(await withCloseDates(readApplications()));
  const snapshot = { applications: withDates, inbox: readInbox() };
  const { phase, onboardingNeeded } = doctorState(snapshot);

  if (showFirstRunHome(phase, snapshot.inbox.length)) return <FirstRunHome />;

  const { inbox, applications } = todaySnapshot(snapshot, scoreNum);
  const reasons: Record<string, CardReason> = {};
  const legitimacy: Record<string, string> = {};
  const postingUrls: Record<string, string> = {};
  const readReport = requestReportReader();
  const loaded = new Map<string, { reason: CardReason | null; legitimacy: string; reportUrl: string; reportFile: string | null }>();
  const readApp = (app: (typeof applications)[number]) => {
    const hit = loaded.get(app.n);
    if (hit) return hit;
    const report = readReport(app);
    const content = report?.content ?? "";
    const parsed = parseReport(content);
    const entry = {
      reason: cardReason(content),
      legitimacy: parsed.legitimacy ?? "",
      reportUrl: parsed.fields.find((field) => field.label === "URL")?.value ?? "",
      reportFile: report?.file ?? null,
    };
    loaded.set(app.n, entry);
    return entry;
  };

  const applyDay = localDay();
  const ages = await readAwaitingAges(applications, applyDay, (app) => applyPostingUrl(readApp(app).reportUrl, app.url, app.applyLink));
  const shown = pickAwaitingDecision(applications, scoreNum, 50, (app) => ages[app.n]?.open.state === "closed");
  const applyTarget = pickApplyNext(
    applications,
    scoreNum,
    (app) => (ages[app.n]?.open.state === "closed" ? "" : readApp(app).reason?.decision ?? ""),
    (app) => readApp(app).legitimacy,
    applyDay,
  );
  const awaiting = includeApplyTarget(shown, applyTarget);
  for (const app of awaiting) {
    const entry = readApp(app);
    if (entry.reason) reasons[app.n] = entry.reason;
    if (entry.legitimacy) legitimacy[app.n] = entry.legitimacy;
    postingUrls[app.n] = applyPostingUrl(entry.reportUrl, app.url, app.applyLink);
  }
  const diskTargets = includeApplyTarget(shown.slice(0, 6), applyTarget);
  const disks = await readCvDiskForRows(
    diskTargets.map((app) => ({
      n: app.n,
      company: app.company,
      trackerMarked: (app.pdf ?? "").includes("✅"),
      reportNumber: reportNumberFor(app.n, app, readApp(app).reportFile),
    })),
  );
  const applyFacts: Record<string, { pdfOnDisk: boolean; postingUrl: string }> = {};
  for (const app of diskTargets) {
    applyFacts[app.n] = { pdfOnDisk: disks[app.n]?.applyPdfReady ?? false, postingUrl: postingUrls[app.n] ?? "" };
  }

  const dashboard = (
    <TodayDashboard
      applications={applications}
      reasons={reasons}
      legitimacy={legitimacy}
      inbox={inbox}
      inBetween={phase === "in-between"}
      applyFacts={applyFacts}
      ages={ages}
      applyDay={applyDay}
    />
  );
  const lead = homeLead(snapshot.applications.length > 0 || snapshot.inbox.length > 0);
  return (
    <>
      {lead === "queue" && dashboard}
      {onboardingNeeded && <OnboardingBanner />}
      <div className="mx-auto max-w-5xl px-6 pt-6">
        <OnboardingProgress />
      </div>
      {lead === "setup" && dashboard}
    </>
  );
}

export default async function Home() {
  return runWithServerUser(() => _HomeImpl());
}
