import * as React from "react";
import { Badge, type BadgeVariant } from "./badge";

export interface PageHeaderProps {
  title: string;
  description: string;
  eyebrow?: string;
  badgeLabel?: string;
  badgeVariant?: BadgeVariant;
  actions?: React.ReactNode;
}

export function PageHeader({
  title,
  description,
  eyebrow,
  badgeLabel,
  badgeVariant = "info",
  actions,
}: PageHeaderProps) {
  return (
    <div className="flex flex-col gap-4 border-b border-slate-800/80 pb-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-1.5">
        {(eyebrow || badgeLabel) && (
          <div className="flex flex-wrap items-center gap-2">
            {eyebrow && (
              <span className="text-[11px] font-semibold uppercase tracking-widest text-blue-400">
                {eyebrow}
              </span>
            )}
            {badgeLabel && <Badge variant={badgeVariant}>{badgeLabel}</Badge>}
          </div>
        )}
        <h1 className="text-xl font-semibold tracking-tight text-white sm:text-2xl">
          {title}
        </h1>
        <p className="max-w-2xl text-sm text-slate-400">{description}</p>
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {actions}
        </div>
      )}
    </div>
  );
}
