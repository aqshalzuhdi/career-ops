import { runWithServerUser } from "@/lib/user-context";
import { ScheduledJobsView } from "@/components/scheduled-jobs-view";

export const dynamic = "force-dynamic";

function _ScheduledScansPageImpl() {
  return <ScheduledJobsView />;
}

export default async function ScheduledScansPage() {
  return runWithServerUser(() => _ScheduledScansPageImpl());
}
