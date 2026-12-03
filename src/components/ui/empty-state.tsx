import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { Inbox } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { Badge } from "./badge";

export interface EmptyStateProps {
  title: string;
  description: string;
  icon?: LucideIcon;
  badgeLabel?: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({
  title,
  description,
  icon: Icon = Inbox,
  badgeLabel,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 bg-[#0A101D]/70 px-6 py-12 text-center",
        className
      )}
    >
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-slate-800 bg-slate-900/90 text-blue-400">
        <Icon className="h-5 w-5" />
      </div>
      {badgeLabel && (
        <Badge variant="demo" className="mb-2.5">
          {badgeLabel}
        </Badge>
      )}
      <h3 className="text-base font-semibold text-white">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm text-slate-400 leading-relaxed">
        {description}
      </p>
      {action && <div className="mt-5 flex items-center gap-3">{action}</div>}
    </div>
  );
}
