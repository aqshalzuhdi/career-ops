import { BarChart3, Lock } from "@/components/icons";
import { hasPermission } from "@/lib/auth-rbac";
import { getServerUser, runWithServerUser } from "@/lib/user-context";
import { VacanciesInsightsPanel } from "@/components/explore/vacancies-insights-panel";

export const dynamic = "force-dynamic";

async function _VacanciesInsightsPageImpl() {
  const user = await getServerUser().catch(() => null);
  const canRead = !user || hasPermission(user, "intake.vacancies_insights.read");

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex items-center gap-3">
        <BarChart3 className="size-6 text-brand-text" />
        <div>
          <h1 className="font-display text-2xl tracking-tight text-landing">Vacancies Insights</h1>
          <p className="mt-0.5 text-sm text-muted">
            Analisis OEE, Performance (Role Match), dan Quality (Location Match) dari seluruh lowongan unik hasil Scheduled Scans &amp; Explore.
          </p>
        </div>
      </div>

      {!canRead ? (
        <div className="mt-6 flex items-center gap-3 rounded-md border border-warning-border bg-warning-soft p-5 text-sm text-warning">
          <Lock className="size-5 shrink-0" />
          <span>Kamu tidak memiliki izin `intake.vacancies_insights.read` untuk membuka halaman ini.</span>
        </div>
      ) : (
        <div className="mt-6">
          <VacanciesInsightsPanel />
        </div>
      )}
    </div>
  );
}

export default async function VacanciesInsightsPage() {
  return runWithServerUser(() => _VacanciesInsightsPageImpl());
}
