import { AdminDashboard } from "@/components/admin/admin-dashboard";

export const dynamic = "force-dynamic";

export default function AdminSettingsPage() {
  return <AdminDashboard feature="settings" />;
}
