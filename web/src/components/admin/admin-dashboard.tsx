"use client";

import { formatDateTimeDisplay } from "@/lib/datetime-format";
import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, Trash2, RefreshCw, Eye, KeyRound, Power, Pencil } from "@/components/icons";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import Link from "next/link";
import { Modal } from "@/components/ui/modal";
import { TablePagination } from "@/components/ui/table-pagination";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { QuotaConfigEditor, type QuotaConfigValue } from "@/components/providers/quota-config-editor";
import { confirmAction, notifyMsg } from "@/lib/swal";
import { SelfHealPanel } from "@/components/admin/self-heal-panel";
import { LogSanitizerPanel } from "@/components/admin/log-sanitizer-panel";

type WorkspaceStats = {
  appCount: number;
  reportCount: number;
  docCount: number;
  envKeys: string[];
};

type UserItem = {
  username: string;
  displayName: string;
  role: string;
  roleName: string;
  active: boolean;
  createdAt: string | null;
  lastLoginAt: string | null;
  workspaceStats?: WorkspaceStats;
};

type Capabilities = {
  create: boolean;
  edit: boolean;
  role: boolean;
  deactivate: boolean;
  delete: boolean;
  detail: "full" | "minimalist" | "none";
};

type RoleItem = {
  id: string;
  name: string;
  description?: string;
  isSystem?: boolean;
  permissions: string[];
};

type PermissionEntryItem = {
  id: string;
  description: string;
  isSystem: boolean;
  canonicalId?: string;
};

type ProviderFormat = "openai-compatible" | "gemini" | "anthropic" | "openrouter";
type ProviderStatus = "active" | "draft";

type AiProviderItem = {
  id: string;
  name: string;
  baseUrl: string;
  apiFormat: ProviderFormat;
  envKey: string;
  status: ProviderStatus;
  isBuiltIn?: boolean;
  notes?: string;
  useStream?: boolean;
  quotaConfig?: QuotaConfigValue;
};

type AiModelItem = {
  id: string;
  provider: string;
  model: string;
  type: string;
  active: boolean;
  notes?: string;
};

type MasterSettings = {
  enableLocalAiEngine?: boolean;
  enableDirectAiApi?: boolean;
  defaultProvider: string;
  defaultModel: string;
  allowCustomModel: boolean;
  maxAgentSteps: number;
  defaultMaxCvPages?: number;
  allowRegistration: boolean;
  defaultRole: string;
  systemPromptPrefix: string;
  aiProviders: AiProviderItem[];
  aiModels: AiModelItem[];
};

type TrafficLog = {
  ts: string;
  requestId?: string;
  username: string;
  ip: string;
  category: string;
  method: string;
  path: string;
  status: number;
  detail: string;
  durationMs?: number;
  authType?: string;
  tokenName?: string;
};

type ErrorLogItem = {
  ts: string;
  requestId?: string | null;
  username: string;
  ip: string;
  source: string;
  method: string;
  path: string;
  status: number;
  errorName: string;
  errorMessage: string;
  fileName?: string | null;
  lineNumber?: number | null;
  columnNumber?: number | null;
  functionName?: string | null;
  stackTrace?: string | null;
  contextJson?: string | null;
};

export type AdminFeature = "users" | "roles" | "settings" | "logs" | "errors";

export function AdminDashboard({ feature }: { feature: AdminFeature }) {
  const [perms, setPerms] = useState<string[] | null>(null);
  const [users, setUsers] = useState<UserItem[]>([]);
  const [rolesList, setRolesList] = useState<Array<{ id: string; name: string; description?: string }>>([]);
  const [caps, setCaps] = useState<Capabilities>({
    create: false,
    edit: false,
    role: false,
    deactivate: false,
    delete: false,
    detail: "none",
  });
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [allPerms, setAllPerms] = useState<string[]>([]);
  const [permEntries, setPermEntries] = useState<PermissionEntryItem[]>([]);
  const [customPerms, setCustomPerms] = useState<string[]>([]);
  const [roleCaps, setRoleCaps] = useState<{ create: boolean; edit: boolean; delete: boolean }>({ create: false, edit: false, delete: false });
  const [permCaps, setPermCaps] = useState<{ read: boolean; create: boolean; edit: boolean; delete: boolean }>({ read: false, create: false, edit: false, delete: false });
  const [settingsCaps, setSettingsCaps] = useState<{ create: boolean; edit: boolean; delete: boolean; testQuota?: boolean }>({ create: false, edit: false, delete: false, testQuota: false });
  const [showCreateRole, setShowCreateRole] = useState(false);
  const [savingRole, setSavingRole] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [newRoleForm, setNewRoleForm] = useState({ id: "", name: "", description: "" });
  const [newAclName, setNewAclName] = useState("");
  const [newAclDesc, setNewAclDesc] = useState("");
  const [editAclTarget, setEditAclTarget] = useState<{ oldId: string; newId: string; description: string; isSystem: boolean } | null>(null);
  const [settings, setSettings] = useState<MasterSettings>({
    enableLocalAiEngine: true,
    enableDirectAiApi: true,
    defaultProvider: "gemini",
    defaultModel: "gemini-2.5-flash",
    allowCustomModel: true,
    maxAgentSteps: 16,
    defaultMaxCvPages: 2,
    allowRegistration: false,
    defaultRole: "operator",
    systemPromptPrefix: "",
    aiProviders: [],
    aiModels: [],
  });
  const [logs, setLogs] = useState<TrafficLog[]>([]);
  const [errLogs, setErrLogs] = useState<ErrorLogItem[]>([]);
  const [errQuery, setErrQuery] = useState("");
  const [errSource, setErrSource] = useState("ALL");
  const [errSources, setErrSources] = useState<string[]>([]);
  const [errPage, setErrPage] = useState(1);
  const [errPageSize, setErrPageSize] = useState(10);
  const [errTotal, setErrTotal] = useState(0);
  const [errTotalPages, setErrTotalPages] = useState(1);
  const [errSpoolPending, setErrSpoolPending] = useState(0);
  const [errLoading, setErrLoading] = useState(false);
  const [errError, setErrError] = useState<string | null>(null);
  const [errSubTab, setErrSubTab] = useState<"logs" | "sanitize">("logs");
  const [selectedErr, setSelectedErr] = useState<ErrorLogItem | null>(null);
  const [logQuery, setLogQuery] = useState("");
  const [logCategory, setLogCategory] = useState("ALL");
  const [logMethod, setLogMethod] = useState("ALL");
  const [logPage, setLogPage] = useState(1);
  const [logPageSize, setLogPageSize] = useState(10);
  const [logTotal, setLogTotal] = useState(0);
  const [logTotalPages, setLogTotalPages] = useState(1);
  const [logCategories, setLogCategories] = useState<string[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [clearingLogs, setClearingLogs] = useState(false);
  const setMsg = useCallback((next: { text: string; tone?: "error" | "ok" } | null) => {
    notifyMsg(next);
  }, []);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [userPage, setUserPage] = useState(1);
  const [userPageSize, setUserPageSize] = useState(10);
  const [settingsSubTab, setSettingsSubTab] = useState<"engines" | "providers" | "models">("engines");
  const [showAddProvider, setShowAddProvider] = useState(false);
  const [showAddModel, setShowAddModel] = useState(false);
  const [providerSearch, setProviderSearch] = useState("");
  const [providerStatusFilter, setProviderStatusFilter] = useState<"ALL" | "active" | "draft">("ALL");
  const [modelSearch, setModelSearch] = useState("");
  const [modelProviderFilter, setModelProviderFilter] = useState("ALL");
  const [modelStatusFilter, setModelStatusFilter] = useState<"ALL" | "active" | "inactive">("ALL");
  const [providerPage, setProviderPage] = useState(1);
  const [providerPageSize, setProviderPageSize] = useState(10);
  const [modelPage, setModelPage] = useState(1);
  const [modelPageSize, setModelPageSize] = useState(10);

  async function withBusy<T>(label: string, fn: () => Promise<T>): Promise<T> {
    setBusyAction(label);
    try {
      return await fn();
    } finally {
      setBusyAction(null);
    }
  }

  function busyFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const method = (init?.method || "GET").toUpperCase();
    const label = method === "GET" ? "Memuat data..." : method === "DELETE" ? "Menghapus data..." : "Menyimpan perubahan...";
    return withBusy(label, () => fetch(input, init));
  }
  const [newUser, setNewUser] = useState({ username: "", displayName: "", password: "", role: "operator" });
  const [selectedRole, setSelectedRole] = useState<RoleItem | null>(null);
  const [detailUser, setDetailUser] = useState<UserItem | null>(null);
  const [editUser, setEditUser] = useState<{ username: string; displayName: string; password: string } | null>(null);
  const [editProvider, setEditProvider] = useState<(AiProviderItem & { originalId: string }) | null>(null);
  const [newProvider, setNewProvider] = useState<{
    id: string;
    name: string;
    baseUrl: string;
    apiFormat: ProviderFormat;
    envKey: string;
    status: ProviderStatus;
    notes: string;
    useStream?: boolean;
  }>({
    id: "",
    name: "",
    baseUrl: "",
    apiFormat: "openai-compatible",
    envKey: "",
    status: "active",
    notes: "",
    useStream: false,
  });
  const [editModel, setEditModel] = useState<(AiModelItem & { originalId: string }) | null>(null);
  const [newModel, setNewModel] = useState({
    provider: "gemini",
    customProvider: "",
    model: "",
    type: "general",
    active: true,
    notes: "",
  });

  const hasPerm = useCallback(
    (p: string) => (perms ? perms.includes(p) : false),
    [perms],
  );
  const canUsers = perms ? perms.some((x) => x.startsWith("admin.users.")) : false;
  const canRoles = perms ? perms.some((x) => x.startsWith("admin.roles.") || x.startsWith("admin.permissions.")) : false;
  const canSettings = perms ? perms.some((x) => x.startsWith("admin.settings.")) : false;
  const canLogs = perms ? perms.some((x) => x.startsWith("admin.traffic.")) : false;
  const canLogsDelete = hasPerm("admin.traffic.delete");
  const canErrorsRead = perms ? perms.includes("admin.errors.read") : false;
  const canErrorsSpool = perms ? perms.includes("admin.errors.spool") : false;
  const canSelfHealRead = perms ? perms.includes("admin.settings_self_heal.read") : false;
  const canSelfHealUpdate = perms ? perms.includes("admin.settings_self_heal.update") : false;
  const canErrorsSanitizeRead = perms ? perms.includes("admin.errors_sanitize.read") : false;
  const canErrorsSanitizeUpdate = perms ? perms.includes("admin.errors_sanitize.update") : false;
  const canErrorsDelete = perms ? perms.includes("admin.errors.delete") : false;

  const tab: AdminFeature = feature;

  const loadLogsPage = useCallback(async (
    page = logPage,
    pageSize = logPageSize,
    q = logQuery,
    category = logCategory,
    method = logMethod,
  ) => {
    setLogsLoading(true);
    setLogsError(null);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        q,
        category,
        method,
      });
      const r = await busyFetch(`/api/admin/logs?${qs.toString()}`);
      if (!r.ok) {
        setLogsError(`Gagal memuat traffic logs (HTTP ${r.status}).`);
        return;
      }
      const d = await r.json();
      setLogs(d.logs || []);
      setLogTotal(Number(d.total ?? (d.logs || []).length));
      setLogPage(Number(d.page ?? page));
      setLogTotalPages(Number(d.totalPages ?? 1));
      if (Array.isArray(d.categories)) setLogCategories(d.categories);
    } catch {
      setLogsError("Gagal terhubung saat memuat traffic logs.");
    } finally {
      setLogsLoading(false);
    }
  }, [logPage, logPageSize, logQuery, logCategory, logMethod]);

  const loadErrorLogsPage = useCallback(async (
    page = errPage,
    pageSize = errPageSize,
    q = errQuery,
    source = errSource,
    requestId = "",
  ) => {
    setErrLoading(true);
    setErrError(null);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        q,
        source,
      });
      if (requestId) qs.set("requestId", requestId);
      const r = await busyFetch(`/api/admin/errors?${qs.toString()}`);
      if (!r.ok) {
        setErrError(`Gagal memuat error logs (HTTP ${r.status}).`);
        return;
      }
      const d = await r.json();
      setErrLogs(d.logs || []);
      setErrTotal(Number(d.total ?? 0));
      setErrPage(Number(d.page ?? page));
      setErrTotalPages(Number(d.totalPages ?? 1));
      setErrSpoolPending(Number(d.spoolPending ?? 0));
      if (Array.isArray(d.sources)) setErrSources(d.sources);
    } catch {
      setErrError("Gagal terhubung saat memuat error logs.");
    } finally {
      setErrLoading(false);
    }
  }, [errPage, errPageSize, errQuery, errSource]);

  const loadAll = useCallback(async () => {
    try {
      const meRes = await fetch("/api/auth/me");
      let currentPerms: string[] = [];
      if (meRes.ok) {
        const me = await meRes.json();
        currentPerms = me.user?.permissions || [];
      }
      setPerms(currentPerms);

      const allowUsers = currentPerms.some((x) => x.startsWith("admin.users."));
      const allowRoles = currentPerms.some((x) => x.startsWith("admin.roles.") || x.startsWith("admin.permissions."));
      const allowSettings = currentPerms.some((x) => x.startsWith("admin.settings."));
      const allowLogs = currentPerms.some((x) => x.startsWith("admin.traffic."));
      const allowErrors = currentPerms.includes("admin.errors.read");

      const tasks: Promise<void>[] = [];

      if (allowUsers) {
        tasks.push(
          busyFetch("/api/admin/users").then(async (r) => {
            if (!r.ok) return;
            const d = await r.json();
            setUsers(d.users || []);
            setRolesList(d.roles || []);
            if (d.capabilities) setCaps(d.capabilities);
          }),
        );
      }
      if (allowRoles) {
        tasks.push(
          busyFetch("/api/admin/roles").then(async (r) => {
            if (!r.ok) return;
            const d = await r.json();
            setRoles(d.roles || []);
            setAllPerms(d.allPermissions || []);
            setPermEntries(d.permissions || []);
            setCustomPerms(d.customPermissions || []);
            if (d.capabilities) setRoleCaps(d.capabilities);
            if (d.permissionCapabilities) setPermCaps(d.permissionCapabilities);
            setSelectedRole((prev) => {
              const list: RoleItem[] = d.roles || [];
              if (prev) return list.find((r) => r.id === prev.id) || list[0] || null;
              return list[0] || null;
            });
          }),
        );
      }
      if (allowSettings) {
        tasks.push(
          busyFetch("/api/admin/settings").then(async (r) => {
            if (!r.ok) return;
            const d = await r.json();
            if (d.settings) setSettings(d.settings);
            if (Array.isArray(d.roles) && d.roles.length > 0) setRolesList(d.roles);
            if (d.capabilities) setSettingsCaps(d.capabilities);
          }),
        );
      }
      if (allowLogs && feature === "logs") {
        tasks.push(loadLogsPage(1, 10, "", "ALL", "ALL"));
      }
      if (allowErrors && feature === "errors") {
        const reqId = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("requestId") || "" : "";
        if (reqId) setErrQuery(reqId);
        tasks.push(loadErrorLogsPage(1, 10, reqId, "ALL", reqId));
      }
      await Promise.all(tasks);
    } catch {
      setPerms((prev) => prev ?? []);
      setMsg({ text: "Gagal memuat data admin.", tone: "error" });
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);


  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await busyFetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", ...newUser }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return setMsg({ text: d.error || "Gagal membuat user.", tone: "error" });
    setNewUser({ username: "", displayName: "", password: "", role: "operator" });
    setMsg({ text: "User berhasil dibuat.", tone: "ok" });
    loadAll();
  }

  async function toggleUserActive(u: UserItem) {
    setMsg(null);
    const res = await busyFetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "update", username: u.username, active: !u.active }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return setMsg({ text: d.error || "Gagal mengubah status user.", tone: "error" });
    setMsg({ text: "Status user diperbarui.", tone: "ok" });
    loadAll();
  }

  async function changeUserRole(username: string, role: string) {
    setMsg(null);
    const res = await busyFetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "update", username, role }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return setMsg({ text: d.error || "Gagal mengubah role.", tone: "error" });
    setMsg({ text: "Role user diperbarui.", tone: "ok" });
    loadAll();
  }

  async function handleSaveEditUser(e: React.FormEvent) {
    e.preventDefault();
    if (!editUser) return;
    setMsg(null);
    const payload: Record<string, unknown> = {
      action: "update",
      username: editUser.username,
      displayName: editUser.displayName,
    };
    if (editUser.password.trim()) {
      payload.password = editUser.password;
    }
    const res = await busyFetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return setMsg({ text: d.error || "Gagal memperbarui user.", tone: "error" });
    setEditUser(null);
    setMsg({ text: "Data dan password user diperbarui.", tone: "ok" });
    loadAll();
  }

  async function deleteUser(username: string) {
    if (!(await confirmAction({ title: "Hapus User?", text: `Hapus akun "${username}" secara permanen?`, confirmText: "Ya, Hapus", danger: true }))) return;
    setMsg(null);
    const res = await busyFetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete", username, deleteData: false }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return setMsg({ text: d.error || "Gagal menghapus user.", tone: "error" });
    setMsg({ text: "User dihapus.", tone: "ok" });
    loadAll();
  }

  async function saveRole() {
    if (!selectedRole || savingRole) return;
    setSavingRole(true);
    setMsg(null);
    try {
      const res = await busyFetch("/api/admin/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save", ...selectedRole }),
      });
      const d = await res.json().catch(() => ({}));
      setMsg(res.ok ? { text: "Role " + selectedRole.name + " disimpan.", tone: "ok" } : { text: d.error || "Gagal menyimpan role.", tone: "error" });
      loadAll();
    } finally {
      setSavingRole(false);
    }
  }

  async function handleCreateRole(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await busyFetch("/api/admin/roles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", ...newRoleForm, permissions: [] }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return setMsg({ text: d.error || "Gagal membuat role.", tone: "error" });
    setShowCreateRole(false);
    setNewRoleForm({ id: "", name: "", description: "" });
    setMsg({ text: "Role baru berhasil ditambahkan.", tone: "ok" });
    loadAll();
  }

  async function handleDeleteRole(id: string) {
    if (!(await confirmAction({ title: "Hapus Role?", text: `Hapus role "${id}"?`, confirmText: "Ya, Hapus", danger: true }))) return;
    setMsg(null);
    const res = await busyFetch("/api/admin/roles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete", id }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return setMsg({ text: d.error || "Gagal menghapus role.", tone: "error" });
    setSelectedRole(null);
    setMsg({ text: "Role dihapus.", tone: "ok" });
    loadAll();
  }

  async function handleCreateAcl(e: React.FormEvent) {
    e.preventDefault();
    if (!newAclName.trim()) return;
    setMsg(null);
    const res = await busyFetch("/api/admin/roles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create_acl", acl: newAclName, description: newAclDesc }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return setMsg({ text: d.error || "Gagal menambah permission.", tone: "error" });
    setNewAclName("");
    setNewAclDesc("");
    setMsg({ text: "Permission baru ditambahkan.", tone: "ok" });
    loadAll();
  }

  async function handleUpdateAcl(e: React.FormEvent) {
    e.preventDefault();
    if (!editAclTarget) return;
    setMsg(null);
    const res = await busyFetch("/api/admin/roles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "update_acl",
        oldId: editAclTarget.oldId,
        newId: editAclTarget.newId,
        description: editAclTarget.description,
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return setMsg({ text: d.error || "Gagal memperbarui permission.", tone: "error" });
    setEditAclTarget(null);
    setMsg({ text: "Permission diperbarui dan disinkronkan ke role.", tone: "ok" });
    loadAll();
  }

  async function handleDeleteAcl(acl: string) {
    if (!(await confirmAction({ title: "Hapus Permission Custom?", text: `Hapus ACL "${acl}"?`, confirmText: "Ya, Hapus", danger: true }))) return;
    setMsg(null);
    const res = await busyFetch("/api/admin/roles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete_acl", acl }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return setMsg({ text: d.error || "Gagal menghapus ACL.", tone: "error" });
    setMsg({ text: "ACL custom dihapus.", tone: "ok" });
    loadAll();
  }

  async function persistSettings(nextSettings: MasterSettings, successText: string, action = "save_general") {
    if (savingSettings) return;
    setSavingSettings(true);
    setMsg(null);
    try {
      const res = await busyFetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...nextSettings }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) return setMsg({ text: d.error || "Gagal menyimpan pengaturan.", tone: "error" });
      if (d.settings) setSettings(d.settings);
      setMsg({ text: successText, tone: "ok" });
    } finally {
      setSavingSettings(false);
    }
  }

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    await persistSettings(settings, "Pengaturan master disimpan.");
  }

  async function handleAddAiProvider(e: React.FormEvent) {
    e.preventDefault();
    const id = (newProvider.id || newProvider.name).trim().toLowerCase().replace(/[^a-z0-9_-]/gi, "-").replace(/^-+|-+$/g, "");
    const name = newProvider.name.trim() || id;
    const baseUrl = newProvider.baseUrl.trim().replace(/\/+$/, "");
    if (!id || !baseUrl) {
      return setMsg({ text: "ID/Slug dan Base URL provider wajib diisi.", tone: "error" });
    }
    const existing = settings.aiProviders || [];
    if (existing.some((x) => x.id === id)) {
      return setMsg({ text: "Provider ID tersebut sudah terdaftar.", tone: "error" });
    }
    const envKey = (newProvider.envKey.trim().toUpperCase().replace(/[^A-Z0-9_]/g, "_")) || `AI_KEY_${id.replace(/[^a-z0-9]/gi, "_").toUpperCase()}`;
    const updated: MasterSettings = {
      ...settings,
      aiProviders: [
        ...existing,
        {
          id,
          name,
          baseUrl,
          apiFormat: newProvider.apiFormat,
          envKey,
          status: newProvider.status,
          isBuiltIn: false,
          notes: newProvider.notes.trim(),
          ...(newProvider.useStream ? { useStream: true } : {}),
        },
      ],
    };
    await persistSettings(updated, "Provider AI baru ditambahkan.", "add_provider");
    setNewProvider({ id: "", name: "", baseUrl: "", apiFormat: "openai-compatible", envKey: "", status: "active", notes: "", useStream: false });
  }

  async function toggleAiProviderStatus(id: string) {
    const updated: MasterSettings = {
      ...settings,
      aiProviders: (settings.aiProviders || []).map((x) =>
        x.id === id ? { ...x, status: x.status === "active" ? "draft" : "active" } : x,
      ),
    };
    await persistSettings(updated, "Status provider diperbarui.", "toggle_provider");
  }

  async function deleteAiProvider(id: string) {
    if (!(await confirmAction({ title: "Hapus Provider AI?", text: `Hapus provider "${id}"?`, confirmText: "Ya, Hapus", danger: true }))) return;
    const updated: MasterSettings = {
      ...settings,
      aiProviders: (settings.aiProviders || []).filter((x) => x.id !== id),
    };
    await persistSettings(updated, "Provider dihapus.", "delete_provider");
  }

  async function handleSaveEditProvider(e: React.FormEvent) {
    e.preventDefault();
    if (!editProvider) return;
    const id = editProvider.id.trim().toLowerCase().replace(/[^a-z0-9_-]/gi, "-").replace(/^-+|-+$/g, "");
    const name = editProvider.name.trim() || id;
    const baseUrl = editProvider.baseUrl.trim().replace(/\/+$/, "");
    if (!id || !baseUrl) {
      return setMsg({ text: "ID dan Base URL provider wajib diisi.", tone: "error" });
    }
    const envKey = editProvider.envKey.trim().toUpperCase().replace(/[^A-Z0-9_]/g, "_") || `AI_KEY_${id.replace(/[^a-z0-9]/gi, "_").toUpperCase()}`;
    const updated: MasterSettings = {
      ...settings,
      aiProviders: (settings.aiProviders || []).map((x) =>
        x.id === editProvider.originalId
          ? { ...x, id, name, baseUrl, apiFormat: editProvider.apiFormat, envKey, status: editProvider.status, notes: (editProvider.notes || "").trim(), useStream: Boolean(editProvider.useStream), quotaConfig: editProvider.quotaConfig }
          : x,
      ),
    };
    await persistSettings(updated, "Provider AI diperbarui.", "edit_provider");
    setEditProvider(null);
  }

  async function handleAddAiModel(e: React.FormEvent) {
    e.preventDefault();
    const provider = (newModel.provider === "custom" ? newModel.customProvider : newModel.provider).trim().toLowerCase();
    const model = newModel.model.trim();
    if (!provider || !model) {
      return setMsg({ text: "Provider dan nama model wajib diisi.", tone: "error" });
    }
    const id = (provider + "-" + model).replace(/[^a-z0-9_-]/gi, "-").toLowerCase();
    const existing = settings.aiModels || [];
    if (existing.some((m) => m.id === id)) {
      return setMsg({ text: "Model tersebut sudah terdaftar.", tone: "error" });
    }
    const updated: MasterSettings = {
      ...settings,
      aiModels: [
        ...existing,
        {
          id,
          provider,
          model,
          type: newModel.type || "general",
          active: newModel.active,
          notes: newModel.notes.trim(),
        },
      ],
    };
    await persistSettings(updated, "Model AI baru ditambahkan.", "add_model");
    setNewModel({ provider: "gemini", customProvider: "", model: "", type: "general", active: true, notes: "" });
  }

  async function toggleAiModelActive(id: string) {
    const updated: MasterSettings = {
      ...settings,
      aiModels: (settings.aiModels || []).map((m) => (m.id === id ? { ...m, active: !m.active } : m)),
    };
    await persistSettings(updated, "Status model AI diperbarui.", "toggle_model");
  }

  async function setDefaultAiModel(m: AiModelItem) {
    if (!m.active) {
      return setMsg({ text: "Aktifkan model terlebih dahulu sebelum dijadikan default.", tone: "error" });
    }
    const updated: MasterSettings = {
      ...settings,
      defaultProvider: m.provider,
      defaultModel: m.model,
    };
    await persistSettings(updated, "Model default diubah ke " + m.provider + " / " + m.model + ".", "set_default");
  }

  async function handleSaveEditModel(e: React.FormEvent) {
    e.preventDefault();
    if (!editModel) return;
    const provider = editModel.provider.trim().toLowerCase();
    const model = editModel.model.trim();
    if (!provider || !model) {
      return setMsg({ text: "Provider dan nama model wajib diisi.", tone: "error" });
    }
    const nextId = (provider + "-" + model).replace(/[^a-z0-9_-]/gi, "-").toLowerCase();
    const existing = settings.aiModels || [];
    if (nextId !== editModel.originalId && existing.some((m) => m.id === nextId)) {
      return setMsg({ text: "Model tersebut sudah terdaftar.", tone: "error" });
    }
    const oldItem = existing.find((m) => m.id === editModel.originalId);
    const wasDefault = Boolean(oldItem && settings.defaultProvider === oldItem.provider && settings.defaultModel === oldItem.model);
    const updatedList = existing.map((m) =>
      m.id === editModel.originalId
        ? {
            id: nextId,
            provider,
            model,
            type: editModel.type.trim() || "general",
            active: editModel.active,
            notes: (editModel.notes || "").trim(),
          }
        : m,
    );
    const updated: MasterSettings = {
      ...settings,
      ...(wasDefault ? { defaultProvider: provider, defaultModel: model } : {}),
      aiModels: updatedList,
    };
    await persistSettings(updated, "Model AI diperbarui.", "edit_model");
    setEditModel(null);
  }

  async function deleteAiModel(id: string) {
    if (!(await confirmAction({ title: "Hapus Model AI?", text: `Hapus model "${id}" dari daftar Master AI?`, confirmText: "Ya, Hapus", danger: true }))) return;
    const updated: MasterSettings = {
      ...settings,
      aiModels: (settings.aiModels || []).filter((m) => m.id !== id),
    };
    await persistSettings(updated, "Model AI dihapus.", "delete_model");
  }

  const activeModels = (settings.aiModels || []).filter((m) => m.active);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground">
            {tab === "users" ? "Pengguna" : tab === "roles" ? "Role & RBAC" : tab === "settings" ? "Master AI & Config" : tab === "errors" ? "Error Logs & Trace" : "Traffic Logs"}
          </h1>
          <p className="text-sm text-muted">
            {tab === "users"
              ? "Kelola akun pengguna, role, status aktif, dan statistik workspace."
              : tab === "roles"
                ? "Atur daftar role dan hak akses granular untuk setiap menu."
                : tab === "settings"
                  ? "Kelola daftar model AI dinamis, provider default, dan konfigurasi sistem."
                  : tab === "errors"
                    ? "Lacak error aplikasi lengkap dengan request ID, lokasi file, nomor baris, dan stack trace."
                    : "Pantau riwayat aktivitas API dan akses pengguna."}
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={loadAll}>
          <RefreshCw className="size-4" /> Refresh
        </Button>
      </div>

      {busyAction && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-md border border-border bg-card px-3.5 py-2 text-xs font-medium text-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          <span>{busyAction}</span>
        </div>
      )}

      {perms === null && (
        <div className="rounded-md border border-border bg-surface p-6 text-sm text-muted">
          Memuat data admin...
        </div>
      )}

      {perms !== null &&
        ((tab === "users" && !canUsers) ||
          (tab === "roles" && !canRoles) ||
          (tab === "settings" && !canSettings) ||
          (tab === "logs" && !canLogs)) && (
          <Alert variant="destructive">
            <AlertDescription>Anda tidak memiliki izin untuk mengakses halaman ini.</AlertDescription>
          </Alert>
        )}

      {tab === "users" && canUsers && (
        <div className="flex flex-col gap-6">
          {caps.create && (
            <form onSubmit={handleCreateUser} className="grid gap-3 rounded-md border border-border bg-surface p-4 md:grid-cols-5">
              <Input
                type="text"
                required
                placeholder="Username (huruf kecil)"
                value={newUser.username}
                onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
              />
              <Input
                type="text"
                placeholder="Nama tampilan"
                value={newUser.displayName}
                onChange={(e) => setNewUser({ ...newUser, displayName: e.target.value })}
              />
              <Input
                type="password"
                required
                placeholder="Password (min 6)"
                value={newUser.password}
                onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
              />
              <select
                value={newUser.role}
                onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}
                className="rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground"
              >
                {rolesList.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
              <Button type="submit">
                <Plus className="size-4" /> Tambah User
              </Button>
            </form>
          )}

          <div className="overflow-x-auto rounded-md border border-border bg-surface">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-bg text-[11px] uppercase tracking-wider text-faint">
                <tr>
                  <th className="px-4 py-3">Username</th>
                  <th className="px-4 py-3">Nama</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Status</th>
                  {caps.detail === "full" && <th className="px-4 py-3">Login Terakhir</th>}
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {users.slice((Math.min(userPage, Math.max(1, Math.ceil(users.length / userPageSize))) - 1) * userPageSize, Math.min(userPage, Math.max(1, Math.ceil(users.length / userPageSize))) * userPageSize).map((u) => {
                  const activeAdminCount = users.filter((x) => x.role === "admin" && x.active).length;
                  const isLastActiveAdmin = u.role === "admin" && u.active && activeAdminCount <= 1;
                  return (
                  <tr key={u.username}>
                    <td className="px-4 py-3 font-medium text-foreground">{u.username}</td>
                    <td className="px-4 py-3 text-muted">{u.displayName}</td>
                    <td className="px-4 py-3">
                      {caps.role ? (
                        <select
                          value={u.role}
                          disabled={isLastActiveAdmin}
                          title={isLastActiveAdmin ? "Minimal harus ada 1 Administrator aktif" : undefined}
                          onChange={(e) => changeUserRole(u.username, e.target.value)}
                          className="rounded-md border border-border bg-surface px-2 py-1 text-xs text-foreground disabled:opacity-50"
                        >
                          {rolesList.map((r) => (
                            <option key={r.id} value={r.id}>{r.name}</option>
                          ))}
                        </select>
                      ) : (
                        <Badge variant="outline">{u.roleName}</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={u.active ? "good" : "bad"}>{u.active ? "Aktif" : "Nonaktif"}</Badge>
                    </td>
                    {caps.detail === "full" && (
                      <td className="px-4 py-3 text-xs text-faint">
                        {formatDateTimeDisplay(u.lastLoginAt, { showTzLabel: true })}
                      </td>
                    )}
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        {caps.detail !== "none" && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setDetailUser(u)}
                            title={caps.detail === "full" ? "Detail Lengkap" : "Detail Minimalis"}
                          >
                            <Eye className="size-3.5" /> Detail
                          </Button>
                        )}
                        {caps.edit && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setEditUser({ username: u.username, displayName: u.displayName, password: "" })}
                            title="Edit nama atau reset password"
                          >
                            <KeyRound className="size-3.5" /> Edit
                          </Button>
                        )}
                        {caps.deactivate && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={isLastActiveAdmin}
                            onClick={() => toggleUserActive(u)}
                            title={isLastActiveAdmin ? "Minimal harus ada 1 Administrator aktif" : u.active ? "Nonaktifkan user" : "Aktifkan user"}
                          >
                            <Power className="size-3.5" /> {u.active ? "Disable" : "Enable"}
                          </Button>
                        )}
                        {caps.delete && u.username !== "admin" && (
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            onClick={() => deleteUser(u.username)}
                            title="Hapus user"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <TablePagination page={userPage} totalItems={users.length} pageSize={userPageSize} onPageChange={setUserPage} onPageSizeChange={setUserPageSize} itemLabel="user" />
        </div>
      )}

      {tab === "roles" && canRoles && selectedRole && (
        <div className="flex flex-col gap-6">
          {(permCaps.create || roleCaps.create) && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-surface p-4">
              {permCaps.create ? (
                <form onSubmit={handleCreateAcl} className="flex flex-wrap items-center gap-2">
                  <Input
                    type="text"
                    placeholder="Permission baru (modul.fitur.aksi)"
                    value={newAclName}
                    onChange={(e) => setNewAclName(e.target.value)}
                    className="w-56 font-mono text-xs"
                  />
                  <Input
                    type="text"
                    placeholder="Deskripsi izin..."
                    value={newAclDesc}
                    onChange={(e) => setNewAclDesc(e.target.value)}
                    className="w-64 text-xs"
                  />
                  <Button type="submit" variant="outline" size="sm">
                    <Plus className="size-3.5" /> Tambah Permission
                  </Button>
                </form>
              ) : <div />}
              {roleCaps.create && (
                <Button type="button" size="sm" onClick={() => setShowCreateRole(true)}>
                  <Plus className="size-4" /> Tambah Role Baru
                </Button>
              )}
            </div>
          )}

          <div className="grid gap-6 md:grid-cols-3">
            <div className="flex flex-col gap-2 rounded-md border border-border bg-surface p-4">
              <h2 className="text-sm font-semibold text-foreground">Daftar Role</h2>
              {roles.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedRole({ ...r })}
                  className={
                    selectedRole.id === r.id
                      ? "block w-full rounded-md border border-border bg-surface-hover px-3 py-2 text-left text-sm font-semibold text-foreground"
                      : "block w-full rounded-md border border-transparent px-3 py-2 text-left text-sm text-muted hover:bg-surface-hover"
                  }
                >
                  <div className="font-medium">{r.name}</div>
                  <div className="text-xs text-faint">{r.id} · {r.permissions.length} izin</div>
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-4 rounded-md border border-border bg-surface p-4 md:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                <h2 className="text-base font-semibold text-foreground">Konfigurasi Role: {selectedRole.id}</h2>
                <div className="flex items-center gap-2">
                  {roleCaps.delete && selectedRole.id !== "admin" && (
                    <Button type="button" variant="destructive" size="sm" onClick={() => handleDeleteRole(selectedRole.id)}>
                      <Trash2 className="size-3.5" /> Hapus Role
                    </Button>
                  )}
                  {roleCaps.edit && (
                    <Button type="button" size="sm" onClick={saveRole} disabled={savingRole}>
                      {savingRole ? (
                        <>
                          <Loader2 className="size-3.5 animate-spin" />
                          Menyimpan...
                        </>
                      ) : (
                        "Simpan Role"
                      )}
                    </Button>
                  )}
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">Nama Role</label>
                  <Input
                    type="text"
                    value={selectedRole.name}
                    disabled={!roleCaps.edit}
                    onChange={(e) => setSelectedRole({ ...selectedRole, name: e.target.value })}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">Deskripsi</label>
                  <Input
                    type="text"
                    value={selectedRole.description || ""}
                    disabled={!roleCaps.edit}
                    onChange={(e) => setSelectedRole({ ...selectedRole, description: e.target.value })}
                  />
                </div>
              </div>
              {(() => {
                const entriesList: PermissionEntryItem[] =
                  permEntries.length > 0
                    ? permEntries
                    : allPerms.map((id) => ({
                        id,
                        description: "",
                        isSystem: !customPerms.includes(id),
                      }));
                const groups = new Map<string, PermissionEntryItem[]>();
                for (const entry of entriesList) {
                  const mod = entry.id.includes(".") ? entry.id.split(".")[0] : "lainnya";
                  const arr = groups.get(mod) || [];
                  arr.push(entry);
                  groups.set(mod, arr);
                }
                return (
                  <div className="flex flex-col gap-4">
                    {Array.from(groups.entries()).map(([mod, items]) => {
                      const ids = items.map((x) => x.id);
                      const selectedCount = ids.filter((id) => selectedRole.permissions.includes(id)).length;
                      return (
                        <div key={mod} className="rounded-md border border-border bg-bg/50 p-3">
                          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold uppercase tracking-wider text-foreground">{mod}</span>
                              <span className="text-[11px] text-faint">({selectedCount}/{items.length})</span>
                            </div>
                            {roleCaps.edit && (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const merged = [...new Set([...selectedRole.permissions, ...ids])];
                                    setSelectedRole({ ...selectedRole, permissions: merged });
                                  }}
                                  className="rounded border border-border bg-surface px-2 py-0.5 text-[10px] font-medium text-muted hover:text-foreground"
                                >
                                  Pilih Semua
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const filtered = selectedRole.permissions.filter((x) => !ids.includes(x));
                                    setSelectedRole({ ...selectedRole, permissions: filtered });
                                  }}
                                  className="rounded border border-border bg-surface px-2 py-0.5 text-[10px] font-medium text-muted hover:text-foreground"
                                >
                                  Kosongkan
                                </button>
                              </div>
                            )}
                          </div>
                          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                            {items.map((entry) => {
                              const checked = selectedRole.permissions.includes(entry.id);
                              return (
                                <div key={entry.id} className="flex items-start justify-between gap-1.5 rounded-md border border-border bg-surface px-2.5 py-2 text-xs text-foreground">
                                  <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2">
                                    <input
                                      type="checkbox"
                                      className="mt-0.5 shrink-0"
                                      checked={checked}
                                      disabled={!roleCaps.edit}
                                      onChange={(e) => {
                                        const next = e.target.checked
                                          ? [...selectedRole.permissions, entry.id]
                                          : selectedRole.permissions.filter((x) => x !== entry.id);
                                        setSelectedRole({ ...selectedRole, permissions: next });
                                      }}
                                    />
                                    <div className="min-w-0 flex-1">
                                      <div className="truncate font-mono text-[11px] font-medium">{entry.id}</div>
                                      {entry.description && (
                                        <div className="mt-0.5 line-clamp-2 text-[10px] leading-tight text-faint">{entry.description}</div>
                                      )}
                                    </div>
                                  </label>
                                  <div className="flex shrink-0 items-center gap-1 pt-0.5">
                                    {permCaps.edit && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setEditAclTarget({
                                            oldId: entry.id,
                                            newId: entry.id,
                                            description: entry.description || "",
                                            isSystem: entry.isSystem,
                                          })
                                        }
                                        title="Edit permission"
                                        className="text-faint hover:text-foreground"
                                      >
                                        <Pencil className="size-3" />
                                      </button>
                                    )}
                                    {!entry.isSystem && permCaps.delete && (
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteAcl(entry.id)}
                                        title="Hapus permission custom"
                                        className="text-faint hover:text-destructive"
                                      >
                                        <Trash2 className="size-3" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
              {roleCaps.edit && (
                <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
                  <Button type="button" size="sm" onClick={saveRole} disabled={savingRole}>
                    {savingRole ? (
                      <>
                        <Loader2 className="size-3.5 animate-spin" />
                        Menyimpan...
                      </>
                    ) : (
                      "Simpan Role"
                    )}
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === "settings" && canSettings && (() => {
        const allProviders = settings.aiProviders || [];
        const allModels = settings.aiModels || [];
        const activeProvidersCount = allProviders.filter((x) => x.status === "active").length;
        const activeModelsCount = allModels.filter((x) => x.active).length;
        const localEngineOn = settings.enableLocalAiEngine !== false;
        const directApiOn = settings.enableDirectAiApi !== false;

        const filteredProviders = allProviders.filter((prov) => {
          if (providerStatusFilter !== "ALL" && prov.status !== providerStatusFilter) return false;
          if (providerSearch.trim()) {
            const q = providerSearch.trim().toLowerCase();
            return (
              prov.id.toLowerCase().includes(q) ||
              prov.name.toLowerCase().includes(q) ||
              prov.baseUrl.toLowerCase().includes(q) ||
              prov.envKey.toLowerCase().includes(q)
            );
          }
          return true;
        });
        const totalProviders = filteredProviders.length;
        const safeProviderPage = Math.min(providerPage, Math.max(1, Math.ceil(totalProviders / providerPageSize)));
        const pagedProviders = filteredProviders.slice((safeProviderPage - 1) * providerPageSize, safeProviderPage * providerPageSize);

        const modelProvidersList = Array.from(new Set(allModels.map((m) => m.provider).filter(Boolean)));
        const filteredModels = allModels.filter((m) => {
          if (modelProviderFilter !== "ALL" && m.provider !== modelProviderFilter) return false;
          if (modelStatusFilter === "active" && !m.active) return false;
          if (modelStatusFilter === "inactive" && m.active) return false;
          if (modelSearch.trim()) {
            const q = modelSearch.trim().toLowerCase();
            return (
              m.model.toLowerCase().includes(q) ||
              m.provider.toLowerCase().includes(q) ||
              m.type.toLowerCase().includes(q) ||
              (m.notes || "").toLowerCase().includes(q)
            );
          }
          return true;
        });
        const totalModels = filteredModels.length;
        const safeModelPage = Math.min(modelPage, Math.max(1, Math.ceil(totalModels / modelPageSize)));
        const pagedModels = filteredModels.slice((safeModelPage - 1) * modelPageSize, safeModelPage * modelPageSize);

        return (
        <div className="flex flex-col gap-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-md border border-border bg-surface p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-faint">Kebijakan Engine AI</div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <Badge tone={localEngineOn ? "good" : "muted"}>
                  Local CLI: {localEngineOn ? "Aktif" : "Mati"}
                </Badge>
                <Badge tone={directApiOn ? "good" : "muted"}>
                  Direct API: {directApiOn ? "Aktif" : "Mati"}
                </Badge>
              </div>
            </div>
            <div className="rounded-md border border-border bg-surface p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-faint">Model Default</div>
              <div className="mt-1.5 truncate font-mono text-sm font-semibold text-foreground">
                {settings.defaultModel || "-"}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-muted">
                Provider: {settings.defaultProvider || "-"}
              </div>
            </div>
            <div className="rounded-md border border-border bg-surface p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-faint">Provider AI</div>
              <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-foreground">
                {activeProvidersCount} <span className="text-xs font-normal text-faint">/ {allProviders.length}</span>
              </div>
              <div className="mt-0.5 text-[11px] text-muted">Provider berstatus Active</div>
            </div>
            <div className="rounded-md border border-border bg-surface p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-faint">Model Production</div>
              <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-foreground">
                {activeModelsCount} <span className="text-xs font-normal text-faint">/ {allModels.length}</span>
              </div>
              <div className="mt-0.5 text-[11px] text-muted">Siap dipilih user</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1 border-b border-border pb-2">
            <button
              type="button"
              onClick={() => setSettingsSubTab("engines")}
              className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                settingsSubTab === "engines"
                  ? "bg-foreground text-background"
                  : "text-muted hover:bg-surface-hover hover:text-foreground"
              }`}
            >
              Engine &amp; Pengaturan Umum
            </button>
            <button
              type="button"
              onClick={() => setSettingsSubTab("providers")}
              className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                settingsSubTab === "providers"
                  ? "bg-foreground text-background"
                  : "text-muted hover:bg-surface-hover hover:text-foreground"
              }`}
            >
              Master Provider ({allProviders.length})
            </button>
            <button
              type="button"
              onClick={() => setSettingsSubTab("models")}
              className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                settingsSubTab === "models"
                  ? "bg-foreground text-background"
                  : "text-muted hover:bg-surface-hover hover:text-foreground"
              }`}
            >
              Master Model ({allModels.length})
            </button>
          </div>

          {settingsSubTab === "engines" && (
            <div className="flex flex-col gap-5">
              <div className="rounded-md border border-border bg-surface p-5">
                <div className="mb-4">
                  <h2 className="text-base font-semibold text-foreground">Kontrol Engine AI Global</h2>
                  <p className="text-xs text-faint">
                    Tentukan mode eksekusi AI yang diizinkan untuk seluruh user. Minimal satu engine harus tetap aktif.
                  </p>
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="flex flex-col justify-between gap-3 rounded-md border border-border bg-bg p-4">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-foreground">Local AI Engine (CLI)</span>
                        <Badge tone={localEngineOn ? "good" : "muted"}>
                          {localEngineOn ? "Aktif" : "Nonaktif"}
                        </Badge>
                      </div>
                      <p className="text-xs leading-relaxed text-muted">
                        Menjalankan CLI lokal (Claude Code, Codex, Gemini CLI, dll.) di server. Jika dimatikan, menu pemilihan AI Engine di halaman AI &amp; Usage disembunyikan dan seluruh fitur AI otomatis memakai Direct AI API.
                      </p>
                    </div>
                    {settingsCaps.edit && (
                      <div className="flex items-center justify-between border-t border-border pt-3">
                        <span className="text-[11px] text-faint">
                          {!directApiOn && localEngineOn ? "Tidak bisa dimatikan saat Direct API mati" : "Berlaku untuk seluruh user"}
                        </span>
                        <Button
                          type="button"
                          variant={localEngineOn ? "outline" : "primary"}
                          size="sm"
                          disabled={localEngineOn && !directApiOn}
                          onClick={() =>
                            persistSettings(
                              { ...settings, enableLocalAiEngine: !localEngineOn },
                              !localEngineOn ? "Local AI Engine diaktifkan." : "Local AI Engine dinonaktifkan. Semua user diarahkan ke Direct AI API.",
                            )
                          }
                        >
                          <Power className="size-3.5" />
                          {localEngineOn ? "Nonaktifkan" : "Aktifkan"}
                        </Button>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col justify-between gap-3 rounded-md border border-border bg-bg p-4">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-foreground">Direct AI API (ENV / Per-User Key)</span>
                        <Badge tone={directApiOn ? "good" : "muted"}>
                          {directApiOn ? "Aktif" : "Nonaktif"}
                        </Badge>
                      </div>
                      <p className="text-xs leading-relaxed text-muted">
                        Memanggil API provider secara langsung (Gemini, OpenAI, Anthropic, OpenRouter, atau provider custom) dengan pencatatan token &amp; estimasi biaya otomatis.
                      </p>
                    </div>
                    {settingsCaps.edit && (
                      <div className="flex items-center justify-between border-t border-border pt-3">
                        <span className="text-[11px] text-faint">
                          {!localEngineOn && directApiOn ? "Tidak bisa dimatikan saat Local CLI mati" : "Berlaku untuk seluruh user"}
                        </span>
                        <Button
                          type="button"
                          variant={directApiOn ? "outline" : "primary"}
                          size="sm"
                          disabled={directApiOn && !localEngineOn}
                          onClick={() =>
                            persistSettings(
                              { ...settings, enableDirectAiApi: !directApiOn },
                              !directApiOn ? "Direct AI API diaktifkan." : "Direct AI API dinonaktifkan.",
                            )
                          }
                        >
                          <Power className="size-3.5" />
                          {directApiOn ? "Nonaktifkan" : "Aktifkan"}
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <form onSubmit={saveSettings} className="flex flex-col gap-5 rounded-md border border-border bg-surface p-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <h2 className="text-base font-semibold text-foreground">Pengaturan Umum Sistem</h2>
                    <p className="mt-0.5 text-xs text-faint">
                      Konfigurasi default model AI, batas langkah agent, dan kebijakan registrasi user baru.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={settings.allowRegistration ? "good" : "muted"}>
                      Registrasi: {settings.allowRegistration ? "Dibuka" : "Ditutup"}
                    </Badge>
                    <Badge variant="outline">
                      Role Default: {settings.defaultRole || "operator"}
                    </Badge>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-faint">
                    Konfigurasi AI &amp; Batas Eksekusi
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-muted">Provider Default</label>
                      <SearchableSelect
                        value={settings.defaultProvider || ""}
                        disabled={!settingsCaps.edit}
                        onChange={(val) => {
                          const firstModel = activeModels.find((m) => m.provider === val);
                          setSettings({
                            ...settings,
                            defaultProvider: val,
                            ...(firstModel ? { defaultModel: firstModel.model } : {}),
                          });
                        }}
                        options={[
                          ...(settings.aiProviders || []).map((p) => ({
                            value: p.id,
                            label: p.name || p.id,
                            description: p.baseUrl || undefined,
                            badge: p.status === "active" ? "Active" : "Draft",
                          })),
                          ...(settings.defaultProvider && !(settings.aiProviders || []).some((p) => p.id === settings.defaultProvider)
                            ? [{ value: settings.defaultProvider, label: settings.defaultProvider }]
                            : []),
                        ]}
                        placeholder="Pilih provider default..."
                        searchPlaceholder="Cari provider..."
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-muted">Model Default (Active)</label>
                      <SearchableSelect
                        value={settings.defaultModel || ""}
                        disabled={!settingsCaps.edit}
                        onChange={(val) => {
                          const hit = activeModels.find((x) => x.model === val);
                          setSettings({
                            ...settings,
                            defaultModel: val,
                            ...(hit ? { defaultProvider: hit.provider } : {}),
                          });
                        }}
                        options={activeModels.map((m) => ({
                          value: m.model,
                          label: `${m.provider} / ${m.model}`,
                          description: m.notes || `Tipe: ${m.type}`,
                          badge: m.provider,
                        }))}
                        placeholder="Pilih model aktif..."
                        searchPlaceholder="Cari model..."
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-muted">Max Agent Steps</label>
                      <Input
                        type="number"
                        min={1}
                        max={64}
                        disabled={!settingsCaps.edit}
                        value={settings.maxAgentSteps ?? 16}
                        onChange={(e) => setSettings({ ...settings, maxAgentSteps: Number(e.target.value) || 16 })}
                      />
                      <p className="mt-1 text-[11px] text-faint">Batas maksimum iterasi langkah agent per tugas (1-64).</p>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-muted">Default Max CV Pages</label>
                      <Input
                        type="number"
                        min={1}
                        max={20}
                        disabled={!settingsCaps.edit}
                        value={settings.defaultMaxCvPages ?? 2}
                        onChange={(e) => {
                          const n = Number(e.target.value);
                          setSettings({ ...settings, defaultMaxCvPages: Number.isInteger(n) && n >= 1 && n <= 20 ? n : 2 });
                        }}
                      />
                      <p className="mt-1 text-[11px] text-faint">Batas halaman PDF CV bawaan untuk user baru (1-20).</p>
                    </div>
                  </div>
                </div>

                <div className="space-y-3 border-t border-border pt-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-faint">
                    Kebijakan Registrasi &amp; Akses User Baru
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-muted">Role Default Registrasi</label>
                    <SearchableSelect
                      value={settings.defaultRole || "operator"}
                      disabled={!settingsCaps.edit}
                      onChange={(val) => setSettings({ ...settings, defaultRole: val })}
                      options={(roles.length > 0 ? roles : rolesList).map((r) => ({
                        value: r.id,
                        label: `${r.name} (${r.id})`,
                        description: r.description || undefined,
                      }))}
                      placeholder="Pilih Role default..."
                      searchPlaceholder="Cari role RBAC..."
                    />
                    <p className="mt-1 text-[11px] text-faint">
                      Role RBAC yang otomatis diberikan saat user mendaftar mandiri di halaman Login.
                    </p>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-border bg-bg p-3 transition-colors hover:border-foreground/30">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        disabled={!settingsCaps.edit}
                        checked={Boolean(settings.allowCustomModel)}
                        onChange={(e) => setSettings({ ...settings, allowCustomModel: e.target.checked })}
                      />
                      <span>
                        <span className="block text-xs font-medium text-foreground">Izinkan Custom Model</span>
                        <span className="mt-0.5 block text-[11px] text-faint">
                          User dapat menambahkan model di luar daftar master aktif.
                        </span>
                      </span>
                    </label>
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-border bg-bg p-3 transition-colors hover:border-foreground/30">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        disabled={!settingsCaps.edit}
                        checked={Boolean(settings.allowRegistration)}
                        onChange={(e) => setSettings({ ...settings, allowRegistration: e.target.checked })}
                      />
                      <span>
                        <span className="block text-xs font-medium text-foreground">Buka Registrasi Mandiri</span>
                        <span className="mt-0.5 block text-[11px] text-faint">
                          Tampilkan opsi buat akun baru di halaman Login dengan role default di atas.
                        </span>
                      </span>
                    </label>
                  </div>
                </div>

                {settingsCaps.edit && (
                  <div className="flex justify-end border-t border-border pt-3">
                    <Button type="submit" disabled={savingSettings}>{savingSettings ? <><Loader2 className="size-3.5 animate-spin" />Menyimpan...</> : "Simpan Pengaturan Umum"}</Button>
                  </div>
                )}
              </form>
            </div>
          )}

          {settingsSubTab === "providers" && (
            <div className="flex flex-col gap-4 rounded-md border border-border bg-surface p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-foreground">Master Provider AI</h2>
                  <p className="text-xs text-faint">Kelola URL endpoint provider, format API, ENV key, dan status Active/Draft untuk seluruh user.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    type="search"
                    placeholder="Cari provider / URL / ENV..."
                    value={providerSearch}
                    onChange={(e) => {
                      setProviderSearch(e.target.value);
                      setProviderPage(1);
                    }}
                    className="w-52"
                  />
                  <select
                    value={providerStatusFilter}
                    onChange={(e) => {
                      setProviderStatusFilter(e.target.value as "ALL" | "active" | "draft");
                      setProviderPage(1);
                    }}
                    className="rounded-md border border-border bg-bg px-2.5 py-2 text-xs text-foreground"
                  >
                    <option value="ALL">Semua Status</option>
                    <option value="active">Active</option>
                    <option value="draft">Draft</option>
                  </select>
                  {settingsCaps.create && (
                    <Button type="button" size="sm" onClick={() => setShowAddProvider((v) => !v)}>
                      <Plus className="size-4" /> {showAddProvider ? "Tutup Form" : "Tambah Provider"}
                    </Button>
                  )}
                </div>
              </div>

              {showAddProvider && settingsCaps.create && (
                <form onSubmit={handleAddAiProvider} className="grid gap-3 rounded-md border border-border bg-bg p-4 md:grid-cols-6">
                  <Input
                    type="text"
                    required
                    placeholder="ID / Slug (mis. groq)"
                    value={newProvider.id}
                    onChange={(e) => setNewProvider({ ...newProvider, id: e.target.value })}
                  />
                  <Input
                    type="text"
                    required
                    placeholder="Nama (mis. Groq Cloud)"
                    value={newProvider.name}
                    onChange={(e) => setNewProvider({ ...newProvider, name: e.target.value })}
                  />
                  <Input
                    type="url"
                    required
                    placeholder="Base URL (https://.../v1)"
                    value={newProvider.baseUrl}
                    onChange={(e) => setNewProvider({ ...newProvider, baseUrl: e.target.value })}
                  />
                  <select
                    value={newProvider.apiFormat}
                    onChange={(e) => setNewProvider({ ...newProvider, apiFormat: e.target.value as ProviderFormat })}
                    className="rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground"
                  >
                    <option value="openai-compatible">openai-compatible</option>
                    <option value="gemini">gemini</option>
                    <option value="anthropic">anthropic</option>
                    <option value="openrouter">openrouter</option>
                  </select>
                  <Input
                    type="text"
                    placeholder="Nama Var ENV (opsional)"
                    value={newProvider.envKey}
                    onChange={(e) => setNewProvider({ ...newProvider, envKey: e.target.value })}
                  />
                  <label className="flex items-center gap-2 text-xs text-muted">
                    <input
                      type="checkbox"
                      checked={Boolean(newProvider.useStream)}
                      onChange={(e) => setNewProvider({ ...newProvider, useStream: e.target.checked })}
                      className="size-3.5 rounded border-border"
                    />
                    Streaming Response (stream: true)
                  </label>
                  <div className="flex gap-2">
                    <select
                      value={newProvider.status}
                      onChange={(e) => setNewProvider({ ...newProvider, status: e.target.value as ProviderStatus })}
                      className="rounded-md border border-border bg-surface px-2.5 py-2 text-sm text-foreground"
                    >
                      <option value="active">Active</option>
                      <option value="draft">Draft</option>
                    </select>
                    <Button type="submit" className="shrink-0">
                      Simpan
                    </Button>
                  </div>
                </form>
              )}

              <div className="overflow-x-auto rounded-md border border-border">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border bg-bg text-[11px] uppercase tracking-wider text-faint">
                    <tr>
                      <th className="px-4 py-2.5">Provider</th>
                      <th className="px-4 py-2.5">Base URL</th>
                      <th className="px-4 py-2.5">Format</th>
                      <th className="px-4 py-2.5">ENV Key</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {pagedProviders.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-xs text-faint">
                          Tidak ada provider yang cocok dengan filter.
                        </td>
                      </tr>
                    ) : (
                      pagedProviders.map((prov) => (
                        <tr key={prov.id} className="hover:bg-bg/60">
                          <td className="px-4 py-2.5">
                            <div className="text-xs font-semibold text-foreground">{prov.name}</div>
                            <div className="font-mono text-[11px] text-faint">{prov.id}</div>
                          </td>
                          <td className="px-4 py-2.5 font-mono text-xs text-muted">{prov.baseUrl}</td>
                          <td className="px-4 py-2.5"><div className="flex flex-wrap items-center gap-1.5"><Badge variant="outline">{prov.apiFormat}</Badge>{prov.useStream && <Badge variant="outline">Stream</Badge>}</div></td>
                          <td className="px-4 py-2.5 font-mono text-xs text-faint">{prov.envKey}</td>
                          <td className="px-4 py-2.5">
                            <Badge tone={prov.status === "active" ? "good" : "muted"}>
                              {prov.status === "active" ? "Active" : "Draft"}
                            </Badge>
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="flex items-center justify-end gap-1.5">
                              {settingsCaps.edit && (
                                <>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setEditProvider({ ...prov, notes: prov.notes || "", useStream: Boolean(prov.useStream), originalId: prov.id })}
                                  >
                                    <Pencil className="size-3.5" /> Edit
                                  </Button>
                                  <Button type="button" variant="outline" size="sm" onClick={() => toggleAiProviderStatus(prov.id)}>
                                    {prov.status === "active" ? "Set Draft" : "Set Active"}
                                  </Button>
                                </>
                              )}
                              {settingsCaps.delete && !prov.isBuiltIn && (
                                <Button type="button" variant="destructive" size="sm" onClick={() => deleteAiProvider(prov.id)}>
                                  <Trash2 className="size-3.5" />
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <TablePagination
                page={safeProviderPage}
                totalItems={totalProviders}
                pageSize={providerPageSize}
                onPageChange={setProviderPage}
                onPageSizeChange={setProviderPageSize}
                itemLabel="provider"
              />
            </div>
          )}

          {settingsSubTab === "models" && (
            <div className="flex flex-col gap-4 rounded-md border border-border bg-surface p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-foreground">Master Model AI Dinamis</h2>
                  <p className="text-xs text-faint">Kelola daftar model, tipe AI, model default, dan status Active untuk production.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    type="search"
                    placeholder="Cari model / catatan..."
                    value={modelSearch}
                    onChange={(e) => {
                      setModelSearch(e.target.value);
                      setModelPage(1);
                    }}
                    className="w-48"
                  />
                  <select
                    value={modelProviderFilter}
                    onChange={(e) => {
                      setModelProviderFilter(e.target.value);
                      setModelPage(1);
                    }}
                    className="rounded-md border border-border bg-bg px-2.5 py-2 text-xs text-foreground"
                  >
                    <option value="ALL">Semua Provider</option>
                    {modelProvidersList.map((prov) => (
                      <option key={prov} value={prov}>{prov}</option>
                    ))}
                  </select>
                  <select
                    value={modelStatusFilter}
                    onChange={(e) => {
                      setModelStatusFilter(e.target.value as "ALL" | "active" | "inactive");
                      setModelPage(1);
                    }}
                    className="rounded-md border border-border bg-bg px-2.5 py-2 text-xs text-foreground"
                  >
                    <option value="ALL">Semua Status</option>
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                  {settingsCaps.create && (
                    <Button type="button" size="sm" onClick={() => setShowAddModel((v) => !v)}>
                      <Plus className="size-4" /> {showAddModel ? "Tutup Form" : "Tambah Model"}
                    </Button>
                  )}
                </div>
              </div>

              {showAddModel && settingsCaps.create && (
                <form onSubmit={handleAddAiModel} className="grid gap-3 rounded-md border border-border bg-bg p-4 md:grid-cols-6">
                  <select
                    value={newModel.provider}
                    onChange={(e) => setNewModel({ ...newModel, provider: e.target.value })}
                    className="rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground"
                  >
                    {allProviders.map((prov) => (
                      <option key={prov.id} value={prov.id}>
                        {prov.id} ({prov.status})
                      </option>
                    ))}
                    <option value="custom">custom</option>
                  </select>
                  {newModel.provider === "custom" ? (
                    <Input
                      type="text"
                      required
                      placeholder="Nama provider"
                      value={newModel.customProvider}
                      onChange={(e) => setNewModel({ ...newModel, customProvider: e.target.value })}
                    />
                  ) : (
                    <Input
                      type="text"
                      required
                      placeholder="Model ID (mis. gemini-2.5-pro)"
                      value={newModel.model}
                      onChange={(e) => setNewModel({ ...newModel, model: e.target.value })}
                    />
                  )}
                  {newModel.provider === "custom" && (
                    <Input
                      type="text"
                      required
                      placeholder="Model ID"
                      value={newModel.model}
                      onChange={(e) => setNewModel({ ...newModel, model: e.target.value })}
                    />
                  )}
                  <select
                    value={newModel.type}
                    onChange={(e) => setNewModel({ ...newModel, type: e.target.value })}
                    className="rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground"
                  >
                    <option value="general">general</option>
                    <option value="fast">fast</option>
                    <option value="reasoning">reasoning</option>
                    <option value="cv-tailor">cv-tailor</option>
                    <option value="scan">scan</option>
                  </select>
                  <Input
                    type="text"
                    placeholder="Catatan (opsional)"
                    value={newModel.notes}
                    onChange={(e) => setNewModel({ ...newModel, notes: e.target.value })}
                  />
                  <select
                    value={newModel.active ? "1" : "0"}
                    onChange={(e) => setNewModel({ ...newModel, active: e.target.value === "1" })}
                    className="rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground"
                  >
                    <option value="1">Active (Production)</option>
                    <option value="0">Inactive (Staging)</option>
                  </select>
                  <Button type="submit">
                    Simpan Model
                  </Button>
                </form>
              )}

              <div className="overflow-x-auto rounded-md border border-border">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border bg-bg text-[11px] uppercase tracking-wider text-faint">
                    <tr>
                      <th className="px-4 py-2.5">Provider</th>
                      <th className="px-4 py-2.5">Model ID</th>
                      <th className="px-4 py-2.5">Tipe AI</th>
                      <th className="px-4 py-2.5">Catatan</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {pagedModels.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-xs text-faint">
                          Tidak ada model yang cocok dengan filter.
                        </td>
                      </tr>
                    ) : (
                      pagedModels.map((m) => {
                        const isDef = settings.defaultProvider === m.provider && settings.defaultModel === m.model;
                        return (
                          <tr key={m.id} className="hover:bg-bg/60">
                            <td className="px-4 py-2.5 font-mono text-xs font-semibold text-foreground">{m.provider}</td>
                            <td className="px-4 py-2.5 font-mono text-xs text-foreground">
                              {m.model} {isDef && <Badge variant="default" className="ml-1">Default</Badge>}
                            </td>
                            <td className="px-4 py-2.5"><Badge variant="outline">{m.type}</Badge></td>
                            <td className="px-4 py-2.5 text-xs text-faint">{m.notes || "-"}</td>
                            <td className="px-4 py-2.5">
                              <Badge tone={m.active ? "good" : "muted"}>
                                {m.active ? "Active (Production)" : "Inactive"}
                              </Badge>
                            </td>
                            <td className="px-4 py-2.5">
                              <div className="flex items-center justify-end gap-1.5">
                                {settingsCaps.edit && (
                                  <>
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      onClick={() => setEditModel({ ...m, notes: m.notes || "", originalId: m.id })}
                                    >
                                      <Pencil className="size-3.5" /> Edit
                                    </Button>
                                    <Button type="button" variant="outline" size="sm" onClick={() => toggleAiModelActive(m.id)}>
                                      {m.active ? "Set Inactive" : "Set Active"}
                                    </Button>
                                    {!isDef && m.active && (
                                      <Button type="button" variant="outline" size="sm" onClick={() => setDefaultAiModel(m)}>
                                        Jadikan Default
                                      </Button>
                                    )}
                                  </>
                                )}
                                {settingsCaps.delete && (
                                  <Button type="button" variant="destructive" size="sm" onClick={() => deleteAiModel(m.id)}>
                                    <Trash2 className="size-3.5" />
                                  </Button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              <TablePagination
                page={safeModelPage}
                totalItems={totalModels}
                pageSize={modelPageSize}
                onPageChange={setModelPage}
                onPageSizeChange={setModelPageSize}
                itemLabel="model"
              />
            </div>
          )}
          <SelfHealPanel canRead={canSelfHealRead} canUpdate={canSelfHealUpdate} availableModels={allModels} defaultModel={settings.defaultModel} />
        </div>
        );
      })()}

      {tab === "logs" && canLogs && (() => {
        const categories = ["ALL", ...logCategories];
        async function handleClearLogs() {
          if (!(await confirmAction({ title: "Hapus Semua Traffic Logs?", text: "Seluruh riwayat traffic & activity logs akan dihapus.", confirmText: "Ya, Hapus Semua", danger: true }))) return;
          setClearingLogs(true);
          try {
            const r = await busyFetch("/api/admin/logs", { method: "DELETE" });
            if (r.ok) {
              setMsg({ text: "Traffic logs berhasil dibersihkan.", tone: "ok" });
              await loadLogsPage(1, logPageSize, logQuery, logCategory, logMethod);
            } else {
              setMsg({ text: "Gagal menghapus traffic logs.", tone: "error" });
            }
          } finally {
            setClearingLogs(false);
          }
        }
        return (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="search"
                value={logQuery}
                onChange={(e) => {
                  const v = e.target.value;
                  setLogQuery(v);
                  void loadLogsPage(1, logPageSize, v, logCategory, logMethod);
                }}
                placeholder="Cari user, IP, endpoint, atau detail aktivitas..."
                className="max-w-xs"
              />
              <select
                value={logCategory}
                onChange={(e) => {
                  const v = e.target.value;
                  setLogCategory(v);
                  void loadLogsPage(1, logPageSize, logQuery, v, logMethod);
                }}
                className="rounded-md border border-border bg-surface px-3 py-2 text-xs text-foreground"
              >
                {categories.map((c) => (
                  <option key={c} value={c}>{c === "ALL" ? "Semua Kategori" : c}</option>
                ))}
              </select>
              <select
                value={logMethod}
                onChange={(e) => {
                  const v = e.target.value;
                  setLogMethod(v);
                  void loadLogsPage(1, logPageSize, logQuery, logCategory, v);
                }}
                className="rounded-md border border-border bg-surface px-3 py-2 text-xs text-foreground"
              >
                {["ALL", "GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => (
                  <option key={m} value={m}>{m === "ALL" ? "Semua Method" : m}</option>
                ))}
              </select>
              <select
                value={logPageSize}
                onChange={(e) => {
                  const s = Number(e.target.value) || 10;
                  setLogPageSize(s);
                  void loadLogsPage(1, s, logQuery, logCategory, logMethod);
                }}
                className="rounded-md border border-border bg-surface px-3 py-2 text-xs text-foreground"
              >
                {[10, 25, 50, 100].map((s) => (
                  <option key={s} value={s}>{s} / hal</option>
                ))}
              </select>
              <span className="text-xs text-muted">{logTotal} log</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={logsLoading}
                onClick={() => void loadLogsPage(logPage, logPageSize, logQuery, logCategory, logMethod)}
              >
                {logsLoading ? "Memuat..." : "Refresh"}
              </Button>
              {canLogsDelete && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={clearingLogs}
                  onClick={handleClearLogs}
                  className="ml-auto text-destructive hover:border-destructive/40"
                >
                  <Trash2 className="size-3.5" /> {clearingLogs ? "Menghapus..." : "Bersihkan Log"}
                </Button>
              )}
            </div>
            {logsError && (
              <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {logsError}
              </div>
            )}
            <div className="overflow-x-auto rounded-md border border-border bg-surface">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-bg uppercase text-faint">
                  <tr>
                    <th className="px-3 py-2.5">Waktu</th>
                    <th className="px-3 py-2.5">User</th>
                    <th className="px-3 py-2.5">IP</th>
                    <th className="px-3 py-2.5">Kategori</th>
                    <th className="px-3 py-2.5">Path</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {logs.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-3 py-6 text-center text-muted">
                        {logsLoading ? "Memuat traffic log..." : "Belum ada aktivitas yang cocok."}
                      </td>
                    </tr>
                  ) : logs.map((l, i) => (
                    <tr key={i}>
                      <td className="px-3 py-2 whitespace-nowrap text-faint">{formatDateTimeDisplay(l.ts, { withSeconds: true, showTzLabel: true })}</td>
                      <td className="px-3 py-2 font-medium text-foreground">
                        <span>{l.username}</span>
                        {l.authType === "api_token" && (
                          <Badge variant="outline" className="ml-1.5 font-mono text-[10px]">Token: {l.tokenName || "API"}</Badge>
                        )}
                      </td>
                      <td className="px-3 py-2 text-faint">{l.ip}</td>
                      <td className="px-3 py-2"><Badge variant="outline">{l.category}</Badge></td>
                      <td className="px-3 py-2 font-mono text-foreground">{l.method} {l.path}</td>
                      <td className="px-3 py-2 font-mono whitespace-nowrap">
                        <Badge tone={l.status >= 500 ? "bad" : l.status >= 400 ? "warn" : "good"}>{l.status}</Badge>
                        {typeof l.durationMs === "number" && <span className="ml-1.5 text-[11px] text-faint">{l.durationMs}ms</span>}
                      </td>
                      <td className="px-3 py-2 text-faint">
                        <div>{l.detail}</div>
                        {l.requestId && (
                          <div className="mt-0.5 flex items-center gap-2 font-mono text-[10px] text-faint">
                            <span>{l.requestId}</span>
                            {l.status >= 500 && canErrorsRead && (
                              <Link
                                href={`/admin/errors?requestId=${encodeURIComponent(l.requestId)}`}
                                className="text-brand-text underline hover:opacity-80"
                              >
                                Trace
                              </Link>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
              <span className="inline-flex items-center gap-2">
                <span>Halaman {logPage} dari {logTotalPages} (Total {logTotal} log)</span>
                {logsLoading && (
                  <span className="inline-flex items-center gap-1 text-brand-text" aria-live="polite">
                    <Loader2 className="size-3 animate-spin" />
                    Memuat...
                  </span>
                )}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={logsLoading || logPage <= 1}
                  onClick={() => void loadLogsPage(logPage - 1, logPageSize, logQuery, logCategory, logMethod)}
                >
                  Sebelumnya
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={logsLoading || logPage >= logTotalPages}
                  onClick={() => void loadLogsPage(logPage + 1, logPageSize, logQuery, logCategory, logMethod)}
                >
                  Berikutnya
                </Button>
              </div>
            </div>
          </div>
        );
      })()}

      {tab === "errors" && perms !== null && (() => {
        async function handleClearErrors() {
          if (!(await confirmAction({ title: "Hapus Semua Error Logs?", text: "Seluruh error trace logs akan dihapus.", confirmText: "Ya, Hapus Semua", danger: true }))) return;
          const r = await busyFetch("/api/admin/errors", { method: "DELETE" });
          if (r.ok) {
            setMsg({ text: "Error trace logs berhasil dibersihkan.", tone: "ok" });
            await loadErrorLogsPage(1, errPageSize, errQuery, errSource);
          } else {
            setMsg({ text: "Gagal menghapus error trace logs.", tone: "error" });
          }
        }
        async function handleFlushSpool() {
          const r = await busyFetch("/api/admin/errors", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "flush_spool" }),
          });
          if (r.ok) {
            const d = await r.json();
            setMsg({ text: `Spool flush selesai: ${d.flushed} dikirim, ${d.remaining} tersisa.`, tone: "ok" });
            await loadErrorLogsPage(errPage, errPageSize, errQuery, errSource);
          }
        }
        if (!canErrorsRead) {
          return (
            <Alert variant="destructive">
              <AlertDescription>Akses ditolak: butuh izin admin.errors.read untuk melihat Error Logs & Trace.</AlertDescription>
            </Alert>
          );
        }
        return (
          <div className="flex flex-col gap-4">
                {canErrorsSanitizeRead && (
                  <div className="flex items-center gap-1 border-b border-border">
                    <button
                      type="button"
                      onClick={() => setErrSubTab("logs")}
                      className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors ${errSubTab === "logs" ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
                    >
                      Error Logs
                    </button>
                    <button
                      type="button"
                      onClick={() => setErrSubTab("sanitize")}
                      className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors ${errSubTab === "sanitize" ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
                    >
                      Filter Sensor Data Sensitif
                    </button>
                  </div>
                )}
                {errSubTab === "sanitize" && canErrorsSanitizeRead ? (
                  <LogSanitizerPanel canRead={canErrorsSanitizeRead} canUpdate={canErrorsSanitizeUpdate} />
                ) : (
                <>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    type="search"
                    value={errQuery}
                    onChange={(e) => {
                      const v = e.target.value;
                      setErrQuery(v);
                      void loadErrorLogsPage(1, errPageSize, v, errSource);
                    }}
                    placeholder="Cari request_id, user, file, endpoint, atau error..."
                    className="max-w-xs"
                  />
                  <select
                    value={errSource}
                    onChange={(e) => {
                      const v = e.target.value;
                      setErrSource(v);
                      void loadErrorLogsPage(1, errPageSize, errQuery, v);
                    }}
                    className="rounded-md border border-border bg-surface px-3 py-2 text-xs text-foreground"
                  >
                    {["ALL", ...errSources].map((s) => (
                      <option key={s} value={s}>{s === "ALL" ? "Semua Source" : s}</option>
                    ))}
                  </select>
                  <select
                    value={errPageSize}
                    onChange={(e) => {
                      const s = Number(e.target.value) || 10;
                      setErrPageSize(s);
                      void loadErrorLogsPage(1, s, errQuery, errSource);
                    }}
                    className="rounded-md border border-border bg-surface px-3 py-2 text-xs text-foreground"
                  >
                    {[10, 25, 50, 100].map((s) => (
                      <option key={s} value={s}>{s} / hal</option>
                    ))}
                  </select>
                  <span className="text-xs text-muted">{errTotal} error</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={errLoading}
                    onClick={() => void loadErrorLogsPage(errPage, errPageSize, errQuery, errSource)}
                  >
                    {errLoading ? "Memuat..." : "Refresh"}
                  </Button>
                  {errSpoolPending > 0 && canErrorsSpool && (
                    <Button type="button" variant="outline" size="sm" onClick={handleFlushSpool}>
                      Flush Spool ({errSpoolPending})
                    </Button>
                  )}
                  {canErrorsDelete && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleClearErrors}
                      className="ml-auto text-destructive hover:border-destructive/40"
                    >
                      <Trash2 className="size-3.5" /> Bersihkan Error
                    </Button>
                  )}
                </div>
                {errError && (
                  <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                    {errError}
                  </div>
                )}
                <div className="overflow-x-auto rounded-md border border-border bg-surface">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border bg-bg uppercase text-faint">
                      <tr>
                        <th className="px-3 py-2.5">Waktu</th>
                        <th className="px-3 py-2.5">Request ID</th>
                        <th className="px-3 py-2.5">User</th>
                        <th className="px-3 py-2.5">Source</th>
                        <th className="px-3 py-2.5">Endpoint</th>
                        <th className="px-3 py-2.5">Lokasi (File:Line)</th>
                        <th className="px-3 py-2.5">Pesan Error</th>
                        <th className="px-3 py-2.5 text-right">Trace</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {errLogs.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="px-3 py-6 text-center text-muted">
                            {errLoading ? "Memuat error logs..." : "Belum ada error trace yang tercatat."}
                          </td>
                        </tr>
                      ) : errLogs.map((e, idx) => (
                        <tr key={idx}>
                          <td className="px-3 py-2 whitespace-nowrap text-faint">{formatDateTimeDisplay(e.ts, { withSeconds: true, showTzLabel: true })}</td>
                          <td className="px-3 py-2 font-mono text-[11px] text-faint">{e.requestId || "-"}</td>
                          <td className="px-3 py-2 font-medium text-foreground">{e.username}</td>
                          <td className="px-3 py-2"><Badge variant="outline">{e.source}</Badge></td>
                          <td className="px-3 py-2 font-mono text-foreground">{e.method} {e.path}</td>
                          <td className="px-3 py-2 font-mono text-[11px] text-faint">
                            {e.fileName ? `${e.fileName}${e.lineNumber ? `:${e.lineNumber}` : ""}${e.columnNumber ? `:${e.columnNumber}` : ""}` : "-"}
                          </td>
                          <td className="max-w-xs truncate px-3 py-2 text-destructive">{e.errorMessage}</td>
                          <td className="px-3 py-2 text-right">
                            <Button type="button" variant="outline" size="sm" onClick={() => setSelectedErr(e)}>
                              Detail
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                  <span className="inline-flex items-center gap-2">
                    <span>Halaman {errPage} dari {errTotalPages} (Total {errTotal} error)</span>
                    {errLoading && (
                      <span className="inline-flex items-center gap-1 text-brand-text" aria-live="polite">
                        <Loader2 className="size-3 animate-spin" />
                        Memuat...
                      </span>
                    )}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={errLoading || errPage <= 1}
                      onClick={() => void loadErrorLogsPage(errPage - 1, errPageSize, errQuery, errSource)}
                    >
                      Sebelumnya
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={errLoading || errPage >= errTotalPages}
                      onClick={() => void loadErrorLogsPage(errPage + 1, errPageSize, errQuery, errSource)}
                    >
                      Berikutnya
                    </Button>
                  </div>
                </div>
                <Modal isOpen={Boolean(selectedErr)} onClose={() => setSelectedErr(null)} labelledBy="err-trace-modal-title" panelClassName="max-w-3xl">
                  {selectedErr && (
                    <div className="flex flex-col gap-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
                        <h3 id="err-trace-modal-title" className="text-sm font-semibold text-foreground">
                          Error Trace ({selectedErr.errorName})
                        </h3>
                        <Button type="button" variant="outline" size="sm" onClick={() => setSelectedErr(null)}>Tutup</Button>
                      </div>
                      <div className="grid gap-2 rounded-md border border-border bg-bg p-3 sm:grid-cols-2">
                        <div><span className="text-faint">Request ID:</span> <span className="font-mono">{selectedErr.requestId || "-"}</span></div>
                        <div><span className="text-faint">Waktu:</span> {formatDateTimeDisplay(selectedErr.ts, { withSeconds: true, showTzLabel: true })}</div>
                        <div><span className="text-faint">User / IP:</span> {selectedErr.username} ({selectedErr.ip})</div>
                        <div><span className="text-faint">Source / Status:</span> {selectedErr.source} ({selectedErr.status})</div>
                        <div className="sm:col-span-2"><span className="text-faint">Endpoint:</span> <span className="font-mono">{selectedErr.method} {selectedErr.path}</span></div>
                        <div className="sm:col-span-2">
                          <span className="text-faint">Lokasi:</span>{" "}
                          <span className="font-mono text-foreground">
                            {selectedErr.fileName || "-"}
                            {selectedErr.lineNumber ? `:${selectedErr.lineNumber}` : ""}
                            {selectedErr.columnNumber ? `:${selectedErr.columnNumber}` : ""}
                            {selectedErr.functionName ? ` (${selectedErr.functionName})` : ""}
                          </span>
                        </div>
                      </div>
                      <div>
                        <div className="mb-1 font-semibold text-foreground">Pesan Error</div>
                        <div className="rounded-md border border-destructive/40 bg-destructive/10 p-2.5 font-mono text-destructive">{selectedErr.errorMessage}</div>
                      </div>
                      {selectedErr.stackTrace && (
                        <div>
                          <div className="mb-1 font-semibold text-foreground">Stack Trace</div>
                          <pre className="max-h-60 overflow-auto rounded-md border border-border bg-bg p-3 font-mono text-[11px] text-muted">{selectedErr.stackTrace}</pre>
                        </div>
                      )}
                      {selectedErr.contextJson && (
                        <div>
                          <div className="mb-1 font-semibold text-foreground">Context</div>
                          <pre className="max-h-32 overflow-auto rounded-md border border-border bg-bg p-3 font-mono text-[11px] text-muted">{selectedErr.contextJson}</pre>
                        </div>
                      )}
                    </div>
                  )}
                </Modal>
                </>
                )}
              </div>
        );
      })()}

      <Modal isOpen={Boolean(detailUser)} onClose={() => setDetailUser(null)} labelledBy="user-detail-title" panelClassName="max-w-md">
        {detailUser && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h2 id="user-detail-title" className="text-base font-semibold text-foreground">
                  Detail Pengguna ({caps.detail === "full" ? "Full" : "Minimalist"})
                </h2>
                <p className="text-xs text-faint">@{detailUser.username}</p>
              </div>
              <Badge tone={detailUser.active ? "good" : "bad"}>{detailUser.active ? "Aktif" : "Nonaktif"}</Badge>
            </div>
            <div className="flex flex-col gap-2 text-sm">
              <div className="flex justify-between"><span className="text-faint">Nama</span><span className="font-medium text-foreground">{detailUser.displayName}</span></div>
              <div className="flex justify-between"><span className="text-faint">Role</span><span className="font-medium text-foreground">{detailUser.roleName}</span></div>
              {caps.detail === "full" && (
                <>
                  <div className="flex justify-between"><span className="text-faint">Dibuat</span><span className="text-foreground">{formatDateTimeDisplay(detailUser.createdAt, { showTzLabel: true })}</span></div>
                  <div className="flex justify-between"><span className="text-faint">Login Terakhir</span><span className="text-foreground">{formatDateTimeDisplay(detailUser.lastLoginAt, { showTzLabel: true })}</span></div>
                  {detailUser.workspaceStats && (
                    <>
                      <div className="flex justify-between"><span className="text-faint">Lamaran</span><span className="font-mono text-foreground">{detailUser.workspaceStats.appCount}</span></div>
                      <div className="flex justify-between"><span className="text-faint">Reports / Docs</span><span className="font-mono text-foreground">{detailUser.workspaceStats.reportCount} / {detailUser.workspaceStats.docCount}</span></div>
                      <div className="flex flex-col gap-1 pt-1">
                        <span className="text-xs text-faint">API Keys Terpasang</span>
                        <div className="flex flex-wrap gap-1">
                          {detailUser.workspaceStats.envKeys.length > 0
                            ? detailUser.workspaceStats.envKeys.map((k) => <Badge key={k} variant="outline">{k}</Badge>)
                            : <span className="text-xs text-faint">Belum ada</span>}
                        </div>
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
            <div className="flex justify-end">
              <Button type="button" variant="outline" size="sm" onClick={() => setDetailUser(null)}>Tutup</Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal isOpen={Boolean(editUser)} onClose={() => setEditUser(null)} labelledBy="user-edit-title" panelClassName="max-w-md">
        {editUser && (
          <form onSubmit={handleSaveEditUser} className="flex flex-col gap-4">
            <h2 id="user-edit-title" className="text-base font-semibold text-foreground">
              Edit &amp; Reset Password (@{editUser.username})
            </h2>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Nama Tampilan</label>
              <Input
                type="text"
                required
                value={editUser.displayName}
                onChange={(e) => setEditUser({ ...editUser, displayName: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Password Baru (opsional, min 6 karakter)</label>
              <Input
                type="password"
                placeholder="Kosongkan jika tidak mengubah password"
                value={editUser.password}
                onChange={(e) => setEditUser({ ...editUser, password: e.target.value })}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setEditUser(null)}>Batal</Button>
              <Button type="submit" size="sm">Simpan Perubahan</Button>
            </div>
          </form>
        )}
      </Modal>
      <Modal isOpen={showCreateRole} onClose={() => setShowCreateRole(false)} labelledBy="role-create-title" panelClassName="max-w-md">
        <form onSubmit={handleCreateRole} className="flex flex-col gap-3">
          <h2 id="role-create-title" className="text-base font-semibold text-foreground">Tambah Role Baru</h2>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted">ID Role (huruf kecil, tanpa spasi)</label>
            <Input
              type="text"
              required
              placeholder="mis. reviewer"
              value={newRoleForm.id}
              onChange={(e) => setNewRoleForm({ ...newRoleForm, id: e.target.value })}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted">Nama Role</label>
            <Input
              type="text"
              required
              placeholder="mis. Reviewer"
              value={newRoleForm.name}
              onChange={(e) => setNewRoleForm({ ...newRoleForm, name: e.target.value })}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted">Deskripsi (opsional)</label>
            <Input
              type="text"
              value={newRoleForm.description}
              onChange={(e) => setNewRoleForm({ ...newRoleForm, description: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setShowCreateRole(false)}>Batal</Button>
            <Button type="submit" size="sm">Buat Role</Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={Boolean(editProvider)} onClose={() => setEditProvider(null)} labelledBy="provider-edit-title" panelClassName="max-w-lg max-h-[90vh] overflow-y-auto">
        {editProvider && (
          <form onSubmit={handleSaveEditProvider} className="flex flex-col gap-3">
            <h2 id="provider-edit-title" className="text-base font-semibold text-foreground">
              Edit Provider AI
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">ID / Slug</label>
                <Input
                  type="text"
                  required
                  disabled={Boolean(editProvider.isBuiltIn)}
                  value={editProvider.id}
                  onChange={(e) => setEditProvider({ ...editProvider, id: e.target.value })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Nama Provider</label>
                <Input
                  type="text"
                  required
                  value={editProvider.name}
                  onChange={(e) => setEditProvider({ ...editProvider, name: e.target.value })}
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Base URL</label>
              <Input
                type="url"
                required
                value={editProvider.baseUrl}
                onChange={(e) => setEditProvider({ ...editProvider, baseUrl: e.target.value })}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Format API</label>
                <select
                  value={editProvider.apiFormat}
                  onChange={(e) => setEditProvider({ ...editProvider, apiFormat: e.target.value as ProviderFormat })}
                  className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground"
                >
                  <option value="openai-compatible">openai-compatible</option>
                  <option value="gemini">gemini</option>
                  <option value="anthropic">anthropic</option>
                  <option value="openrouter">openrouter</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">ENV Key</label>
                <Input
                  type="text"
                  required
                  value={editProvider.envKey}
                  onChange={(e) => setEditProvider({ ...editProvider, envKey: e.target.value })}
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-muted">
                <input
                  type="checkbox"
                  checked={Boolean(editProvider.useStream)}
                  onChange={(e) => setEditProvider({ ...editProvider, useStream: e.target.checked })}
                  className="size-3.5 rounded border-border"
                />
                Streaming Response (stream: true)
              </label>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Status</label>
                <select
                  value={editProvider.status}
                  onChange={(e) => setEditProvider({ ...editProvider, status: e.target.value as ProviderStatus })}
                  className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground"
                >
                  <option value="active">Active</option>
                  <option value="draft">Draft</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Catatan</label>
                <Input
                  type="text"
                  value={editProvider.notes || ""}
                  onChange={(e) => setEditProvider({ ...editProvider, notes: e.target.value })}
                />
              </div>
            </div>
            {settingsCaps.testQuota && (
              <QuotaConfigEditor
                value={editProvider.quotaConfig}
                onChange={(next) => setEditProvider({ ...editProvider, quotaConfig: next })}
                testEndpoint="/api/admin/providers/test-quota"
                envKey={editProvider.envKey}
                canTest={Boolean(settingsCaps.testQuota)}
                disabled={!settingsCaps.edit}
              />
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setEditProvider(null)}>Batal</Button>
              <Button type="submit" size="sm" disabled={savingSettings}>{savingSettings ? <><Loader2 className="size-3.5 animate-spin" />Menyimpan...</> : "Simpan Provider"}</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal isOpen={Boolean(editModel)} onClose={() => setEditModel(null)} labelledBy="model-edit-title" panelClassName="max-w-md">
        {editModel && (
          <form onSubmit={handleSaveEditModel} className="flex flex-col gap-3">
            <h2 id="model-edit-title" className="text-base font-semibold text-foreground">
              Edit Model AI
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Provider</label>
                <Input
                  type="text"
                  required
                  value={editModel.provider}
                  onChange={(e) => setEditModel({ ...editModel, provider: e.target.value })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Tipe AI</label>
                <select
                  value={editModel.type}
                  onChange={(e) => setEditModel({ ...editModel, type: e.target.value })}
                  className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground"
                >
                  <option value="general">general</option>
                  <option value="fast">fast</option>
                  <option value="reasoning">reasoning</option>
                  <option value="cv-tailor">cv-tailor</option>
                  <option value="scan">scan</option>
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Model ID</label>
              <Input
                type="text"
                required
                value={editModel.model}
                onChange={(e) => setEditModel({ ...editModel, model: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Catatan (opsional)</label>
              <Input
                type="text"
                value={editModel.notes || ""}
                onChange={(e) => setEditModel({ ...editModel, notes: e.target.value })}
              />
            </div>
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={editModel.active}
                onChange={(e) => setEditModel({ ...editModel, active: e.target.checked })}
              />
              Active (Production)
            </label>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setEditModel(null)}>Batal</Button>
              <Button type="submit" size="sm">Simpan Model</Button>
            </div>
          </form>
        )}
      </Modal>
      <Modal isOpen={Boolean(editAclTarget)} onClose={() => setEditAclTarget(null)} labelledBy="acl-edit-title" panelClassName="max-w-md">
        {editAclTarget && (
          <form onSubmit={handleUpdateAcl} className="flex flex-col gap-3">
            <h2 id="acl-edit-title" className="text-base font-semibold text-foreground">
              Edit Permission
            </h2>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Permission Key (modul.fitur.aksi)</label>
              <Input
                type="text"
                required
                value={editAclTarget.newId}
                onChange={(e) => setEditAclTarget({ ...editAclTarget, newId: e.target.value })}
                className="font-mono text-xs"
              />
              {editAclTarget.isSystem && (
                <p className="mt-1 text-[11px] text-faint">
                  Permission bawaan sistem: jika key diubah, alias otomatis dipetakan ke role &amp; token terkait.
                </p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Deskripsi</label>
              <Input
                type="text"
                value={editAclTarget.description}
                onChange={(e) => setEditAclTarget({ ...editAclTarget, description: e.target.value })}
                placeholder="Deskripsi kegunaan permission..."
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setEditAclTarget(null)}>Batal</Button>
              <Button type="submit" size="sm">Simpan Permission</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}