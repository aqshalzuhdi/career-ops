import { runWithServerUser } from "@/lib/user-context";
import { PersonalizationEditor } from "@/components/personalization-editor";

export default async function PersonalizationPage() {
  return runWithServerUser(() => (
    <div className="mx-auto max-w-2xl px-6 py-10">
      <h1 className="font-display text-2xl tracking-tight text-landing">Personalization</h1>
      <p className="mt-1 text-sm text-muted">
        Atur target roles, adaptive framing, comp targets, dan location policy di modes/_profile.md.
      </p>
      <div className="mt-6">
        <PersonalizationEditor defaultOpen bare />
      </div>
    </div>
  ));
}
