import { runWithServerUser } from "@/lib/user-context";
import { ConfigForm } from "@/components/config-form";
import { FontSettings } from "@/components/font-settings";
import { PersonalizationEditor } from "@/components/personalization-editor";

function _ConfigPageImpl() {
  return (
    <>
      <ConfigForm />
      <PersonalizationEditor />
      <FontSettings />
    </>
  );
}

export default async function ConfigPage() {
  return runWithServerUser(() => _ConfigPageImpl());
}
