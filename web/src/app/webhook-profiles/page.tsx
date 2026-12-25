import { WebhookProfilesManager } from "@/components/webhook-profiles/webhook-profiles-manager";

export const dynamic = "force-dynamic";

export default function WebhookProfilesPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-6">
      <WebhookProfilesManager />
    </div>
  );
}
