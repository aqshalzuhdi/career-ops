import { BarChart3, Lock } from "@/components/icons";
import { hasPermission } from "@/lib/auth-rbac";
import { getServerUser, runWithServerUser } from "@/lib/user-context";
import { FilterInsightsPanel } from "@/components/explore/filter-insights-panel";

export const dynamic = "force-dynamic";

async function _FilterInsightsPageImpl() {
  const user = await getServerUser().catch(() => null);
  const canRead = !user || hasPermission(user, "intake.filter_insights.read");

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex items-center gap-3">
        <BarChart3 className="size-6 text-brand-text" />
        <div>
          <h1 className="font-display text-2xl tracking-tight text-landing">Filter Insights</h1>
          <p className="mt-0.5 text-sm text-muted">
            Analisis OEE filter lokasi &amp; role dari hasil Scheduled Scans dan Explore (dikelompokkan per lowongan unik).
          </p>
        </div>
      </div>

      {!canRead ? (
        <div className="mt-6 flex items-center gap-3 rounded-md border border-warning-border bg-warning-soft p-5 text-sm text-warning">
          <Lock className="size-5 shrink-0" />
          <span>Kamu tidak memiliki izin `intake.filter_insights.read` untuk membuka halaman ini.</span>
        </div>
      ) : (
        <div className="mt-6">
          <FilterInsightsPanel />
        </div>
      )}
    </div>
  );
}

export default async function FilterInsightsPage() {
  return runWithServerUser(() => _FilterInsightsPageImpl());
}
