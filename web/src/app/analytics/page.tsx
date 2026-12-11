import { runWithServerUser } from "@/lib/user-context";
import { careerOpsRoot, readApplications, readApplicationStatusLog, readStatusLog, type Application } from "@/lib/career-ops";
import { PipelineSankey } from "@/components/analytics/pipeline-sankey";
import { canonStatus } from "@/lib/format";
import { cumulativeProgressWithHistory } from "@/lib/funnel-tiles.mjs";
import { analyticsApplications } from "@/lib/analytics-data";
import { computeProgressMetrics, computeStatsMetrics, generateInsights, resolveAnalyticsView } from "@/lib/analytics-metrics.mjs";
import { readProfileArchetypes } from "@/lib/profile-archetypes.mjs";
import { AnalyticsShell, ProgressPanel, StatsPanel } from "@/components/analytics-view";
import { FunnelRates } from "@/components/analytics/funnel-rates";
import { SearchInsights } from "@/components/analytics/search-insights";

export const dynamic = "force-dynamic";

async function _AnalyticsImpl({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;

  const applications = readApplications();

  const view = resolveAnalyticsView(params.view);
  return (
    <AnalyticsShell total={applications.length} view={view}>
      {view === "insights" ? <SearchInsights /> : view === "search-stats" ? <SearchStatsView applications={applications} /> : <ProgressView applications={applications} />}
    </AnalyticsShell>
  );
}

async function ProgressView({ applications }: { applications: Application[] }) {
  const achievements = await cumulativeProgressWithHistory(
    applications.map((app) => ({ n: app.n, status: canonStatus(app.status) })),
    readApplicationStatusLog(),
  );
  return (
    <>
      <ProgressPanel metrics={computeProgressMetrics(applications, achievements)} />
      <PipelineSankey applications={applications} statusLog={readStatusLog()} />
      <FunnelRates />
    </>
  );
}

function SearchStatsView({ applications }: { applications: Application[] }) {

  const stats = computeStatsMetrics(analyticsApplications(applications), readProfileArchetypes(careerOpsRoot()));
  return <StatsPanel metrics={stats} insights={generateInsights(stats)} />;
}

export default async function Analytics(props: any) {
  return runWithServerUser(() => _AnalyticsImpl(props));
}
