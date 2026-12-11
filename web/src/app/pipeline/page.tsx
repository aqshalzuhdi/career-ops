import { runWithServerUser } from "@/lib/user-context";
import { Suspense } from "react";
import { pdfReadyReportNumbers, pipelineSummary, readAwaitingAges, readCommuteIndex, readInboxAges, readTrackerShape, readTriageProfile, readLinkedReport, requestReportReader, withAppliedDates, withCloseDates, withPostingDates, type Application, type InboxJob } from "@/lib/career-ops";
import { parseReport } from "@/lib/format";
import { applyPostingUrl } from "@/lib/posting-url.mjs";
import { hideableStatus, openDecisionStatus, rowHiddenReason } from "@/lib/pipeline-freshness.mjs";
import { reportNumberFromCell } from "@/lib/apply/cv-selection.mjs";
import { pendingInbox } from "@/lib/inbox-pending.mjs";
import { PipelineView } from "@/components/pipeline-view";
import { pipelineTab } from "@/lib/pipeline-navigation.mjs";
import { scorePosting } from "@/lib/core/inbox-rank.mjs";
import { applyInboxFit, loadFitTargets } from "@/lib/inbox-fit-profile.mjs";
import { localDay } from "@/lib/home/awaiting.mjs";
import { COMMUTE_FILE, commuteByRow, type CommuteCell } from "@/lib/pipeline-commute.mjs";

export const dynamic = "force-dynamic";

async function _PipelinePageImpl({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const { tab } = await searchParams;
  const onInbox = pipelineTab(tab) === "INBOX";
  const summary = pipelineSummary();
  const reportUrlOf = reportUrlReader();
  const applications = await withPostingDates(await withAppliedDates(await withCloseDates(summary.applications)), linkedReportUrlOf);
  const { inbox } = summary;
  const pending = pendingInbox(inbox);
  const fitted = onInbox ? withInboxFit(pending) : null;
  const trackerShape = readTrackerShape();

  const cvRows: string[] = [];
  if (!onInbox) {
    const rowReports = applications.flatMap((a) => {
      const report = reportNumberFromCell(a.report);
      return report !== null && report > 0 ? [{ n: a.n, report }] : [];
    });
    const ready = await pdfReadyReportNumbers(new Set(rowReports.map((r) => r.report)));
    for (const r of rowReports) if (ready.has(r.report)) cvRows.push(r.n);
  }
  const inboxAges = fitted ? await readInboxAges(fitted.jobs.map((job) => job.url), localDay()) : {};

  const hiddenRows: Record<string, string> = {};
  const candidates = applications.filter((a) => hideableStatus(a.status));
  const ages = await readAwaitingAges(candidates, localDay(), (app) => {
    if (!openDecisionStatus(app.status)) return "";
    return applyPostingUrl(reportUrlOf(app), app.url, app.applyLink);
  });
  for (const app of candidates) {
    const reason = rowHiddenReason(app, ages[app.n]);
    if (reason) hiddenRows[app.n] = reason;
  }

  let commute: Record<string, CommuteCell> | null = null;
  let commuteError: string | null = null;
  if (!onInbox) {
    try {
      const index = readCommuteIndex();
      if (index?.error) commuteError = index.error;
      else if (index) commute = commuteByRow(applications, index, reportUrlOf);
    } catch (err) {
      commuteError = `${COMMUTE_FILE} could not be read (${(err as NodeJS.ErrnoException).code ?? (err as Error).message}), so drive times are not shown.`;
    }
  }
  return (
    <Suspense>
      <PipelineView
        applications={applications}
        inboxAges={inboxAges}
        inbox={fitted ? fitted.jobs : null}
        inboxCount={pending.length}
        inboxFitError={fitted?.error ?? null}
        trackerShape={trackerShape}
        cvRows={cvRows}
        hiddenRows={hiddenRows}
        commute={commute}
        commuteError={commuteError}
        triage={onInbox ? readTriageProfile() : undefined}
      />
    </Suspense>
  );
}

function reportUrlReader(): (app: Application) => string {
  const readReport = requestReportReader();
  const urls = new Map<string, string>();
  return (app) => {
    const key = `${app.n}\0${app.report}`;
    let url = urls.get(key);
    if (url === undefined) {

      let content = "";
      try {
        content = readReport(app)?.content ?? "";
      } catch {

      }
      url = parseReport(content).fields.find((field) => field.label === "URL")?.value ?? "";
      urls.set(key, url);
    }
    return url;
  };
}

function linkedReportUrlOf(app: Application): string {
  let content: string | null = null;
  try {
    content = readLinkedReport(app);
  } catch {

  }
  return content ? (parseReport(content).fields.find((field) => field.label === "URL")?.value ?? "") : "";
}

function withInboxFit(jobs: InboxJob[]): { jobs: InboxJob[]; error: string | null } {
  return applyInboxFit(jobs, loadFitTargets, (job, targets) => ({
    ...job,
    fit: scorePosting({
      title: job.role,
      location: job.location ?? "",
      pay: job.compensation ?? "",
      rankStamp: job.rankStamp ?? null,
    }, targets),
  }));
}

export default async function PipelinePage(props: any) {
  return runWithServerUser(() => _PipelinePageImpl(props));
}
