import type { LucideIcon } from "lucide-react";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils/cn";

export interface MetricCardProps {
  title: string;
  value: string;
  subtitle: string;
  icon: LucideIcon;
  badgeLabel?: string;
  badgeVariant?: BadgeVariant;
  className?: string;
}

export function MetricCard({
  title,
  value,
  subtitle,
  icon: Icon,
  badgeLabel,
  badgeVariant = "default",
  className,
}: MetricCardProps) {
  return (
    <Card
      className={cn(
        "transition-colors duration-150 hover:border-slate-700/90",
        className
      )}
    >
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <p className="truncate text-xs font-medium text-slate-400">
              {title}
            </p>
            <p className="text-2xl font-semibold tracking-tight text-white">
              {value}
            </p>
          </div>
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-blue-500/20 bg-blue-500/10 text-blue-400">
            <Icon className="h-4 w-4" aria-hidden="true" />
          </div>
        </div>
        <div className="mt-3 flex items-center justify-between gap-2">
          <p className="truncate text-xs text-slate-400">{subtitle}</p>
          {badgeLabel && (
            <Badge variant={badgeVariant} className="shrink-0">
              {badgeLabel}
            </Badge>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
