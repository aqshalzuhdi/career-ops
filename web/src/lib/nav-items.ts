import {
  LayoutDashboard,
  Compass,
  ListChecks,
  Send,
  Radar,
  BarChart3,
  FileText,
  Files,
  Settings,
  CalendarClock,
  FolderOpen,
  Cpu,
  UserCog,
  LayoutTemplate,
} from "@/components/icons";
import type { ComponentType, SVGProps } from "react";

export type NavItem = {
  href: string;
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  chip?: string;
};

export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Today", icon: LayoutDashboard },
  { href: "/explore", label: "Explore", icon: Compass, chip: "New" },
  { href: "/filter-insights", label: "Filter insights", icon: BarChart3 },
  { href: "/scheduled-scans", label: "Scheduled scans", icon: CalendarClock },
  { href: "/webhook-profiles", label: "Webhook profiles", icon: Send },
  { href: "/pipeline", label: "Pipeline", icon: ListChecks },
  { href: "/followups", label: "Follow-ups", icon: Send },
  { href: "/portals", label: "Portals", icon: Radar },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/cv", label: "CV", icon: FileText },
  { href: "/workspace", label: "New application", icon: FileText, chip: "Easy" },
  { href: "/documents", label: "Documents", icon: Files },
  { href: "/output", label: "Preparation", icon: FolderOpen },
  { href: "/ai-settings", label: "AI & Usage", icon: Cpu },
  { href: "/prompts", label: "Prompt & Pipeline", icon: LayoutTemplate },
  { href: "/personalization", label: "Personalization", icon: UserCog },
  { href: "/templates", label: "Templates", icon: LayoutTemplate },
  { href: "/config", label: "Config", icon: Settings },
];

export function visibleNavItems(followupsEnabled: boolean): NavItem[] {
  return followupsEnabled ? NAV_ITEMS : NAV_ITEMS.filter((item) => item.href !== "/followups");
}

export function isActivePath(href: string, pathname: string): boolean {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}
