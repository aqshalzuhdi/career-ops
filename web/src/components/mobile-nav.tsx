"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Activity, AlertTriangle, FileCode2, FolderKey, KeyRound, Loader2, LogOut, Menu, MessageSquare, Settings2, Shield, Users, X } from "@/components/icons";
import { cn } from "@/lib/cn";
import { CoMark } from "@/components/co-mark";
import { useCoreVersion } from "@/components/use-core-version";
import webPkg from "../../package.json";
import { ThemeToggle } from "@/components/theme-toggle";
import { WorkerPills } from "@/components/jobs/worker-pills";
import { UsageMeter } from "@/components/usage-meter";
import { visibleNavItems, isActivePath } from "@/lib/nav-items";
import { useJobs } from "@/components/jobs/job-store";
import { useT } from "@/components/i18n-provider";
import type { T } from "@/lib/i18n";
import { UserMenu, type ClientUser } from "@/components/user-menu";

export function translateNavLabel(t: T, label: string): string {
  switch (label) {
    case "Today":
      return t("Today");
    case "Explore":
      return t("Explore");
    case "Scheduled scans":
      return t("Scheduled scans");
    case "Pipeline":
      return t("Pipeline");
    case "Follow-ups":
      return t("Follow-ups");
    case "Portals":
      return t("Portals");
    case "Analytics":
      return t("Analytics");
    case "CV":
      return t("CV");
    case "New application":
      return t("New application");
    case "Documents":
      return t("Documents");
    case "Preparation":
      return t("Preparation");
    case "Config":
      return t("Config");
    default:
      return label;
  }
}

export function translateNavChip(t: T, chip: string): string {
  switch (chip) {
    case "New":
      return t("New");
    case "Easy":
      return t("Easy");
    default:
      return chip;
  }
}

const STYLE = `
/* Solid bg == the page bg == the theme-color meta, so Safari's top bar / status
   strip / Dynamic Island and the header read as ONE continuous surface (seamless
   on iOS, esp. dark). Top padding = the notch inset PLUS a comfortable base, so
   the title never sits flush/cramped at the top (env() is 0 in browser mode). */
.co-mnav{position:sticky;top:0;z-index:30;background:var(--bg);padding-top:calc(env(safe-area-inset-top) + .8rem)}
.co-mscrim{position:fixed;inset:0;z-index:60;background:rgba(8,8,12,.45);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);opacity:0;pointer-events:none;transition:opacity .3s ease}
.co-mscrim.open{opacity:1;pointer-events:auto}
/* Unlayered, so no display here or it beats md:hidden. Closed, the extra 6rem
   moves the shadow's blur and the html scrollbar gutter off screen. */
.co-mdrawer{position:fixed;top:0;right:0;bottom:0;z-index:61;width:min(20rem,86vw);overflow-y:auto;overscroll-behavior:contain;transform:translateX(calc(100% + 6rem));transition:transform .34s cubic-bezier(.32,.72,0,1);will-change:transform;box-shadow:-16px 0 48px -16px rgba(0,0,0,.4);padding-top:calc(env(safe-area-inset-top) + .25rem)}
.co-mdrawer.open{transform:translateX(0)}
.co-msafe{padding-bottom:calc(1rem + env(safe-area-inset-bottom))}
@media(prefers-reduced-motion:reduce){.co-mdrawer,.co-mscrim{transition:none}}
@media print{.co-mnav,.co-mscrim,.co-mdrawer{display:none}}
`;

const MOBILE_NAV_PERMS: Record<string, string> = {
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

export function MobileNav({ followupsEnabled, currentUser = null }: { followupsEnabled: boolean; currentUser?: ClientUser | null }) {
  const pathname = usePathname();
  const router = useRouter();
  const t = useT();
  const [open, setOpen] = useState(false);
  const versionInfo = useCoreVersion();
  const [loggingOut, setLoggingOut] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const { jobs } = useJobs();
  const running = jobs.filter((j) => j.status === "running").length;

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        return;
      }

      if (e.key === "Tab" && panelRef.current) {
        const f = panelRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])');
        if (f.length === 0) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    const timer = window.setTimeout(() => panelRef.current?.querySelector<HTMLElement>("a, button")?.focus(), 60);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
      window.clearTimeout(timer);
    };
  }, [open]);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 48rem)");
    const closeOnDesktop = () => {
      if (desktop.matches) setOpen(false);
    };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  const drag = useRef({ x0: 0, dx: 0, active: false });
  const onTouchStart = (e: React.TouchEvent) => {
    drag.current = { x0: e.touches[0].clientX, dx: 0, active: true };
  };
  const onTouchMove = (e: React.TouchEvent) => {
    if (!drag.current.active || !panelRef.current) return;
    const dx = Math.max(0, e.touches[0].clientX - drag.current.x0);
    drag.current.dx = dx;
    panelRef.current.style.transition = "none";
    panelRef.current.style.transform = `translateX(${dx}px)`;
  };
  const onTouchEnd = () => {
    if (!panelRef.current) return;
    panelRef.current.style.transition = "";
    panelRef.current.style.transform = "";
    if (drag.current.dx > 90) setOpen(false);
    drag.current.active = false;
  };

  return (
    <>
      <style>{STYLE}</style>

      <header className="co-mnav flex items-center gap-2 border-b border-border px-4 pb-3 md:hidden">
        <Link href="/" className="flex min-h-[44px] items-center gap-2" aria-label="Asal Career">
          <CoMark size={26} />
          <span className="inline-flex items-center gap-1.5">
            <span className="font-bold relative -top-px text-lg text-landing">Asal Career</span>
            {versionInfo?.coreVersion && (
              <span className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted">
                core v{versionInfo.coreVersion}
              </span>
            )}
          </span>
        </Link>
        <div className="ml-auto flex items-center gap-0.5">
          {(!currentUser || (currentUser.permissions || []).includes("agent.assistant.read")) && (
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent("career-ops:open-assistant"))}
              aria-label="Assistant"
              title="Buka Assistant Chat"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md p-2 text-muted transition-colors hover:bg-surface-hover hover:text-foreground"
            >
              <MessageSquare className="size-5" />
            </button>
          )}
          <ThemeToggle />
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label={t("Open menu")}
            aria-expanded={open}
            className="relative inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md p-2 text-muted transition-colors hover:bg-surface-hover hover:text-foreground"
          >
            <Menu className="size-5" />
            {running > 0 && <span aria-hidden className="absolute right-1.5 top-1.5 size-2 rounded-full bg-brand ring-2 ring-surface" />}
          </button>
        </div>
      </header>

      <div className={cn("co-mscrim md:hidden", open && "open")} onClick={() => setOpen(false)} aria-hidden />

      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("Navigation menu")}
        inert={!open}
        className={cn("co-mdrawer flex flex-col border-l border-border bg-surface md:hidden", open && "open")}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
      >
        <div className="flex items-center justify-between px-4 py-3">
          <span className={`font-bold text-lg text-landing`}>{t("Menu")}</span>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label={t("Close menu")}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md p-1.5 text-muted transition-colors hover:bg-surface-hover hover:text-foreground"
          >
            <X className="size-5" />
          </button>
        </div>

        <nav className="flex flex-col gap-1 px-3">
          {visibleNavItems(followupsEnabled).filter(({ href }) => {
            if (!currentUser) return true;
            const req = MOBILE_NAV_PERMS[href];
            return !req || currentUser.permissions.includes(req);
          }).map(({ href, label, icon: Icon, chip }) => {
            const active = isActivePath(href, pathname);
            return (
              <Link
                key={href}
                href={href}
                onClick={() => setOpen(false)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-3 text-[15px] transition-colors",
                  active ? "bg-brand-soft text-brand-text" : "text-muted hover:bg-surface-hover hover:text-foreground",
                )}
              >
                <Icon className="size-5" />
                {translateNavLabel(t, label)}
                {chip && (
                  <span className="ml-auto rounded-md border border-brand/30 bg-brand-soft px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-brand-text">
                    {translateNavChip(t, chip)}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {currentUser && (() => {
          const p = currentUser.permissions || [];
          const apiItems = [
            { href: "/api-tokens", label: "API & Token", icon: KeyRound, show: p.some((x) => x.startsWith("api.tokens.") || x === "api.tailored_cv.execute") },
            { href: "/my-logs", label: "My Traffic Logs", icon: Activity, show: p.includes("api.my_logs.read") || p.includes("admin.traffic.read") },
            { href: "/api-docs", label: "API Docs", icon: FileCode2, show: p.includes("api.docs.read") },
          ].filter((x) => x.show);
          if (apiItems.length === 0) return null;
          return (
            <div className="mt-3 border-t border-border px-3 pt-3">
              <div className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-faint">
                API & Integrasi
              </div>
              <nav className="flex flex-col gap-1">
                {apiItems.map(({ href, label, icon: Icon }) => {
                  const active = pathname === href || pathname.startsWith(`${href}/`);
                  return (
                    <Link
                      key={href}
                      href={href}
                      onClick={() => setOpen(false)}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] transition-colors",
                        active ? "bg-brand-soft text-brand-text" : "text-muted hover:bg-surface-hover hover:text-foreground",
                      )}
                    >
                      <Icon className="size-5" />
                      {label}
                    </Link>
                  );
                })}
              </nav>
            </div>
          );
        })()}

        {currentUser && (() => {
          const p = currentUser.permissions || [];
          const adminItems = [
            { href: "/admin/users", label: "Pengguna", icon: Users, show: p.some((x) => x.startsWith("admin.users.")) },
            { href: "/admin/roles", label: "Role & RBAC", icon: Shield, show: p.some((x) => x.startsWith("admin.roles.") || x.startsWith("admin.permissions.")) },
            { href: "/admin/settings", label: "Master AI & Config", icon: Settings2, show: p.some((x) => x.startsWith("admin.settings.")) },
            { href: "/admin/prompts", label: "Prompt & AI Pipeline", icon: Settings2, show: p.some((x) => x.startsWith("admin.prompts.")) },
            { href: "/admin/prompt-guide", label: "Prompt Guide", icon: Settings2, show: p.some((x) => x.startsWith("admin.prompt_guide.")) },
            { href: "/admin/core-update", label: "Core Update", icon: Settings2, show: p.some((x) => x.startsWith("admin.core_update.")) },
            { href: "/admin/api-registry", label: "API Registry", icon: Settings2, show: p.includes("admin.api_docs.read") || p.includes("admin.settings.read") || p.includes("admin.settings.update") },
            { href: "/admin/fallback-tokens", label: "Fallback Tokens", icon: Settings2, show: p.includes("admin.settings.read") || p.includes("admin.settings.update") },
            { href: "/admin/timezones", label: "Timezones", icon: Settings2, show: p.includes("admin.settings.read") || p.includes("admin.settings.update") },
            { href: "/admin/logs", label: "Traffic Logs", icon: Activity, show: p.some((x) => x.startsWith("admin.traffic.")) },
            { href: "/admin/errors", label: "Error Logs & Trace", icon: AlertTriangle, show: p.some((x) => x.startsWith("admin.errors.")) },
            { href: "/files", label: "File Manager", icon: FolderKey, show: p.some((x) => x.startsWith("files.manager.")) },
          ].filter((x) => x.show);
          if (adminItems.length === 0) return null;
          return (
            <div className="mt-3 border-t border-border px-3 pt-3">
              <div className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-faint">
                Administrator
              </div>
              <nav className="flex flex-col gap-1">
                {adminItems.map(({ href, label, icon: Icon }) => {
                  const active = pathname === href || pathname.startsWith(`${href}/`);
                  return (
                    <Link
                      key={href}
                      href={href}
                      onClick={() => setOpen(false)}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] transition-colors",
                        active ? "bg-brand-soft text-brand-text" : "text-muted hover:bg-surface-hover hover:text-foreground",
                      )}
                    >
                      <Icon className="size-5" />
                      {label}
                    </Link>
                  );
                })}
              </nav>
            </div>
          );
        })()}

        <div className="px-3">
          <WorkerPills />
        </div>

        <div className="co-msafe mt-auto space-y-3 border-t border-border px-4 pt-4">
          {(!currentUser || (currentUser.permissions || []).includes("dashboard.today.read")) && <UsageMeter />}
          <UserMenu user={currentUser} />
          <ThemeToggle showLabel className="bg-surface-hover/40" />
          <div className="px-1 font-mono text-[11px] leading-snug text-faint">
            <span>v{webPkg.version}</span>
            {versionInfo?.coreVersion && <span className="ml-2 text-faint/80">core v{versionInfo.coreVersion}</span>}
          </div>
          {currentUser && (
            <button
              type="button"
              disabled={loggingOut}
              onClick={async () => {
                if (loggingOut) return;
                setLoggingOut(true);
                try {
                  await fetch("/api/auth/logout", { method: "POST" });
                  setOpen(false);
                  router.replace("/login");
                  router.refresh();
                } finally {
                  setLoggingOut(false);
                }
              }}
              className="flex w-full items-center gap-3 rounded-lg border border-border px-3 py-2.5 text-sm font-medium text-destructive transition-colors hover:bg-destructive-soft disabled:opacity-60"
            >
              {loggingOut ? <Loader2 className="size-4 animate-spin" /> : <LogOut className="size-4" />}
              {loggingOut ? "Keluar..." : "Logout"}
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
