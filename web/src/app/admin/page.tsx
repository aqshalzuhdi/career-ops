"use client";

import { useCallback, useEffect, useState } from "react";
import { Shield, Users, Settings2, Activity, Plus, Trash2, RefreshCw } from "lucide-react";

type UserItem = {
  username: string;
  displayName: string;
  role: string;
  roleName: string;
  active: boolean;
  createdAt: string | null;
  lastLoginAt: string | null;
};

type RoleItem = {
  id: string;
  name: string;
  description?: string;
  isSystem?: boolean;
  permissions: string[];
};

type TrafficLog = {
  ts: string;
  username: string;
  ip: string;
  category: string;
  method: string;
  path: string;
  status: number;
  detail: string;
};

export default function AdminPage() {
  const [tab, setTab] = useState<"users" | "roles" | "settings" | "logs">("users");
  const [users, setUsers] = useState<UserItem[]>([]);
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [allPerms, setAllPerms] = useState<string[]>([]);
  const [settings, setSettings] = useState<Record<string, unknown>>({});
  const [logs, setLogs] = useState<TrafficLog[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  // Create user form
  const [newUser, setNewUser] = useState({ username: "", displayName: "", password: "", role: "operator" });
  // Role editor
  const [selectedRole, setSelectedRole] = useState<RoleItem | null>(null);

  const loadAll = useCallback(async () => {
    const [uRes, rRes, sRes, lRes] = await Promise.all([
      fetch("/api/admin/users"),
      fetch("/api/admin/roles"),
      fetch("/api/admin/settings"),
      fetch("/api/admin/logs?limit=150"),
    ]);
    if (uRes.ok) {
      const d = await uRes.json();
      setUsers(d.users || []);
    }
    if (rRes.ok) {
      const d = await rRes.json();
      setRoles(d.roles || []);
      setAllPerms(d.allPermissions || []);
      if (!selectedRole && d.roles?.length) setSelectedRole(d.roles[0]);
    }
    if (sRes.ok) {
      const d = await sRes.json();
      setSettings(d.settings || {});
    }
    if (lRes.ok) {
      const d = await lRes.json();
      setLogs(d.logs || []);
    }
  }, [selectedRole]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", ...newUser }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return setMsg(d.error || "Gagal membuat user.");
    setNewUser({ username: "", displayName: "", password: "", role: "operator" });
    setMsg("User berhasil dibuat.");
    loadAll();
  }

  async function toggleUserActive(u: UserItem) {
    await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "update", username: u.username, active: !u.active }),
    });
    loadAll();
  }

  async function changeUserRole(username: string, role: string) {
    await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "update", username, role }),
    });
    loadAll();
  }

  async function deleteUser(username: string) {
    if (!confirm(`Hapus user ${username}?`)) return;
    const res = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete", username, deleteData: false }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) setMsg(d.error || "Gagal menghapus user.");
    loadAll();
  }

  async function saveRole() {
    if (!selectedRole) return;
    const res = await fetch("/api/admin/roles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "save", ...selectedRole }),
    });
    const d = await res.json().catch(() => ({}));
    setMsg(res.ok ? `Role ${selectedRole.name} disimpan.` : d.error || "Gagal menyimpan role.");
    loadAll();
  }

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
    });
    setMsg(res.ok ? "Pengaturan master disimpan." : "Gagal menyimpan pengaturan.");
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Admin &amp; RBAC</h1>
          <p className="text-sm text-muted">Kelola pengguna, role, izin akses, konfigurasi master, dan log trafik.</p>
        </div>
        <button
          type="button"
          onClick={loadAll}
          className="inline-flex items-center gap-2 rounded-md border border-border bg-surface px-3 py-1.5 text-sm text-foreground hover:bg-surface-hover"
        >
          <RefreshCw className="size-4" /> Refresh
        </button>
      </div>

      {msg && (
        <div className="rounded-md border border-brand/40 bg-brand-soft px-4 py-2 text-sm text-brand-text">
          {msg}
        </div>
      )}

      <div className="flex gap-2 border-b border-border pb-2">
        {[
          { id: "users", label: "Pengguna", icon: Users },
          { id: "roles", label: "Role & RBAC", icon: Shield },
          { id: "settings", label: "Master Config", icon: Settings2 },
          { id: "logs", label: "Traffic Logs", icon: Activity },
        ].map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id as typeof tab)}
            className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition ${
              tab === id ? "bg-brand-soft text-brand-text" : "text-muted hover:bg-surface-hover hover:text-foreground"
            }`}
          >
            <Icon className="size-4" />
            {label}
          </button>
        ))}
      </div>

      {tab === "users" && (
        <div className="space-y-6">
          <form onSubmit={handleCreateUser} className="grid gap-3 rounded-lg border border-border bg-surface p-4 md:grid-cols-5">
            <input
              type="text"
              required
              placeholder="Username (huruf kecil)"
              value={newUser.username}
              onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
              className="rounded-md border border-border bg-bg px-3 py-1.5 text-sm"
            />
            <input
              type="text"
              placeholder="Nama tampilan"
              value={newUser.displayName}
              onChange={(e) => setNewUser({ ...newUser, displayName: e.target.value })}
              className="rounded-md border border-border bg-bg px-3 py-1.5 text-sm"
            />
            <input
              type="password"
              required
              placeholder="Password (min 6)"
              value={newUser.password}
              onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
              className="rounded-md border border-border bg-bg px-3 py-1.5 text-sm"
            />
            <select
              value={newUser.role}
              onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}
              className="rounded-md border border-border bg-bg px-3 py-1.5 text-sm"
            >
              {roles.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 rounded-md bg-brand px-3 py-1.5 text-sm font-medium text-brand-foreground"
            >
              <Plus className="size-4" /> Tambah User
            </button>
          </form>

          <div className="overflow-x-auto rounded-lg border border-border bg-surface">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-xs uppercase text-muted">
                <tr>
                  <th className="px-4 py-3">Username</th>
                  <th className="px-4 py-3">Nama</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Login Terakhir</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {users.map((u) => (
                  <tr key={u.username}>
                    <td className="px-4 py-3 font-medium">{u.username}</td>
                    <td className="px-4 py-3">{u.displayName}</td>
                    <td className="px-4 py-3">
                      <select
                        value={u.role}
                        onChange={(e) => changeUserRole(u.username, e.target.value)}
                        className="rounded border border-border bg-bg px-2 py-1 text-xs"
                      >
                        {roles.map((r) => (
                          <option key={r.id} value={r.id}>{r.name}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => toggleUserActive(u)}
                        className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          u.active ? "bg-emerald-500/15 text-emerald-400" : "bg-red-500/15 text-red-400"
                        }`}
                      >
                        {u.active ? "Aktif" : "Nonaktif"}
                      </button>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">
                      {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : "-"}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {u.username !== "admin" && (
                        <button
                          type="button"
                          onClick={() => deleteUser(u.username)}
                          className="rounded p-1 text-red-400 hover:bg-red-500/10"
                          title="Hapus user"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "roles" && selectedRole && (
        <div className="grid gap-6 md:grid-cols-3">
          <div className="space-y-2 rounded-lg border border-border bg-surface p-4">
            <h2 className="text-sm font-semibold">Daftar Role</h2>
            {roles.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setSelectedRole({ ...r })}
                className={`block w-full rounded-md px-3 py-2 text-left text-sm ${
                  selectedRole.id === r.id ? "bg-brand-soft text-brand-text" : "hover:bg-surface-hover"
                }`}
              >
                <div className="font-medium">{r.name}</div>
                <div className="text-xs text-muted">{r.permissions.length} izin</div>
              </button>
            ))}
          </div>
          <div className="space-y-4 rounded-lg border border-border bg-surface p-4 md:col-span-2">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Izin untuk {selectedRole.name}</h2>
              <button
                type="button"
                onClick={saveRole}
                className="rounded-md bg-brand px-3 py-1.5 text-sm font-medium text-brand-foreground"
              >
                Simpan Role
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {allPerms.map((p) => {
                const checked = selectedRole.permissions.includes(p);
                return (
                  <label key={p} className="flex items-center gap-2 rounded border border-border bg-bg px-2.5 py-1.5 text-xs">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={selectedRole.id === "admin"}
                      onChange={(e) => {
                        const next = e.target.checked
                          ? [...selectedRole.permissions, p]
                          : selectedRole.permissions.filter((x) => x !== p);
                        setSelectedRole({ ...selectedRole, permissions: next });
                      }}
                    />
                    <span className="truncate">{p}</span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {tab === "settings" && (
        <form onSubmit={saveSettings} className="max-w-xl space-y-4 rounded-lg border border-border bg-surface p-6">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted">Provider Default</label>
            <input
              type="text"
              value={String(settings.defaultProvider || "")}
              onChange={(e) => setSettings({ ...settings, defaultProvider: e.target.value })}
              className="w-full rounded-md border border-border bg-bg px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted">Model Default</label>
            <input
              type="text"
              value={String(settings.defaultModel || "")}
              onChange={(e) => setSettings({ ...settings, defaultModel: e.target.value })}
              className="w-full rounded-md border border-border bg-bg px-3 py-2 text-sm"
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={Boolean(settings.allowRegistration)}
              onChange={(e) => setSettings({ ...settings, allowRegistration: e.target.checked })}
            />
            Izinkan registrasi mandiri di halaman Login
          </label>
          <button type="submit" className="rounded-md bg-brand px-4 py-2 text-sm font-medium text-brand-foreground">
            Simpan Master Config
          </button>
        </form>
      )}

      {tab === "logs" && (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border uppercase text-muted">
              <tr>
                <th className="px-3 py-2">Waktu</th>
                <th className="px-3 py-2">User</th>
                <th className="px-3 py-2">IP</th>
                <th className="px-3 py-2">Kategori</th>
                <th className="px-3 py-2">Path</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {logs.map((l, idx) => (
                <tr key={idx}>
                  <td className="whitespace-nowrap px-3 py-2 text-muted">{new Date(l.ts).toLocaleString()}</td>
                  <td className="px-3 py-2 font-medium">{l.username}</td>
                  <td className="px-3 py-2">{l.ip}</td>
                  <td className="px-3 py-2">{l.category}</td>
                  <td className="px-3 py-2 font-mono">{l.method} {l.path}</td>
                  <td className="px-3 py-2">{l.status}</td>
                  <td className="px-3 py-2 text-muted">{l.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
