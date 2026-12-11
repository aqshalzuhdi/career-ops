import * as React from "react";
import { cn } from "@/lib/cn";

export function Badge({
  className,
  tone,
  variant,
  ...props
}: React.ComponentProps<"span"> & {
  tone?: "good" | "warn" | "bad" | "info" | "muted";
  variant?: "default" | "secondary" | "outline" | "destructive";
}) {
  const tones = {
    good: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-400",
    warn: "bg-amber-500/15 text-amber-800 dark:text-amber-400",
    bad: "bg-red-500/15 text-red-700 dark:text-red-400",
    info: "bg-sky-500/15 text-sky-700 dark:text-sky-400",
    muted: "bg-surface-hover text-muted-foreground",
  } as const;

  const variants = {
    default: "bg-primary text-primary-foreground",
    secondary: "bg-secondary text-secondary-foreground",
    outline: "border border-border bg-transparent text-foreground",
    destructive: "bg-destructive/15 text-destructive",
  } as const;

  const styleClass = tone ? tones[tone] : variants[variant ?? "secondary"];

  return (
    <span
      data-slot="badge"
      className={cn(
        "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums",
        styleClass,
        className,
      )}
      {...props}
    />
  );
}
