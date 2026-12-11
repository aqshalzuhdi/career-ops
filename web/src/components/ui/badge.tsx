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
    good: "bg-success-soft text-success border border-success-border",
    warn: "bg-warning-soft text-warning border border-warning-border",
    bad: "bg-destructive-soft text-destructive border border-destructive-border",
    info: "bg-info-soft text-info border border-info-border",
    muted: "bg-surface-hover text-muted-foreground border border-border",
  } as const;

  const variants = {
    default: "bg-primary text-primary-foreground",
    secondary: "bg-secondary text-secondary-foreground",
    outline: "border border-border bg-transparent text-foreground",
    destructive: "bg-destructive-soft text-destructive border border-destructive-border",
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
