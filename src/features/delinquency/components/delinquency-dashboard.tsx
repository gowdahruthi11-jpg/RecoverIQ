"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarX2,
  CheckCircle2,
  RefreshCw,
  Search,
  ShieldAlert,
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
import type { AuthUserContext } from "@/types/auth";
import type { SupabaseStatusSummary } from "@/types/platform";
import { DELINQUENCY_STATUSES } from "@/types/phase2";
import { hasPermission } from "@/lib/auth/rbac";
import { formatCount, formatPaiseINR } from "@/lib/utils/format";
import { MetricCard } from "@/components/dashboard/metric-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { PaginationControls } from "@/components/ui/pagination-controls";
import { DelinquencyStatusBadge } from "@/components/ui/phase2-badges";
import type {
  DelinquencyListItemDto,
  DelinquencyListResponseDto,
} from "../types";

const emptySubscribe = () => () => {};

export function DelinquencyDashboard({
  authContext,
  supabaseStatus,
}: {
  authContext: AuthUserContext;
  supabaseStatus: SupabaseStatusSummary;
}) {
  const canManage = hasPermission(authContext.role, "delinquency:manage");
  const mounted = React.useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const [items, setItems] = React.useState<DelinquencyListItemDto[]>([]);
  const [summary, setSummary] = React.useState<
    DelinquencyListResponseDto["summary"]
  >({
    activeCount: 0,
    escalatedCount: 0,
    resolvedCount: 0,
    closedCount: 0,
    totalOverduePaise: "0",
    buckets: {
      dpd1To30Count: 0,
      dpd31To60Count: 0,
      dpd61To90Count: 0,
      dpd90PlusCount: 0,
    },
  });
  const [pagination, setPagination] = React.useState({
    page: 1,
    pageSize: 15,
    total: 0,
    totalPages: 0,
  });

  const [searchInput, setSearchInput] = React.useState("");
  const [appliedSearch, setAppliedSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<string>("");
  const [minDpdFilter, setMinDpdFilter] = React.useState<string>("");
  const [page, setPage] = React.useState(1);

  const [isLoading, setIsLoading] = React.useState(true);
  const [errorMessage, setErrorMessage] = React.useState<string | undefined>();
  const [actionBanner, setActionBanner] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [isRecalculating, setIsRecalculating] = React.useState(false);
  const [mutatingId, setMutatingId] = React.useState<string | null>(null);

  const refreshEpisodes = React.useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(undefined);

    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("pageSize", "15");
    if (appliedSearch) params.set("search", appliedSearch);
    if (statusFilter) params.set("status", statusFilter);
    if (minDpdFilter) params.set("minDpd", minDpdFilter);

    try {
      const response = await fetch(`/api/delinquency?${params.toString()}`, {
        cache: "no-store",
      });
      const payload = (await response.json()) as
        | (DelinquencyListResponseDto & { error?: undefined })
        | { error?: string };

      if (!response.ok || !("episodes" in payload)) {
        setErrorMessage(
          ("error" in payload && payload.error) ||
            "Failed to load delinquency episodes."
        );
        return;
      }

      setItems(payload.episodes);
      setSummary(payload.summary);
      setPagination(payload.pagination);
    } catch {
      setErrorMessage("Network error while loading delinquency episodes.");
    } finally {
      setIsLoading(false);
    }
  }, [page, appliedSearch, statusFilter, minDpdFilter]);

  React.useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("pageSize", "15");
    if (appliedSearch) params.set("search", appliedSearch);
    if (statusFilter) params.set("status", statusFilter);
    if (minDpdFilter) params.set("minDpd", minDpdFilter);

    fetch(`/api/delinquency?${params.toString()}`, { cache: "no-store" })
      .then(async (response) => {
        const payload = (await response.json()) as
          | (DelinquencyListResponseDto & { error?: undefined })
          | { error?: string };
        if (!active) return;
        if (!response.ok || !("episodes" in payload)) {
          setErrorMessage(
            ("error" in payload && payload.error) ||
              "Failed to load delinquency episodes."
          );
          return;
        }
        setErrorMessage(undefined);
        setItems(payload.episodes);
        setSummary(payload.summary);
        setPagination(payload.pagination);
      })
      .catch(() => {
        if (active) {
          setErrorMessage("Network error while loading delinquency episodes.");
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [page, appliedSearch, statusFilter, minDpdFilter]);

  const pageMissedInstallments = React.useMemo(
    () => items.reduce((acc, item) => acc + item.episode.missedInstallments, 0),
    [items]
  );

  const bucketChartData = React.useMemo(
    () => [
      { bucket: "1–30 DPD", count: summary.buckets.dpd1To30Count },
      { bucket: "31–60 DPD", count: summary.buckets.dpd31To60Count },
      { bucket: "61–90 DPD", count: summary.buckets.dpd61To90Count },
      { bucket: "90+ DPD", count: summary.buckets.dpd90PlusCount },
    ],
    [summary.buckets]
  );

  async function handleRecalculatePortfolio() {
    setActionError(null);
    setActionBanner(null);
    setIsRecalculating(true);

    try {
      const response = await fetch("/api/delinquency/recalculate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const payload = (await response.json()) as {
        error?: string;
        loansEvaluated?: number;
        episodesCreated?: number;
        episodesResolved?: number;
      };

      if (!response.ok) {
        setActionError(payload.error ?? "Failed to recalculate portfolio.");
        return;
      }

      setActionBanner(
        `Evaluated ${payload.loansEvaluated ?? 0} loan(s): ${payload.episodesCreated ?? 0} episode(s) opened, ${payload.episodesResolved ?? 0} resolved.`
      );
      await refreshEpisodes();
    } catch {
      setActionError("Network error while recalculating portfolio.");
    } finally {
      setIsRecalculating(false);
    }
  }

  async function handleToggleEscalation(
    episodeId: string,
    nextStatus: "escalated" | "active"
  ) {
    setActionError(null);
    setActionBanner(null);
    setMutatingId(episodeId);

    try {
      const response = await fetch(`/api/delinquency/${episodeId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
          reason:
            nextStatus === "escalated"
              ? "Escalated from Delinquency Control Dashboard"
              : "Returned to active monitoring",
        }),
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        setActionError(payload.error ?? "Failed to update episode status.");
        return;
      }
      await refreshEpisodes();
    } catch {
      setActionError("Network error while updating episode status.");
    } finally {
      setMutatingId(null);
    }
  }

  const columns: DataTableColumn<DelinquencyListItemDto>[] = [
    {
      key: "loan",
      header: "Loan Account",
      render: (item) =>
        item.loan ? (
          <Link
            href={`/loans/${item.loan.id}`}
            className="inline-flex items-center gap-1 font-medium text-white hover:text-blue-300"
          >
            <span>{item.loan.loanAccountNumber}</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
          </Link>
        ) : (
          <span className="text-xs text-slate-500">—</span>
        ),
    },
    {
      key: "borrower",
      header: "Borrower",
      render: (item) =>
        item.borrower ? (
          <Link
            href={`/borrowers/${item.borrower.id}`}
            className="block space-y-0.5 text-xs hover:text-blue-300"
          >
            <p className="font-medium text-slate-200">{item.borrower.fullName}</p>
            <p className="font-mono text-[11px] text-slate-400">
              {item.borrower.customerRefNo}
            </p>
          </Link>
        ) : (
          <span className="text-xs text-slate-500">—</span>
        ),
    },
    {
      key: "dpd",
      header: "DPD",
      render: (item) => (
        <Badge
          variant={
            item.episode.dpd > 60
              ? "danger"
              : item.episode.dpd > 0
                ? "warning"
                : "default"
          }
        >
          {item.episode.dpd} days
        </Badge>
      ),
    },
    {
      key: "missed",
      header: "Missed EMIs",
      render: (item) => formatCount(item.episode.missedInstallments),
    },
    {
      key: "overdue",
      header: "Overdue Amount",
      align: "right",
      render: (item) => (
        <span className="font-medium text-white">
          {formatPaiseINR(item.episode.totalOverduePaise)}
        </span>
      ),
    },
    {
      key: "dates",
      header: "Start / Resolution",
      render: (item) => (
        <div className="text-xs">
          <p className="text-slate-300">Start: {item.episode.startDate}</p>
          <p className="text-slate-500">
            {item.episode.resolutionDate
              ? `Resolved: ${item.episode.resolutionDate}`
              : `Last pay: ${item.episode.lastPaymentDate ?? "—"}`}
          </p>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (item) => <DelinquencyStatusBadge status={item.episode.status} />,
    },
    ...(canManage
      ? [
          {
            key: "actions",
            header: "Action",
            render: (item: DelinquencyListItemDto) => {
              const busy = mutatingId === item.episode.id;
              if (item.episode.status === "active") {
                return (
                  <Button
                    variant="outline"
                    size="sm"
                    isLoading={busy}
                    onClick={() =>
                      void handleToggleEscalation(item.episode.id, "escalated")
                    }
                  >
                    Escalate
                  </Button>
                );
              }
              if (item.episode.status === "escalated") {
                return (
                  <Button
                    variant="ghost"
                    size="sm"
                    isLoading={busy}
                    onClick={() =>
                      void handleToggleEscalation(item.episode.id, "active")
                    }
                  >
                    De-escalate
                  </Button>
                );
              }
              return <span className="text-xs text-slate-500">—</span>;
            },
          } satisfies DataTableColumn<DelinquencyListItemDto>,
        ]
      : []),
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Phase 2 · Module E"
        title="Delinquency & DPD Control"
        description="Deterministic Days Past Due calculation, missed-installment tracking, and episode resolution history."
        badgeLabel={supabaseStatus.dataMode === "live" ? "Live Ledger" : "Demo Environment"}
        badgeVariant={supabaseStatus.dataMode === "live" ? "live" : "demo"}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void refreshEpisodes()}
              disabled={isLoading}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh</span>
            </Button>
            {canManage && (
              <Button
                variant="primary"
                size="sm"
                isLoading={isRecalculating}
                onClick={() => void handleRecalculatePortfolio()}
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                <span>Recalculate Portfolio DPD</span>
              </Button>
            )}
          </>
        }
      />

      {actionBanner && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          {actionBanner}
        </div>
      )}
      {actionError && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          {actionError}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          title="Open Delinquency Cases"
          value={formatCount(summary.activeCount + summary.escalatedCount)}
          subtitle={`${summary.activeCount} active · ${summary.escalatedCount} escalated`}
          icon={AlertTriangle}
          badgeVariant={
            summary.activeCount + summary.escalatedCount > 0 ? "danger" : "success"
          }
        />
        <MetricCard
          title="Total Overdue Amount"
          value={formatPaiseINR(summary.totalOverduePaise)}
          subtitle="Across open delinquency episodes"
          icon={Wallet}
          badgeVariant="warning"
        />
        <MetricCard
          title="Missed Installments (Page)"
          value={formatCount(pageMissedInstallments)}
          subtitle="Unpaid past-due EMI count"
          icon={CalendarX2}
        />
        <MetricCard
          title="Resolved Episodes"
          value={formatCount(summary.resolvedCount)}
          subtitle={`${summary.closedCount} closed historical`}
          icon={CheckCircle2}
          badgeVariant="success"
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">DPD Distribution (Open Cases)</CardTitle>
          <CardDescription>
            Cohort distribution across 1–30, 31–60, 61–90, and 90+ DPD buckets without automated regulatory NPA overrides.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="h-52 w-full">
            {mounted ? (
              <ResponsiveContainer width="100%" height="100%" minWidth={260}>
                <BarChart data={bucketChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis
                    dataKey="bucket"
                    stroke="#94a3b8"
                    fontSize={11}
                    tickLine={false}
                  />
                  <YAxis
                    stroke="#94a3b8"
                    fontSize={11}
                    allowDecimals={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#0c1322",
                      borderColor: "#1e293b",
                      borderRadius: "8px",
                      color: "#e2e8f0",
                      fontSize: "12px",
                    }}
                  />
                  <Bar dataKey="count" fill="#f59e0b" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Delinquency Episodes</CardTitle>
            <CardDescription>
              Filter by status, minimum DPD, borrower name, customer ref, or loan account number.
            </CardDescription>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              setAppliedSearch(searchInput.trim());
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <div className="relative w-52">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-500" />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search borrower or loan..."
                className="pl-8"
              />
            </div>
            <select
              aria-label="Filter delinquency status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-lg border border-slate-700/80 bg-[#0A101D] px-3 text-xs text-slate-200"
            >
              <option value="">All Statuses</option>
              {DELINQUENCY_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st.toUpperCase()}
                </option>
              ))}
            </select>
            <select
              aria-label="Minimum DPD filter"
              value={minDpdFilter}
              onChange={(e) => {
                setMinDpdFilter(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-lg border border-slate-700/80 bg-[#0A101D] px-3 text-xs text-slate-200"
            >
              <option value="">Any DPD</option>
              <option value="1">1+ DPD</option>
              <option value="31">31+ DPD</option>
              <option value="61">61+ DPD</option>
              <option value="91">90+ DPD</option>
            </select>
            <Button type="submit" variant="secondary" size="sm">
              Apply
            </Button>
          </form>
        </CardHeader>
        <CardContent className="space-y-4">
          <DataTable
            columns={columns}
            data={items}
            getRowKey={(item) => item.episode.id}
            isLoading={isLoading}
            errorMessage={errorMessage}
            onRetry={() => void refreshEpisodes()}
            emptyBadge="Clean Portfolio"
            emptyTitle="No delinquency episodes found"
            emptyDescription="No delinquency records matched your current filters."
            caption="Delinquency episodes table"
          />
          <PaginationControls
            page={pagination.page}
            totalPages={pagination.totalPages}
            total={pagination.total}
            pageSize={pagination.pageSize}
            onPageChange={setPage}
            disabled={isLoading}
          />
        </CardContent>
      </Card>
    </div>
  );
}
