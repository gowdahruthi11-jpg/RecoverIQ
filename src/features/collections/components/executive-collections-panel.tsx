"use client";

import * as React from "react";
import {
  AlertTriangle,
  Briefcase,
  Handshake,
  ShieldCheck,
  Users,
  Wallet,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  formatBpsPercent,
  formatCount,
  formatPaiseINR,
} from "@/lib/utils/format";
import { MetricCard } from "@/components/dashboard/metric-card";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { TableSkeleton } from "@/components/ui/loading-skeleton";
import type { ExecutiveCollectionsSummaryDto } from "../types";

const emptySubscribe = () => () => {};

export function ExecutiveCollectionsPanel() {
  const mounted = React.useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const [summary, setSummary] =
    React.useState<ExecutiveCollectionsSummaryDto | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    fetch("/api/collections/executive-summary", { cache: "no-store" })
      .then(async (res) => {
        const payload = (await res.json()) as
          | (ExecutiveCollectionsSummaryDto & { error?: undefined })
          | { error?: string };
        if (!active) return;
        if (!res.ok || !("openCases" in payload)) {
          setError(
            ("error" in payload && payload.error) ||
              "Executive collections aggregate unavailable."
          );
          return;
        }
        setSummary(payload);
      })
      .catch(() => {
        if (active) {
          setError("Network error while loading executive collections summary.");
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  if (isLoading) {
    return <TableSkeleton rows={3} />;
  }

  if (error || !summary) {
    return (
      <Card className="border-slate-800">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-4 w-4 text-blue-400" />
            Executive Collections Telemetry (Zero-PII Aggregate)
          </CardTitle>
          <CardDescription>
            {error ?? "Awaiting Phase 3 aggregate RPC."}
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const totalActiveCases =
    summary.openCases +
    summary.inProgressCases +
    summary.ptpActiveCases +
    summary.escalatedCases;

  const priorityData = [
    { tier: "Low", count: summary.lowPriorityOpenCases },
    { tier: "Medium", count: summary.mediumPriorityOpenCases },
    { tier: "High", count: summary.highPriorityOpenCases },
    { tier: "Critical", count: summary.criticalPriorityOpenCases },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-blue-400" />
          <h2 className="text-sm font-semibold text-white">
            Executive Collections Aggregate (Zero Borrower PII)
          </h2>
        </div>
        <Badge variant="info">RPC Aggregate Only</Badge>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          title="Active Collection Cases"
          value={formatCount(totalActiveCases)}
          subtitle={`${summary.escalatedCases} escalated • ${summary.resolvedCases} resolved`}
          icon={Briefcase}
          badgeLabel="Active"
          badgeVariant="info"
        />
        <MetricCard
          title="Open Overdue Exposure"
          value={formatPaiseINR(summary.totalOpenOverduePaise)}
          subtitle={`${summary.followUpsDueCount} follow-up(s) currently due`}
          icon={Wallet}
          badgeLabel="Exposure"
          badgeVariant="warning"
        />
        <MetricCard
          title="PTP Fulfilment Rate"
          value={formatBpsPercent(summary.ptpFulfilmentRateBps)}
          subtitle={`${formatPaiseINR(summary.totalFulfilledPaise)} / ${formatPaiseINR(
            summary.totalPromisedPaise
          )}`}
          icon={Handshake}
          badgeLabel="Confirmed"
          badgeVariant="success"
        />
        <MetricCard
          title="Active Agents Assigned"
          value={formatCount(summary.agentsWithOpenCases)}
          subtitle={`${summary.pendingPtpCount} pending • ${summary.brokenPtpCount} broken PTP(s)`}
          icon={Users}
          badgeLabel="Coverage"
          badgeVariant="default"
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <AlertTriangle className="h-4 w-4 text-amber-400" />
            Open Cases by Operational Priority Tier
          </CardTitle>
          <CardDescription>
            Institution-wide active collection volume grouped without
            borrower-identifying details.
          </CardDescription>
        </CardHeader>
        <CardContent className="h-56">
          {mounted ? (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={priorityData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                <XAxis dataKey="tier" stroke="#94A3B8" fontSize={12} />
                <YAxis stroke="#94A3B8" fontSize={12} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0F172A",
                    borderColor: "#1E293B",
                    color: "#F8FAFC",
                  }}
                />
                <Bar dataKey="count" fill="#60A5FA" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full animate-pulse rounded-lg bg-slate-900/50" />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
