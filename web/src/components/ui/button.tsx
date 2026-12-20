import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/cn";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium transition-colors duration-100 disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 max-sm:min-h-[44px]",
  {
    variants: {
      variant: {
        primary: "bg-primary text-primary-foreground hover:opacity-85",
        brand: "bg-brand text-brand-foreground hover:bg-brand-200",
        destructive: "bg-destructive text-destructive-foreground hover:opacity-90",
        outline: "border border-border bg-surface text-foreground hover:bg-surface-hover",
        ghost: "text-foreground hover:bg-surface-hover",
        secondary: "border border-border bg-secondary text-secondary-foreground hover:bg-surface-hover",
        link: "text-brand-text underline-offset-4 hover:underline",
      },
      size: {
        sm: "px-2.5 py-1.5 text-xs",
        icon: "p-1.5 max-sm:min-w-[44px]",
        default: "",
      },
    },
    defaultVariants: { variant: "primary", size: "default" },
  },
);

export function Button({
  variant,
  size,
  className,
  ...props
}: React.ComponentProps<"button"> & VariantProps<typeof buttonVariants>) {
  return (
    <button
      data-slot="button"
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export type ButtonVariants = VariantProps<typeof buttonVariants>;
