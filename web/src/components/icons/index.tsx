import type { ComponentType, SVGProps } from "react";

export type IconProps = SVGProps<SVGSVGElement> & { size?: number | string };
export type LucideIcon = ComponentType<IconProps>;

function BaseIcon({ size = 24, strokeWidth = 1.5, className, children, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      {...props}
    >
      {children}
    </svg>
  );
}

export function Activity(props: IconProps) { return <BaseIcon {...props}><path d="M2 12h4l2.5-6 4 12 3-8 2.5 2H22" /></BaseIcon>; }
export function AlertCircle(props: IconProps) { return <BaseIcon {...props}><circle cx="12" cy="12" r="9" /><path d="M12 8v4.5M12 16h.01" /></BaseIcon>; }
export function AlertTriangle(props: IconProps) { return <BaseIcon {...props}><path d="M12 3.5L21 19.5H3L12 3.5Z" /><path d="M12 10v4M12 16.8h.01" /></BaseIcon>; }
export function AlignLeft(props: IconProps) { return <BaseIcon {...props}><path d="M4 6h16M4 10h11M4 14h16M4 18h9" /></BaseIcon>; }
export function ArrowDown(props: IconProps) { return <BaseIcon {...props}><path d="M12 4v16m0 0l-6-6m6 6l6-6" /></BaseIcon>; }
export function ArrowLeft(props: IconProps) { return <BaseIcon {...props}><path d="M20 12H4m0 0l6-6m-6 6l6 6" /></BaseIcon>; }
export function ArrowRight(props: IconProps) { return <BaseIcon {...props}><path d="M4 12h16m0 0l-6-6m6 6l-6 6" /></BaseIcon>; }
export function ArrowUp(props: IconProps) { return <BaseIcon {...props}><path d="M12 20V4m0 0l-6 6m6-6l6 6" /></BaseIcon>; }
export function ArrowUpDown(props: IconProps) { return <BaseIcon {...props}><path d="M8 19V5m0 0L5 8m3-3l3 3M16 5v14m0 0l-3-3m3 3l3-3" /></BaseIcon>; }
export function ArrowUpRight(props: IconProps) { return <BaseIcon {...props}><path d="M7 17L17 7M17 7H8M17 7v9" /></BaseIcon>; }
export function Asterisk(props: IconProps) { return <BaseIcon {...props}><path d="M12 4v16M5.1 8l13.8 8M18.9 8L5.1 16" /></BaseIcon>; }
export function Ban(props: IconProps) { return <BaseIcon {...props}><circle cx="12" cy="12" r="9" /><path d="M5.6 5.6l12.8 12.8" /></BaseIcon>; }
export function BarChart3(props: IconProps) { return <BaseIcon {...props}><path d="M4 20h16M7 16v-4M12 16V7M17 16v-7" /></BaseIcon>; }
export function Bell(props: IconProps) { return <BaseIcon {...props}><path d="M18 9a6 6 0 1 0-12 0c0 5-2 6.5-2 6.5h16S18 14 18 9Z" /><path d="M10 19a2 2 0 0 0 4 0" /></BaseIcon>; }
export function BookOpen(props: IconProps) { return <BaseIcon {...props}><path d="M3 6.5A2.5 2.5 0 0 1 5.5 4H12v16H5.5A2.5 2.5 0 0 1 3 17.5v-11Z" /><path d="M21 6.5A2.5 2.5 0 0 0 18.5 4H12v16h6.5a2.5 2.5 0 0 0 2.5-2.5v-11Z" /></BaseIcon>; }
export function Bookmark(props: IconProps) { return <BaseIcon {...props}><path d="M6 4h12v16l-6-4-6 4V4Z" /></BaseIcon>; }
export function BookmarkCheck(props: IconProps) { return <BaseIcon {...props}><path d="M6 4h12v16l-6-4-6 4V4Z" /><path d="M9 10.5l2 2 4-4" /></BaseIcon>; }
export function Bot(props: IconProps) { return <BaseIcon {...props}><rect x="4" y="8" width="16" height="11" rx="2.5" /><path d="M12 4v4M9 4h6M9 13h.01M15 13h.01M9.5 16h5" /></BaseIcon>; }
export function Briefcase(props: IconProps) { return <BaseIcon {...props}><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18" /></BaseIcon>; }
export function BriefcaseBusiness(props: IconProps) { return <BaseIcon {...props}><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18M12 11v2" /></BaseIcon>; }
export function Bug(props: IconProps) { return <BaseIcon {...props}><rect x="8" y="8" width="8" height="11" rx="4" /><path d="M9.5 8a2.5 2.5 0 0 1 5 0M4 13h4M16 13h4M5 8l3 2M19 8l-3 2M5 18l3-2M19 18l-3-2" /></BaseIcon>; }
export function Building2(props: IconProps) { return <BaseIcon {...props}><path d="M5 20V5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v15M15 9h3a1 1 0 0 1 1 1v10M3 20h18M8.5 8h.01M11.5 8h.01M8.5 12h.01M11.5 12h.01M8.5 16h3" /></BaseIcon>; }
export function Calendar(props: IconProps) { return <BaseIcon {...props}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M8 3v4M16 3v4M3 10h18" /></BaseIcon>; }
export function CalendarClock(props: IconProps) { return <BaseIcon {...props}><path d="M19 11V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h6M8 3v4M14 3v4M3 10h16" /><circle cx="17" cy="17" r="4" /><path d="M17 15v2l1.5 1" /></BaseIcon>; }
export function CalendarPlus(props: IconProps) { return <BaseIcon {...props}><path d="M20 11V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h7M8 3v4M16 3v4M3 10h17M17 15v6M14 18h6" /></BaseIcon>; }
export function Check(props: IconProps) { return <BaseIcon {...props}><path d="M5 12.5l4.5 4.5L19 7.5" /></BaseIcon>; }
export function CheckCircle2(props: IconProps) { return <BaseIcon {...props}><circle cx="12" cy="12" r="9" /><path d="M8.5 12.5l2.5 2.5 4.5-5" /></BaseIcon>; }
export function CheckIcon(props: IconProps) { return <BaseIcon {...props}><path d="M5 12.5l4.5 4.5L19 7.5" /></BaseIcon>; }
export function ChevronDown(props: IconProps) { return <BaseIcon {...props}><path d="M6 9l6 6 6-6" /></BaseIcon>; }
export function ChevronLeft(props: IconProps) { return <BaseIcon {...props}><path d="M15 6l-6 6 6 6" /></BaseIcon>; }
export function ChevronRight(props: IconProps) { return <BaseIcon {...props}><path d="M9 6l6 6-6 6" /></BaseIcon>; }
export function ChevronsUpDown(props: IconProps) { return <BaseIcon {...props}><path d="M8 9l4-4 4 4M8 15l4 4 4-4" /></BaseIcon>; }
export function Circle(props: IconProps) { return <BaseIcon {...props}><circle cx="12" cy="12" r="8" /></BaseIcon>; }
export function CircleCheck(props: IconProps) { return <BaseIcon {...props}><circle cx="12" cy="12" r="9" /><path d="M8.5 12.5l2.5 2.5 4.5-5" /></BaseIcon>; }
export function CircleDashed(props: IconProps) { return <BaseIcon {...props}><circle cx="12" cy="12" r="9" strokeDasharray="3.5 3.5" /></BaseIcon>; }
export function CircleDollarSign(props: IconProps) { return <BaseIcon {...props}><circle cx="12" cy="12" r="9" /><path d="M12 7v10M14.5 9.5a2 2 0 0 0-2-1.5h-1a1.8 1.8 0 0 0 0 3.6h1a1.8 1.8 0 0 1 0 3.6h-1a2 2 0 0 1-2-1.5" /></BaseIcon>; }
export function CircleDot(props: IconProps) { return <BaseIcon {...props}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none" /></BaseIcon>; }
export function CircleHelp(props: IconProps) { return <BaseIcon {...props}><circle cx="12" cy="12" r="9" /><path d="M9.6 9.6a2.4 2.4 0 1 1 3.7 2c-.8.5-1.3 1-1.3 1.9M12 16.6h.01" /></BaseIcon>; }
export function CirclePause(props: IconProps) { return <BaseIcon {...props}><circle cx="12" cy="12" r="9" /><path d="M10 9v6M14 9v6" /></BaseIcon>; }
export function CircleSlash(props: IconProps) { return <BaseIcon {...props}><circle cx="12" cy="12" r="9" /><path d="M7.5 16.5l9-9" /></BaseIcon>; }
export function ClipboardCheck(props: IconProps) { return <BaseIcon {...props}><rect x="5" y="5" width="14" height="16" rx="2" /><path d="M9 5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5v1H9V5ZM9 13l2 2 4-4" /></BaseIcon>; }
export function ClipboardPaste(props: IconProps) { return <BaseIcon {...props}><rect x="5" y="5" width="11" height="14" rx="2" /><path d="M8.5 5A1.5 1.5 0 0 1 10 3.5h1A1.5 1.5 0 0 1 12.5 5v1h-4V5Z" /><rect x="11" y="10" width="9" height="10" rx="1.5" /></BaseIcon>; }
export function Clock(props: IconProps) { return <BaseIcon {...props}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></BaseIcon>; }
export function Clock3(props: IconProps) { return <BaseIcon {...props}><circle cx="12" cy="12" r="9" /><path d="M12 7v5h4.5" /></BaseIcon>; }
export function Coins(props: IconProps) { return <BaseIcon {...props}><ellipse cx="9" cy="7.5" rx="5.5" ry="2.5" /><path d="M3.5 7.5v4c0 1.4 2.5 2.5 5.5 2.5M3.5 11.5v4c0 1.4 2.5 2.5 5.5 2.5" /><ellipse cx="15" cy="13.5" rx="5.5" ry="2.5" /><path d="M9.5 13.5v4c0 1.4 2.5 2.5 5.5 2.5s5.5-1.1 5.5-2.5v-4" /></BaseIcon>; }
export function Compass(props: IconProps) { return <BaseIcon {...props}><circle cx="12" cy="12" r="9" /><path d="M15.5 8.5l-2 5-5 2 2-5 5-2Z" /></BaseIcon>; }
export function Copy(props: IconProps) { return <BaseIcon {...props}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" /></BaseIcon>; }
export function CopyIcon(props: IconProps) { return <BaseIcon {...props}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" /></BaseIcon>; }
export function Cpu(props: IconProps) { return <BaseIcon {...props}><rect x="6.5" y="6.5" width="11" height="11" rx="2" /><rect x="9.5" y="9.5" width="5" height="5" rx=".5" /><path d="M9.5 3.5v3M14.5 3.5v3M9.5 17.5v3M14.5 17.5v3M3.5 9.5h3M3.5 14.5h3M17.5 9.5h3M17.5 14.5h3" /></BaseIcon>; }
export function Database(props: IconProps) { return <BaseIcon {...props}><ellipse cx="12" cy="5.5" rx="7.5" ry="2.5" /><path d="M4.5 5.5v13c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5v-13M4.5 12c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5" /></BaseIcon>; }
export function Download(props: IconProps) { return <BaseIcon {...props}><path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M4.5 18.5v.5a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-.5" /></BaseIcon>; }
export function Edit3(props: IconProps) { return <BaseIcon {...props}><path d="M12 20h8M15.5 4.5a2 2 0 0 1 2.8 2.8L7.5 18l-3.5 1 1-3.5 10.5-11Z" /></BaseIcon>; }
export function ExternalLink(props: IconProps) { return <BaseIcon {...props}><path d="M14 4h6v6M20 4l-9 9M18 14v5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 19V7.5A1.5 1.5 0 0 1 5.5 6H10" /></BaseIcon>; }
export function Eye(props: IconProps) { return <BaseIcon {...props}><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="2.8" /></BaseIcon>; }
export function EyeOff(props: IconProps) { return <BaseIcon {...props}><path d="M3 3l18 18M10.5 6a9.6 9.6 0 0 1 1.5-.1c6 0 9.5 6.1 9.5 6.1a16 16 0 0 1-3.4 3.9M6.2 6.6A15.8 15.8 0 0 0 2.5 12s3.5 6.5 9.5 6.5c1.5 0 2.9-.4 4.1-1" /></BaseIcon>; }
export function File(props: IconProps) { return <BaseIcon {...props}><path d="M6 3.5h8l4.5 4.5v12.5a1 1 0 0 1-1 1h-11.5a1 1 0 0 1-1-1v-16a1 1 0 0 1 1-1Z" /><path d="M14 3.5v4.5h4.5" /></BaseIcon>; }
export function FileCheck2(props: IconProps) { return <BaseIcon {...props}><path d="M6 3.5h8l4.5 4.5v12.5a1 1 0 0 1-1 1h-11.5a1 1 0 0 1-1-1v-16a1 1 0 0 1 1-1Z" /><path d="M14 3.5v4.5h4.5M8.5 14.5l2 2 4-4" /></BaseIcon>; }
export function FileCode(props: IconProps) { return <BaseIcon {...props}><path d="M6 3.5h8l4.5 4.5v12.5a1 1 0 0 1-1 1h-11.5a1 1 0 0 1-1-1v-16a1 1 0 0 1 1-1Z" /><path d="M14 3.5v4.5h4.5M10 13l-2 2 2 2M14 13l2 2-2 2" /></BaseIcon>; }
export function FileCode2(props: IconProps) { return <BaseIcon {...props}><path d="M6 3.5h8l4.5 4.5v12.5a1 1 0 0 1-1 1h-11.5a1 1 0 0 1-1-1v-16a1 1 0 0 1 1-1Z" /><path d="M14 3.5v4.5h4.5M10 13l-2 2 2 2M14 13l2 2-2 2" /></BaseIcon>; }
export function FileDiff(props: IconProps) { return <BaseIcon {...props}><path d="M6 3.5h8l4.5 4.5v12.5a1 1 0 0 1-1 1h-11.5a1 1 0 0 1-1-1v-16a1 1 0 0 1 1-1Z" /><path d="M12 10v5M9.5 12.5h5M9.5 17h5" /></BaseIcon>; }
export function FileDown(props: IconProps) { return <BaseIcon {...props}><path d="M6 3.5h8l4.5 4.5v12.5a1 1 0 0 1-1 1h-11.5a1 1 0 0 1-1-1v-16a1 1 0 0 1 1-1Z" /><path d="M14 3.5v4.5h4.5M12 11v6m0 0l-2.5-2.5M12 17l2.5-2.5" /></BaseIcon>; }
export function FilePlus(props: IconProps) { return <BaseIcon {...props}><path d="M6 3.5h8l4.5 4.5v12.5a1 1 0 0 1-1 1h-11.5a1 1 0 0 1-1-1v-16a1 1 0 0 1 1-1Z" /><path d="M14 3.5v4.5h4.5M12 11.5v5M9.5 14h5" /></BaseIcon>; }
export function FileText(props: IconProps) { return <BaseIcon {...props}><path d="M6 3.5h8l4.5 4.5v12.5a1 1 0 0 1-1 1h-11.5a1 1 0 0 1-1-1v-16a1 1 0 0 1 1-1Z" /><path d="M14 3.5v4.5h4.5M8.5 12.5h7M8.5 16h5" /></BaseIcon>; }
export function FileType(props: IconProps) { return <BaseIcon {...props}><path d="M6 3.5h8l4.5 4.5v12.5a1 1 0 0 1-1 1h-11.5a1 1 0 0 1-1-1v-16a1 1 0 0 1 1-1Z" /><path d="M14 3.5v4.5h4.5M9 12.5h6M12 12.5v5" /></BaseIcon>; }
export function FileWarning(props: IconProps) { return <BaseIcon {...props}><path d="M6 3.5h8l4.5 4.5v12.5a1 1 0 0 1-1 1h-11.5a1 1 0 0 1-1-1v-16a1 1 0 0 1 1-1Z" /><path d="M14 3.5v4.5h4.5M12 11v3.5M12 17.2h.01" /></BaseIcon>; }
export function Files(props: IconProps) { return <BaseIcon {...props}><path d="M9 4h7.5L20 7.5v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z" /><path d="M5 8v11a1 1 0 0 0 1 1h9" /></BaseIcon>; }
export function FlaskConical(props: IconProps) { return <BaseIcon {...props}><path d="M9.5 3.5h5M10.5 3.5v5.5L5 18a1.8 1.8 0 0 0 1.5 2.7h11A1.8 1.8 0 0 0 19 18l-5.5-9V3.5M7.5 15h9" /></BaseIcon>; }
export function Folder(props: IconProps) { return <BaseIcon {...props}><path d="M3.5 6.5A1.5 1.5 0 0 1 5 5h4.5l2 2H19a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5v-11Z" /></BaseIcon>; }
export function FolderKey(props: IconProps) { return <BaseIcon {...props}><path d="M3.5 6.5A1.5 1.5 0 0 1 5 5h4.5l2 2H19a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5v-11Z" /><circle cx="10.5" cy="13" r="1.8" /><path d="M12.3 13H16m-1.5 0v1.5" /></BaseIcon>; }
export function FolderOpen(props: IconProps) { return <BaseIcon {...props}><path d="M3.5 17V6.5A1.5 1.5 0 0 1 5 5h4.5l2 2H18a1.5 1.5 0 0 1 1.5 1.5V10" /><path d="M3.5 17l2-6.5h15L18.5 17a1.5 1.5 0 0 1-1.4 1H4.9a1.5 1.5 0 0 1-1.4-1Z" /></BaseIcon>; }
export function FolderPlus(props: IconProps) { return <BaseIcon {...props}><path d="M3.5 6.5A1.5 1.5 0 0 1 5 5h4.5l2 2H19a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5v-11Z" /><path d="M12 10.5v5M9.5 13h5" /></BaseIcon>; }
export function Gauge(props: IconProps) { return <BaseIcon {...props}><path d="M5 17a8 8 0 1 1 14 0M12 13l4-4" /><circle cx="12" cy="13" r="1.2" fill="currentColor" stroke="none" /></BaseIcon>; }
export function Globe(props: IconProps) { return <BaseIcon {...props}><circle cx="12" cy="12" r="9" /><path d="M3.5 9h17M3.5 15h17" /><ellipse cx="12" cy="12" rx="4" ry="9" /></BaseIcon>; }
export function GraduationCap(props: IconProps) { return <BaseIcon {...props}><path d="M2.5 9.5L12 5l9.5 4.5L12 14 2.5 9.5ZM6.5 11.5v4.5c0 1.4 2.5 2.5 5.5 2.5s5.5-1.1 5.5-2.5v-4.5M20 10.5V16" /></BaseIcon>; }
export function History(props: IconProps) { return <BaseIcon {...props}><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9" /><path d="M4.5 4.5V9H9M12 8v4l2.8 1.8" /></BaseIcon>; }
export function Info(props: IconProps) { return <BaseIcon {...props}><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></BaseIcon>; }
export function KeyRound(props: IconProps) { return <BaseIcon {...props}><circle cx="8.5" cy="14.5" r="4" /><path d="M11.5 11.5L19 4m0 0l2 2m-4.5.5l2 2" /></BaseIcon>; }
export function Layers(props: IconProps) { return <BaseIcon {...props}><path d="M12 3.5l8.5 4.5-8.5 4.5L3.5 8 12 3.5ZM3.5 12l8.5 4.5 8.5-4.5M3.5 16l8.5 4.5 8.5-4.5" /></BaseIcon>; }
export function LayoutDashboard(props: IconProps) { return <BaseIcon {...props}><rect x="3.5" y="3.5" width="7" height="9" rx="1.2" /><rect x="13.5" y="3.5" width="7" height="5" rx="1.2" /><rect x="13.5" y="11.5" width="7" height="9" rx="1.2" /><rect x="3.5" y="15.5" width="7" height="5" rx="1.2" /></BaseIcon>; }
export function LayoutGrid(props: IconProps) { return <BaseIcon {...props}><rect x="3.5" y="3.5" width="7" height="7" rx="1.2" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.2" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.2" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.2" /></BaseIcon>; }
export function LayoutTemplate(props: IconProps) { return <BaseIcon {...props}><rect x="3.5" y="3.5" width="17" height="5.5" rx="1.2" /><rect x="3.5" y="12" width="7" height="8.5" rx="1.2" /><rect x="13.5" y="12" width="7" height="8.5" rx="1.2" /></BaseIcon>; }
export function Leaf(props: IconProps) { return <BaseIcon {...props}><path d="M19 5c-6.5 0-12 3-13 9.5C5.5 17 7 19 9.5 19c6.5 0 9.5-6 9.5-14ZM6 19c2-4 5.5-7 10-9" /></BaseIcon>; }
export function List(props: IconProps) { return <BaseIcon {...props}><path d="M8.5 6.5h12M8.5 12h12M8.5 17.5h12M4 6.5h.01M4 12h.01M4 17.5h.01" /></BaseIcon>; }
export function ListChecks(props: IconProps) { return <BaseIcon {...props}><path d="M10.5 6.5h10M10.5 12h10M10.5 17.5h10M3.5 6.5l1.5 1.5 2.5-2.5M3.5 12l1.5 1.5 2.5-2.5M3.5 17.5l1.5 1.5 2.5-2.5" /></BaseIcon>; }
export function Loader2(props: IconProps) { return <BaseIcon {...props}><path d="M12 3.5a8.5 8.5 0 1 1-8.5 8.5" /></BaseIcon>; }
export function Lock(props: IconProps) { return <BaseIcon {...props}><rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /></BaseIcon>; }
export function LogOut(props: IconProps) { return <BaseIcon {...props}><path d="M9 20H5.5A1.5 1.5 0 0 1 4 18.5v-13A1.5 1.5 0 0 1 5.5 4H9M15 16l4-4-4-4M19 12H9" /></BaseIcon>; }
export function Mail(props: IconProps) { return <BaseIcon {...props}><rect x="3" y="5.5" width="18" height="13" rx="2" /><path d="M3.5 7l8.5 6 8.5-6" /></BaseIcon>; }
export function MapPin(props: IconProps) { return <BaseIcon {...props}><path d="M12 20.5s6.5-5.5 6.5-10.5a6.5 6.5 0 1 0-13 0c0 5 6.5 10.5 6.5 10.5Z" /><circle cx="12" cy="10" r="2.2" /></BaseIcon>; }
export function Maximize2(props: IconProps) { return <BaseIcon {...props}><path d="M15 4h5v5M20 4l-6 6M9 20H4v-5M4 20l6-6" /></BaseIcon>; }
export function Menu(props: IconProps) { return <BaseIcon {...props}><path d="M4 7h16M4 12h16M4 17h16" /></BaseIcon>; }
export function MessageSquare(props: IconProps) { return <BaseIcon {...props}><path d="M4.5 5.5h15a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-4.5 3.5v-3.5a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1Z" /></BaseIcon>; }
export function Minimize2(props: IconProps) { return <BaseIcon {...props}><path d="M14 10l6-6M14 10h4.5M14 10V5.5M10 14l-6 6M10 14H5.5M10 14v4.5" /></BaseIcon>; }
export function Moon(props: IconProps) { return <BaseIcon {...props}><path d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z" /></BaseIcon>; }
export function MoreVertical(props: IconProps) { return <BaseIcon {...props}><circle cx="12" cy="6" r="1.2" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" /><circle cx="12" cy="18" r="1.2" fill="currentColor" stroke="none" /></BaseIcon>; }
export function MousePointerClick(props: IconProps) { return <BaseIcon {...props}><path d="M9 9l3.5 10 2-4.2L19 13 9 9ZM13 5V3M6 12H4M7.5 7.5L6 6" /></BaseIcon>; }
export function MoveHorizontal(props: IconProps) { return <BaseIcon {...props}><path d="M3.5 12h17m0 0l-3.5-3.5M20.5 12l-3.5 3.5M3.5 12L7 8.5M3.5 12L7 15.5" /></BaseIcon>; }
export function PanelLeftClose(props: IconProps) { return <BaseIcon {...props}><rect x="3.5" y="4" width="17" height="16" rx="2" /><path d="M9 4v16M15.5 9.5L13 12l2.5 2.5" /></BaseIcon>; }
export function PanelLeftOpen(props: IconProps) { return <BaseIcon {...props}><rect x="3.5" y="4" width="17" height="16" rx="2" /><path d="M9 4v16M13.5 9.5L16 12l-2.5 2.5" /></BaseIcon>; }
export function Paperclip(props: IconProps) { return <BaseIcon {...props}><path d="M19 11.5l-7.5 7.5a4.5 4.5 0 0 1-6.4-6.4l8-8a3 3 0 0 1 4.2 4.2l-8 8a1.5 1.5 0 0 1-2.1-2.1l7-7" /></BaseIcon>; }
export function Pause(props: IconProps) { return <BaseIcon {...props}><rect x="6.5" y="5" width="3.5" height="14" rx="1" /><rect x="14" y="5" width="3.5" height="14" rx="1" /></BaseIcon>; }
export function PenLine(props: IconProps) { return <BaseIcon {...props}><path d="M4 20h16M15 4.5a2 2 0 0 1 2.8 2.8L8.5 16.5 5 17.5l1-3.5L15 4.5Z" /></BaseIcon>; }
export function Pencil(props: IconProps) { return <BaseIcon {...props}><path d="M15.5 4.5a2 2 0 0 1 2.8 2.8L7.5 18l-3.5 1 1-3.5 10.5-11Z" /></BaseIcon>; }
export function Pin(props: IconProps) { return <BaseIcon {...props}><path d="M12 15v6M7.5 4.5h9l-1 5.5 2.5 3.5H6l2.5-3.5-1-5.5Z" /></BaseIcon>; }
export function PinOff(props: IconProps) { return <BaseIcon {...props}><path d="M3 3l18 18M12 15v6M9.5 4.5h7l-1 5.5M6 13.5h8.5" /></BaseIcon>; }
export function Play(props: IconProps) { return <BaseIcon {...props}><path d="M7.5 5.5L18.5 12l-11 6.5v-13Z" /></BaseIcon>; }
export function Plus(props: IconProps) { return <BaseIcon {...props}><path d="M12 5v14M5 12h14" /></BaseIcon>; }
export function Power(props: IconProps) { return <BaseIcon {...props}><path d="M12 3.5v8M7 6.8a7.5 7.5 0 1 0 10 0" /></BaseIcon>; }
export function Radar(props: IconProps) { return <BaseIcon {...props}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><path d="M12 12l5.5-5.5" /></BaseIcon>; }
export function RefreshCw(props: IconProps) { return <BaseIcon {...props}><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3L19.5 9M19.5 4.5V9H15" /></BaseIcon>; }
export function RotateCcw(props: IconProps) { return <BaseIcon {...props}><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9M4.5 4.5V9H9" /></BaseIcon>; }
export function Save(props: IconProps) { return <BaseIcon {...props}><path d="M5.5 4h11l3 3v12a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z" /><path d="M8.5 4v4.5h6V4M8 20v-6h8v6" /></BaseIcon>; }
export function ScanLine(props: IconProps) { return <BaseIcon {...props}><path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16M5 12h14" /></BaseIcon>; }
export function ScanSearch(props: IconProps) { return <BaseIcon {...props}><path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16" /><circle cx="11.5" cy="11.5" r="2.8" /><path d="M13.5 13.5l2 2" /></BaseIcon>; }
export function Search(props: IconProps) { return <BaseIcon {...props}><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4 4" /></BaseIcon>; }
export function Send(props: IconProps) { return <BaseIcon {...props}><path d="M20.5 3.5L10 14M20.5 3.5l-6.5 17-4-6.5-6.5-4 17-6.5Z" /></BaseIcon>; }
export function Server(props: IconProps) { return <BaseIcon {...props}><rect x="3.5" y="4" width="17" height="6.5" rx="1.5" /><rect x="3.5" y="13.5" width="17" height="6.5" rx="1.5" /><path d="M7.5 7.2h.01M7.5 16.8h.01" /></BaseIcon>; }
export function Settings(props: IconProps) { return <BaseIcon {...props}><circle cx="12" cy="12" r="3" /><path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6L18 18M18 6l-1.4 1.4M7.4 16.6L6 18" /></BaseIcon>; }
export function Settings2(props: IconProps) { return <BaseIcon {...props}><path d="M4 8h9M17 8h3M4 16h3M11 16h9" /><circle cx="15" cy="8" r="2" /><circle cx="9" cy="16" r="2" /></BaseIcon>; }
export function Shield(props: IconProps) { return <BaseIcon {...props}><path d="M12 3.5l7 2.8v5.5c0 4.5-3 7.5-7 8.7-4-1.2-7-4.2-7-8.7V6.3l7-2.8Z" /></BaseIcon>; }
export function ShieldAlert(props: IconProps) { return <BaseIcon {...props}><path d="M12 3.5l7 2.8v5.5c0 4.5-3 7.5-7 8.7-4-1.2-7-4.2-7-8.7V6.3l7-2.8Z" /><path d="M12 8.5v4M12 15.5h.01" /></BaseIcon>; }
export function ShieldCheck(props: IconProps) { return <BaseIcon {...props}><path d="M12 3.5l7 2.8v5.5c0 4.5-3 7.5-7 8.7-4-1.2-7-4.2-7-8.7V6.3l7-2.8Z" /><path d="M8.8 12.2l2.2 2.2 4.2-4.4" /></BaseIcon>; }
export function ShieldOff(props: IconProps) { return <BaseIcon {...props}><path d="M12 3.5l7 2.8v5.5c0 1.4-.3 2.7-.9 3.8M3 3l18 18M5.2 6.6V11.8c0 4.5 3 7.5 6.8 8.7a9.4 9.4 0 0 0 4.1-2.5" /></BaseIcon>; }
export function ShieldQuestion(props: IconProps) { return <BaseIcon {...props}><path d="M12 3.5l7 2.8v5.5c0 4.5-3 7.5-7 8.7-4-1.2-7-4.2-7-8.7V6.3l7-2.8Z" /><path d="M10.1 9.8a2 2 0 1 1 3 1.7c-.7.4-1.1.9-1.1 1.6M12 15.8h.01" /></BaseIcon>; }
export function SlidersHorizontal(props: IconProps) { return <BaseIcon {...props}><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h.01M16 4v4M10 10v4M18 16v4" /></BaseIcon>; }
export function Sparkles(props: IconProps) { return <BaseIcon {...props}><path d="M12 5v14M5 12h14M8.5 8.5l7 7M15.5 8.5l-7 7" /></BaseIcon>; }
export function Sun(props: IconProps) { return <BaseIcon {...props}><circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4" /></BaseIcon>; }
export function Target(props: IconProps) { return <BaseIcon {...props}><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" /></BaseIcon>; }
export function Terminal(props: IconProps) { return <BaseIcon {...props}><path d="M5 7l5 5-5 5M12 17h7" /></BaseIcon>; }
export function TerminalSquare(props: IconProps) { return <BaseIcon {...props}><rect x="3.5" y="4" width="17" height="16" rx="2" /><path d="M7.5 9l3.5 3-3.5 3M12.5 15h4" /></BaseIcon>; }
export function TestTube2(props: IconProps) { return <BaseIcon {...props}><path d="M9.5 3.5h5M10.5 3.5v11.5a2.5 2.5 0 0 0 5 0V3.5M10.5 11h5" /></BaseIcon>; }
export function ThumbsUp(props: IconProps) { return <BaseIcon {...props}><path d="M7 11v9H4v-9h3ZM7 11l4.2-6.8A1.8 1.8 0 0 1 14 5.3V10h4.2a2 2 0 0 1 2 2.4l-1.2 6A2 2 0 0 1 17 20H7" /></BaseIcon>; }
export function Trash2(props: IconProps) { return <BaseIcon {...props}><path d="M4.5 7h15M9.5 7V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2M6.5 7l1 12.5a1.5 1.5 0 0 0 1.5 1.4h6a1.5 1.5 0 0 0 1.5-1.4L17.5 7M10.2 11v6M13.8 11v6" /></BaseIcon>; }
export function TriangleAlert(props: IconProps) { return <BaseIcon {...props}><path d="M12 3.5L21 19.5H3L12 3.5Z" /><path d="M12 10v4M12 16.8h.01" /></BaseIcon>; }
export function Undo2(props: IconProps) { return <BaseIcon {...props}><path d="M9 14L4 9l5-5M4 9h10.5a5 5 0 0 1 0 10H12" /></BaseIcon>; }
export function Upload(props: IconProps) { return <BaseIcon {...props}><path d="M12 15V4m0 0L7.5 8.5M12 4l4.5 4.5M4.5 18.5v.5a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-.5" /></BaseIcon>; }
export function UserCog(props: IconProps) { return <BaseIcon {...props}><circle cx="9.5" cy="8.5" r="3.5" /><path d="M3.5 19a6 6 0 0 1 10-4.5" /><circle cx="17.5" cy="16.5" r="2" /><path d="M17.5 13.5v1M17.5 18.5v1M14.5 16.5h1M19.5 16.5h1" /></BaseIcon>; }
export function Users(props: IconProps) { return <BaseIcon {...props}><circle cx="9.5" cy="8.5" r="3.5" /><path d="M3.5 19a6 6 0 0 1 12 0M16 5.5a3 3 0 0 1 0 5.8M17.8 14a4.8 4.8 0 0 1 2.7 4.3" /></BaseIcon>; }
export function Wallet(props: IconProps) { return <BaseIcon {...props}><path d="M4 7.5A2 2 0 0 1 6 5.5h11a1.5 1.5 0 0 1 1.5 1.5v2H6a2 2 0 0 1-2-1.5ZM4 7.5v10a2 2 0 0 0 2 2h13a1.5 1.5 0 0 0 1.5-1.5v-7.5A1.5 1.5 0 0 0 19 9H6" /><circle cx="16.5" cy="14.2" r="1" fill="currentColor" stroke="none" /></BaseIcon>; }
export function Wrench(props: IconProps) { return <BaseIcon {...props}><path d="M14.7 6.3a4 4 0 0 0 4.9 4.9l-7.2 7.2a2.2 2.2 0 0 1-3.1-3.1l7.2-7.2a4 4 0 0 0-1.8-1.8Z" /></BaseIcon>; }
export function X(props: IconProps) { return <BaseIcon {...props}><path d="M6 6l12 12M18 6L6 18" /></BaseIcon>; }
export function XCircle(props: IconProps) { return <BaseIcon {...props}><circle cx="12" cy="12" r="9" /><path d="M9 9l6 6M15 9l-6 6" /></BaseIcon>; }
export function Zap(props: IconProps) { return <BaseIcon {...props}><path d="M13 3L5.5 13h5.5l-1 8 8.5-10.5H13V3Z" /></BaseIcon>; }
