import { cn } from "@/lib/cn";
import type { CSSProperties } from "react";

export function Skeleton({ className, style }: { className?: string; style?: CSSProperties }) {
  return <div data-slot="skeleton" className={cn("skeleton rounded-md", className)} style={style} aria-hidden="true" />;
}
