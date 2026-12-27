"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Cpu, Loader2, LogOut, MessageSquare, PanelLeftClose, PanelLeftOpen, MoveHorizontal, Users, Shield, Settings2, Activity, FolderKey, FileCode2, KeyRound, BookOpen, RefreshCw,
} from "@/components/icons";
import { cycleWidth } from "@/lib/appearance";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@/lib/cn";
import { CoMark } from "@/components/co-mark";
import { useCoreVersion } from "@/components/use-core-version";
import { AssistantConsole } from "@/components/assistant-console";
import { MobileNav, translateNavChip, translateNavLabel } from "@/components/mobile-nav";
import { ThemeToggle } from "@/components/theme-toggle";
import { useT } from "@/components/i18n-provider";
import { BackToTop } from "@/components/back-to-top";
import { CommandPalette } from "@/components/command-palette";
import { ClientStateSync } from "@/components/client-state-sync";
import { JobsProvider } from "@/components/jobs/job-store";
import { PipelineProvider } from "@/components/pipeline/pipeline-provider";
import { ApplyProvider } from "@/components/apply/apply-provider";
import { ExploreProvider } from "@/components/explore/explore-provider";
import { FirstScoreView } from "@/components/explore/first-score-view";
import webPkg from "../../package.json";
import { WorkerPills } from "@/components/jobs/worker-pills";
import { UsageMeter } from "@/components/usage-meter";
import { visibleNavItems, isActivePath } from "@/lib/nav-items";
import { UserMenu, type ClientUser } from "@/components/user-menu";

const NAV_PERMS: Record<string, string> = {
  "/": "dashboard.today.read",
  "/analytics": "dashboard.analytics.read",
  "/explore": "intake.explore.read",
  "/scheduled-scans": "intake.scans.read",
  "/webhook-profiles": "setup.webhook_profiles.read",
  "/portals": "intake.portals.read",
  "/workspace": "intake.workspace.read",
  "/pipeline": "pipeline.tracker.read",
  "/followups": "pipeline.followups.read",
  "/cv": "docs.cv.read",
  "/documents": "docs.documents.read",
  "/output": "docs.preparation.read",
  "/ai-settings": "setup.ai_usage.read",
  "/prompts": "setup.prompts.read",
  "/personalization": "setup.personalization.read",
  "/templates": "docs.templates.read",
  "/config": "setup.config.read",
};

export function AppShell({ children, followupsEnabled, currentUser = null }: { children: React.ReactNode; followupsEnabled: boolean; currentUser?: ClientUser | null }) {
  const pathname = usePathname();
  const router = useRouter();
  const t = useT();
  const [loggingOut, setLoggingOut] = useState(false);
  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.replace("/login");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  };
  const [collapsed, setCollapsed] = useState(false);
  const versionInfo = useCoreVersion();
  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem("career-ops:sidebar") === "hidden");
    } catch {
      
    }
  }, []);
  if (pathname === "/login") {
    return <main id="main-content" className="min-h-screen">{children}</main>;
  }
  const canNav = (href: string) => {
    if (!currentUser) return true;
    const req = NAV_PERMS[href];
    return !req || currentUser.permissions.includes(req);
  };
  const toggleSidebar = () => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem("career-ops:sidebar", next ? "hidden" : "shown");
    } catch {
      
    }
  };
  return (
    <JobsProvider>
      <ClientStateSync />
      <PipelineProvider>
      <ApplyProvider>
      <ExploreProvider>
      <a
        href="#main-content"
        className="sr-only rounded-md bg-brand text-sm font-medium text-brand-foreground focus:not-sr-only focus:fixed focus:px-3 focus:py-2 focus:left-3 focus:top-3 focus:z-[100] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
      >
        {t("Skip to content")}
      </a>
      <MobileNav followupsEnabled={followupsEnabled} currentUser={currentUser} />
      <div className="flex min-h-screen overflow-x-clip">
        <aside className={cn("sticky top-0 hidden print:hidden h-screen w-60 shrink-0 flex-col overflow-y-auto border-r border-border bg-surface p-4", !collapsed && "md:flex")}>
          <Link href="/" className="mb-8 flex items-center gap-2.5 px-1">
            <CoMark size={34} />
            <span className="text-sm font-bold leading-tight tracking-tight text-landing">
              Asal
              <br />
              Career
            </span>
          </Link>
          <div className="mb-4 flex items-center gap-1 px-1">
            <button type="button" onClick={toggleSidebar} aria-expanded={!collapsed} aria-label={t("Hide sidebar")} title={t("Hide sidebar")} className="rounded-md p-2 text-muted hover:bg-surface-hover hover:text-foreground">
              <PanelLeftClose className="size-4" />
            </button>
            <button type="button" onClick={cycleWidth} aria-label={t("Change page width")} title={t("Page width: small / medium / full")} className="rounded-md p-2 text-muted hover:bg-surface-hover hover:text-foreground">
              <MoveHorizontal className="size-4" />
            </button>
          </div>
          <CommandPalette followupsEnabled={followupsEnabled} currentUser={currentUser} />
          <nav className="flex flex-col gap-1">
            {visibleNavItems(followupsEnabled).filter((i) => canNav(i.href)).map(({ href, label, icon: Icon, chip }) => {
              const active = isActivePath(href, pathname);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
                    active
                      ? "border border-brand-border bg-brand-soft font-semibold text-brand-text"
                      : "border border-transparent text-muted hover:bg-surface-hover hover:text-foreground",
                  )}
                >
                  <Icon className="size-4" />
                  {translateNavLabel(t, label)}
                  {chip && (
                    <span className="ml-auto rounded border border-brand/30 bg-brand-soft px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-brand-text">
                      {translateNavChip(t, chip)}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
          {currentUser && (
            <>
              <ApiSidebarNav currentUser={currentUser} pathname={pathname} />
              <AdminSidebarNav currentUser={currentUser} pathname={pathname} />
            </>
          )}

          <WorkerPills />

          <div className="mt-auto flex flex-col gap-3 pb-6 pt-4">
            {(!currentUser || (currentUser.permissions || []).includes("dashboard.today.read")) && <UsageMeter />}
            <UserMenu user={currentUser} />
            <ThemeToggle showLabel />
            <div className="px-1 font-mono text-[11px] leading-snug text-faint">
              <div>v{webPkg.version}</div>
              {versionInfo?.coreVersion && <div className="text-[10px] text-faint/80">core v{versionInfo.coreVersion}</div>}
            </div>
          </div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 hidden h-14 shrink-0 items-center justify-between border-b border-border bg-surface px-6 md:flex print:hidden">
            <div className="flex items-center gap-3 text-sm font-medium text-foreground">
              {collapsed && (
                <button type="button" onClick={toggleSidebar} aria-label={t("Show sidebar")} title={t("Show sidebar")} className="rounded-md border border-border bg-surface p-1.5 text-muted hover:text-foreground">
                  <PanelLeftOpen className="size-4" />
                </button>
              )}
              <span className="inline-flex items-center gap-2 text-xs font-semibold tracking-wide text-faint">
                <span>Asal Career</span>
                {versionInfo?.coreVersion && (
                  <span className="rounded border border-border bg-bg px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted">
                    core v{versionInfo.coreVersion}
                  </span>
                )}
              </span>
            </div>
            <div className="flex items-center gap-3">
              {(!currentUser || (currentUser.permissions || []).includes("agent.assistant.read")) && (
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent("career-ops:open-assistant"))}
                  title="Buka Assistant Chat (Ctrl+J)"
                  className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1 text-xs font-medium text-muted transition-colors hover:bg-surface-hover hover:text-foreground"
                >
                  <MessageSquare className="size-3.5" />
                  <span>Assistant</span>
                </button>
              )}
              {currentUser && (
                <div className="flex items-center gap-2 text-xs text-muted">
                <span className="font-medium text-foreground">{currentUser.displayName || currentUser.username}</span>
                <span className="rounded border border-border bg-surface-hover px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted">({currentUser.roleName || currentUser.role})</span>
                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={loggingOut}
                  title={loggingOut ? "Keluar..." : "Logout"}
                  aria-label="Logout"
                  className="ml-1 inline-flex items-center gap-1 rounded-md p-1.5 text-muted transition-colors hover:bg-destructive-soft hover:text-destructive disabled:opacity-60"
                >
                  {loggingOut ? <Loader2 className="size-4 animate-spin" /> : <LogOut className="size-4" />}
                </button>
                </div>
              )}
            </div>
          </header>
          <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 overflow-x-clip pb-16 focus:outline-none">{children}</main>
        </div>
        <div className="print:hidden">
          {(!currentUser || (currentUser.permissions || []).includes("agent.assistant.read")) && <AssistantConsole />}
          <BackToTop />
          <FirstScoreView />
        </div>
      </div>
      </ExploreProvider>
      </ApplyProvider>
      </PipelineProvider>
    </JobsProvider>
  );
}

function ApiSidebarNav({ currentUser, pathname }: { currentUser: ClientUser; pathname: string }) {
  const p = currentUser.permissions || [];
  const items = [
    { href: "/api-tokens", label: "API & Token", icon: KeyRound, show: p.some((x) => x.startsWith("api.tokens.") || x === "api.tailored_cv.execute") },
    { href: "/my-logs", label: "My Traffic Logs", icon: Activity, show: p.includes("api.my_logs.read") || p.includes("admin.traffic.read") },
    { href: "/api-docs", label: "API Docs", icon: FileCode2, show: p.includes("api.docs.read") },
  ].filter((x) => x.show);
  if (items.length === 0) return null;
  return (
    <div className="mt-4 border-t border-border pt-4">
      <div className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-faint">
        API & Integrasi
      </div>
      <nav className="flex flex-col gap-1">
        {items.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
                active
                  ? "border border-brand-border bg-brand-soft font-semibold text-brand-text"
                  : "border border-transparent text-muted hover:bg-surface-hover hover:text-foreground",
              )}
            >
              <Icon className="size-4" />
              {label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

function AdminSidebarNav({ currentUser, pathname }: { currentUser: ClientUser; pathname: string }) {
  const p = currentUser.permissions || [];
  const items = [
    { href: "/admin/users", label: "Pengguna", icon: Users, show: p.some((x) => x.startsWith("admin.users.")) },
    { href: "/admin/roles", label: "Role & RBAC", icon: Shield, show: p.some((x) => x.startsWith("admin.roles.") || x.startsWith("admin.permissions.")) },
    { href: "/admin/settings", label: "Master AI & Config", icon: Settings2, show: p.some((x) => x.startsWith("admin.settings.")) },
    { href: "/admin/prompts", label: "Prompt & AI Pipeline", icon: Cpu, show: p.some((x) => x.startsWith("admin.prompts.")) },
    { href: "/admin/prompt-guide", label: "Prompt Guide", icon: BookOpen, show: p.some((x) => x.startsWith("admin.prompt_guide.")) },
    { href: "/admin/core-update", label: "Core Update", icon: RefreshCw, show: p.some((x) => x.startsWith("admin.core_update.")) },
    { href: "/admin/api-registry", label: "API Registry", icon: FileCode2, show: p.includes("admin.api_docs.read") || p.includes("admin.settings.read") || p.includes("admin.settings.update") },
    { href: "/admin/fallback-tokens", label: "Fallback Tokens", icon: BookOpen, show: p.includes("admin.settings.read") || p.includes("admin.settings.update") },
    { href: "/admin/timezones", label: "Timezones", icon: Settings2, show: p.includes("admin.settings.read") || p.includes("admin.settings.update") },
    { href: "/admin/logs", label: "Traffic Logs", icon: Activity, show: p.some((x) => x.startsWith("admin.traffic.")) },
    { href: "/admin/errors", label: "Error Logs & Trace", icon: AlertTriangle, show: p.some((x) => x.startsWith("admin.errors.")) },
    { href: "/files", label: "File Manager", icon: FolderKey, show: p.some((x) => x.startsWith("files.manager.")) },
  ].filter((x) => x.show);
  if (items.length === 0) return null;
  return (
    <div className="mt-4 border-t border-border pt-4">
      <div className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-faint">
        Administrator
      </div>
      <nav className="flex flex-col gap-1">
        {items.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
                active
                  ? "border border-brand-border bg-brand-soft font-semibold text-brand-text"
                  : "border border-transparent text-muted hover:bg-surface-hover hover:text-foreground",
              )}
            >
              <Icon className="size-4" />
              {label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
