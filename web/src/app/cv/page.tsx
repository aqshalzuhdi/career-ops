import { runWithServerUser } from "@/lib/user-context";
import { CvEditor } from "@/components/cv-editor";

export const dynamic = "force-dynamic";

function _CvPageImpl() {
  return <CvEditor />;
}

export default async function CvPage() {
  return runWithServerUser(() => _CvPageImpl());
}
