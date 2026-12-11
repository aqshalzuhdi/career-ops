import { runWithServerUser } from "@/lib/user-context";
import { ConfigForm } from "@/components/config-form";
import { FontSettings } from "@/components/font-settings";

function _ConfigPageImpl() {
  return (
    <>
      <ConfigForm />
      <FontSettings />
    </>
  );
}

export default async function ConfigPage() {
  return runWithServerUser(() => _ConfigPageImpl());
}
