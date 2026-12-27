import { getServerUser, runWithServerUser } from "@/lib/user-context";
import { hasPermission } from "@/lib/auth-rbac";
import fs from "node:fs";
import { ExplorerView } from "@/components/explore/explorer-view";
import { seedExploreFilters } from "@/lib/core/portals";
import { readInbox, readApplications, careerOpsRoot } from "@/lib/career-ops";
import { exploreSnapshot } from "@/lib/explore-snapshot.mjs";
import { DEFAULT_FILTERS } from "@/lib/explore";

export const dynamic = "force-dynamic";

async function _ExplorePageImpl() {
  const user = await getServerUser().catch(() => null);
  const canViewVacanciesInsights = !user || hasPermission(user, "intake.vacancies_insights.read");
  let seed: { filters: typeof DEFAULT_FILTERS; seededFrom: string[] } = { filters: DEFAULT_FILTERS, seededFrom: [] };
  try {
    seed = seedExploreFilters();
  } catch {
    
  }
  let rootExists = false;
  try {
    rootExists = fs.existsSync(careerOpsRoot());
  } catch {
    
  }
  const applications = readApplications();
  const snap = exploreSnapshot(readInbox(applications), applications);
  return (
    <ExplorerView seed={seed} inboxUrls={snap.inboxUrls} evaluated={snap.evaluated} rootExists={rootExists} canViewVacanciesInsights={canViewVacanciesInsights} />
  );
}

export default async function ExplorePage() {
  return runWithServerUser(() => _ExplorePageImpl());
}
