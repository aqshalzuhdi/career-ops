import { runWithServerUser } from "@/lib/user-context";
import { AiSettingsForm } from "@/components/ai-settings-form";

export default async function AiSettingsPage() {
  return runWithServerUser(() => <AiSettingsForm />);
}
