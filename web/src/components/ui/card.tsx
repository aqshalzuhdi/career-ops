import { cn } from "@/lib/cn";

export function Card({
  className,
  corner,
  elevated,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & {
  corner?: "br" | "bl" | "tr" | "tl";
  elevated?: boolean;
}) {
  void corner;
  void elevated;
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-lg border border-border bg-surface p-5",
        className,
      )}
      {...props}
    />
  );
}
