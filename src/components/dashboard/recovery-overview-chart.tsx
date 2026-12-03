"use client";

import * as React from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BarChart3 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/loading-skeleton";

export interface ChartSeriesPoint {
  label: string;
  count: number;
}

export interface RecoveryOverviewChartProps {
  title?: string;
  description?: string;
  data?: ChartSeriesPoint[];
  isLoading?: boolean;
  errorMessage?: string;
  onRetry?: () => void;
  isDemoData?: boolean;
}

type PreviewState = "actual" | "loading" | "error";

const emptySubscribe = () => () => {};

export function RecoveryOverviewChart({
  title = "Portfolio Activity Telemetry",
  description = "Live Supabase telemetry stream (Phase 0 shell — no fabricated financial projections).",
  data = [],
  isLoading = false,
  errorMessage,
  onRetry,
  isDemoData = false,
}: RecoveryOverviewChartProps) {
  const mounted = React.useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const [previewState, setPreviewState] = React.useState<PreviewState>("actual");

  const effectiveLoading = isLoading || previewState === "loading";
  const effectiveError =
    previewState === "error"
      ? "Simulated telemetry stream interruption for Phase 0 error-state verification."
      : errorMessage;

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <CardTitle>{title}</CardTitle>
            <Badge variant={isDemoData ? "demo" : "default"}>
              {isDemoData ? "Demo Series" : "Awaiting Ledger Feed"}
            </Badge>
          </div>
          <CardDescription>{description}</CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant={previewState === "actual" ? "secondary" : "ghost"}
            onClick={() => setPreviewState("actual")}
          >
            Empty / Live
          </Button>
          <Button
            size="sm"
            variant={previewState === "loading" ? "secondary" : "ghost"}
            onClick={() => setPreviewState("loading")}
          >
            Loading State
          </Button>
          <Button
            size="sm"
            variant={previewState === "error" ? "secondary" : "ghost"}
            onClick={() => setPreviewState("error")}
          >
            Error State
          </Button>
        </div>
      </CardHeader>

      <CardContent>
        {effectiveLoading ? (
          <div className="space-y-3 py-4" aria-busy="true">
            <Skeleton className="h-56 w-full rounded-lg" />
            <div className="flex justify-between gap-4">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-3 w-20" />
            </div>
          </div>
        ) : effectiveError ? (
          <ErrorState
            title="Telemetry query failed"
            message={effectiveError}
            onRetry={() => {
              setPreviewState("actual");
              onRetry?.();
            }}
          />
        ) : data.length === 0 ? (
          <EmptyState
            icon={BarChart3}
            badgeLabel="Recharts Shell Ready"
            title="No portfolio time-series connected yet"
            description="RecoverIQ does not display fabricated recovery amounts. Connect the Supabase ledger tables in Phase 1 to stream verified daily activity here."
            className="min-h-[260px]"
          />
        ) : !mounted ? (
          <Skeleton className="h-64 w-full rounded-lg" />
        ) : (
          <div className="h-64 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={data}
                margin={{ top: 10, right: 16, left: 0, bottom: 0 }}
              >
                <defs>
                  <linearGradient
                    id="recoveriqBlueGradient"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#3B82F6" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="#1E293B"
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  stroke="#64748B"
                  fontSize={12}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  stroke="#64748B"
                  fontSize={12}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0C1322",
                    borderColor: "#1E293B",
                    borderRadius: "0.5rem",
                    color: "#F8FAFC",
                    fontSize: "12px",
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="count"
                  stroke="#3B82F6"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#recoveriqBlueGradient)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
