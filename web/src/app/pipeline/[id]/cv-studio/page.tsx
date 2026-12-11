import { runWithServerUser } from "@/lib/user-context";
import { CvStudio } from "@/components/cv-studio/cv-studio";
import { studioReferenceNodes } from "@/components/cv-studio/reference-sources";

export const dynamic = "force-dynamic";

async function _CvStudioPageImpl({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CvStudio n={id} reference={await studioReferenceNodes(id)} />;
}

export default async function CvStudioPage(props: any) {
  return runWithServerUser(() => _CvStudioPageImpl(props));
}
