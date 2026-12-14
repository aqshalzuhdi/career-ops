import { redirect } from "next/navigation";

const FEATURE_MAP: Record<string, string> = {
  users: "/admin/users",
  roles: "/admin/roles",
  settings: "/admin/settings",
  logs: "/admin/logs",
};

export default async function AdminRedirectPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const raw = Array.isArray(sp?.tab) ? sp.tab[0] : sp?.tab;
  const target = (raw && FEATURE_MAP[raw]) || "/admin/users";
  redirect(target);
}
