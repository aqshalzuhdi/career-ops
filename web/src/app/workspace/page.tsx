import { runWithServerUser } from "@/lib/user-context";
import { ApplicationWorkspace } from "@/components/application-workspace";

export const dynamic = "force-dynamic";

function _WorkspacePageImpl() {
  return <ApplicationWorkspace />;
}

export default async function WorkspacePage() {
  return runWithServerUser(() => _WorkspacePageImpl());
}
