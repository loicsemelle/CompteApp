import * as React from "react";
import { cn } from "@/lib/utils";

type BadgeVariant = "neutral" | "success" | "danger" | "warning" | "info";

const badgeStyles: Record<BadgeVariant, string> = {
  neutral: "bg-slate-100 text-slate-700 border-slate-200/80",
  success: "bg-emerald-50 text-emerald-700 border-emerald-200/80",
  danger: "bg-rose-50 text-rose-700 border-rose-200/80",
  warning: "bg-amber-50 text-amber-700 border-amber-200/80",
  info: "bg-blue-50 text-blue-700 border-blue-200/80",
};

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

export function Badge({ className, variant = "neutral", ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        badgeStyles[variant],
        className
      )}
      {...props}
    />
  );
}
