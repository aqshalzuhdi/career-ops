import { runWithServerUser } from "@/lib/user-context";
import { PageFormatSettings } from "@/components/page-format-settings";
import { CvPageBudgetSettings } from "@/components/cv-page-budget-settings";
import { TemplatesSection } from "@/components/templates/templates-section";

export default async function TemplatesPage() {
  return runWithServerUser(() => (
    <div className="mx-auto max-w-2xl px-6 py-10">
      <h1 className="font-display text-2xl tracking-tight text-landing">Templates &amp; PDF</h1>
      <p className="mt-1 text-sm text-muted">
        Kelola ukuran halaman PDF, template CV, dan template Cover Letter.
      </p>
      <div className="mt-4">
        <PageFormatSettings />
        <CvPageBudgetSettings />
        <TemplatesSection kind="cv" />
        <TemplatesSection kind="cover" />
      </div>
    </div>
  ));
}
