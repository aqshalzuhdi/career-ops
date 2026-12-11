import { runWithServerUser } from "@/lib/user-context";
import { OutputViewer } from "@/components/output-viewer";

function _OutputPageImpl() {
  return <OutputViewer />;
}

export default async function OutputPage() {
  return runWithServerUser(() => _OutputPageImpl());
}
