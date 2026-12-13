"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Briefcase,
  CalendarClock,
  CheckCircle2,
  Handshake,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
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
import type { AuthUserContext } from "@/types/auth";
import type { SupabaseStatusSummary } from "@/types/platform";
import {
  COLLECTION_CASE_STATUSES,
  COLLECTION_PRIORITY_CATEGORIES,
  COLLECTION_PROMISE_STATUSES,
} from "@/types/phase3";
import { hasPermission } from "@/lib/auth/rbac";
import {
  formatCount,
  formatPaiseINR,
  formatTimestampIST,
} from "@/lib/utils/format";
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
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { TableSkeleton } from "@/components/ui/loading-skeleton";
import { PageHeader } from "@/components/ui/page-header";
import { PaginationControls } from "@/components/ui/pagination-controls";
import {
  AgentCapacityBadge,
  CollectionCaseStatusBadge,
  CollectionPriorityBadge,
  PromiseStatusBadge,
  formatRecommendedActionLabel,
} from "@/components/ui/phase3-badges";
import type {
  DelinquencyListItemDto,
  DelinquencyListResponseDto,
} from "@/features/delinquency/types";
import type {
  AgentWorkloadOverviewDto,
  CollectionAssignmentHistoryItemDto,
  CollectionAssignmentListResponseDto,
  CollectionCaseListItemDto,
  CollectionCaseListResponseDto,
  PrioritizeCasesResultDto,
  PromiseListItemDto,
  PromiseListResponseDto,
} from "../types";

const emptySubscribe = () => () => {};

type ActiveTab = "cases" | "promises" | "assignments";

export function CollectionsDashboard({
  authContext,
  supabaseStatus,
}: {
  authContext: AuthUserContext;
  supabaseStatus: SupabaseStatusSummary;
}) {
  const canManageCases = hasPermission(authContext.role, "collections:manage");
  const canViewWorkload = hasPermission(authContext.role, "agents:read");
  const canManagePromises = hasPermission(
    authContext.role,
    "collections:ptp_manage"
  );

  const mounted = React.useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const [activeTab, setActiveTab] = React.useState<ActiveTab>("cases");

  // Cases state
  const [cases, setCases] = React.useState<CollectionCaseListItemDto[]>([]);
  const [caseSummary, setCaseSummary] = React.useState<
    CollectionCaseListResponseDto["summary"]
  >({
    openCount: 0,
    inProgressCount: 0,
    ptpActiveCount: 0,
    escalatedCount: 0,
    resolvedCount: 0,
    closedCount: 0,
    totalOverduePaise: "0",
  });
  const [casePagination, setCasePagination] = React.useState({
    page: 1,
    pageSize: 15,
    total: 0,
    totalPages: 1,
  });
  const [searchInput, setSearchInput] = React.useState("");
  const [appliedSearch, setAppliedSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("");
  const [priorityFilter, setPriorityFilter] = React.useState("");
  const [casePage, setCasePage] = React.useState(1);
  const [casesLoading, setCasesLoading] = React.useState(true);
  const [casesError, setCasesError] = React.useState<string | undefined>();

  // Promises state
  const [promises, setPromises] = React.useState<PromiseListItemDto[]>([]);
  const [promiseSummary, setPromiseSummary] = React.useState<
    PromiseListResponseDto["summary"]
  >({
    pendingCount: 0,
    keptCount: 0,
    partiallyKeptCount: 0,
    brokenCount: 0,
    cancelledCount: 0,
    totalPromisedPaise: "0",
    totalFulfilledPaise: "0",
  });
  const [promisePagination, setPromisePagination] = React.useState({
    page: 1,
    pageSize: 15,
    total: 0,
    totalPages: 1,
  });
  const [promiseStatusFilter, setPromiseStatusFilter] = React.useState("");
  const [overduePromisesOnly, setOverduePromisesOnly] = React.useState(false);
  const [promisePage, setPromisePage] = React.useState(1);

  // Assignment history & workload state
  const [assignments, setAssignments] = React.useState<
    CollectionAssignmentHistoryItemDto[]
  >([]);
  const [assignmentPagination, setAssignmentPagination] = React.useState({
    page: 1,
    pageSize: 15,
    total: 0,
    totalPages: 1,
  });
  const [assignmentPage, setAssignmentPage] = React.useState(1);
  const [workload, setWorkload] =
    React.useState<AgentWorkloadOverviewDto | null>(null);

  // Action banners & modals
  const [actionMessage, setActionMessage] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [isPrioritizing, setIsPrioritizing] = React.useState(false);
  const [mutatingPromiseId, setMutatingPromiseId] = React.useState<
    string | null
  >(null);

  // Create case from episode form
  const [showCreateForm, setShowCreateForm] = React.useState(false);
  const [openEpisodes, setOpenEpisodes] = React.useState<
    DelinquencyListItemDto[]
  >([]);
  const [selectedEpisodeId, setSelectedEpisodeId] = React.useState("");
  const [initialAgentId, setInitialAgentId] = React.useState("");
  const [nextFollowUpAt, setNextFollowUpAt] = React.useState("");
  const [isCreatingCase, setIsCreatingCase] = React.useState(false);

  const loadCases = React.useCallback(async () => {
    setCasesLoading(true);
    setCasesError(undefined);

    const params = new URLSearchParams();
    params.set("page", String(casePage));
    params.set("pageSize", "15");
    if (appliedSearch) params.set("search", appliedSearch);
    if (statusFilter) params.set("status", statusFilter);
    if (priorityFilter) params.set("priorityCategory", priorityFilter);

    try {
      const response = await fetch(
        `/api/collections/cases?${params.toString()}`,
        { cache: "no-store" }
      );
      const payload = (await response.json()) as
        | (CollectionCaseListResponseDto & { error?: undefined })
        | { error?: string };

      if (!response.ok || !("cases" in payload)) {
        setCasesError(
          ("error" in payload && payload.error) ||
            "Failed to load collection cases."
        );
        return;
      }

      setCases(payload.cases);
      setCaseSummary(payload.summary);
      setCasePagination(payload.pagination);
    } catch {
      setCasesError("Network error while loading collection cases.");
    } finally {
      setCasesLoading(false);
    }
  }, [casePage, appliedSearch, statusFilter, priorityFilter]);

  const loadPromises = React.useCallback(async () => {
    const params = new URLSearchParams();
    params.set("page", String(promisePage));
    params.set("pageSize", "15");
    if (promiseStatusFilter) params.set("status", promiseStatusFilter);
    if (overduePromisesOnly) params.set("overdueOnly", "true");

    try {
      const response = await fetch(
        `/api/collections/promises?${params.toString()}`,
        { cache: "no-store" }
      );
      const payload = (await response.json()) as
        | (PromiseListResponseDto & { error?: undefined })
        | { error?: string };
      if (response.ok && "promises" in payload) {
        setPromises(payload.promises);
        setPromiseSummary(payload.summary);
        setPromisePagination(payload.pagination);
      }
    } catch {
      // Summary remains resilient if secondary tab fails silently
    }
  }, [promisePage, promiseStatusFilter, overduePromisesOnly]);

  const loadAssignments = React.useCallback(async () => {
    const params = new URLSearchParams();
    params.set("page", String(assignmentPage));
    params.set("pageSize", "15");

    try {
      const response = await fetch(
        `/api/collections/assignments?${params.toString()}`,
        { cache: "no-store" }
      );
      const payload = (await response.json()) as
        | (CollectionAssignmentListResponseDto & { error?: undefined })
        | { error?: string };
      if (response.ok && "assignments" in payload) {
        setAssignments(payload.assignments);
        setAssignmentPagination(payload.pagination);
      }
    } catch {
      // Secondary history view fails gracefully
    }
  }, [assignmentPage]);

  const loadWorkload = React.useCallback(async () => {
    if (!canViewWorkload) return;
    try {
      const response = await fetch("/api/collections/agents/workload", {
        cache: "no-store",
      });
      const payload = (await response.json()) as
        | (AgentWorkloadOverviewDto & { error?: undefined })
        | { error?: string };
      if (response.ok && "agents" in payload) {
        setWorkload(payload);
      }
    } catch {
      // Secondary workload panel fails gracefully
    }
  }, [canViewWorkload]);

  React.useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    params.set("page", String(casePage));
    params.set("pageSize", "15");
    if (appliedSearch) params.set("search", appliedSearch);
    if (statusFilter) params.set("status", statusFilter);
    if (priorityFilter) params.set("priorityCategory", priorityFilter);

    fetch(`/api/collections/cases?${params.toString()}`, { cache: "no-store" })
      .then(async (response) => {
        const payload = (await response.json()) as
          | (CollectionCaseListResponseDto & { error?: undefined })
          | { error?: string };
        if (!active) return;

        if (!response.ok || !("cases" in payload)) {
          setCasesError(
            ("error" in payload && payload.error) ||
              "Failed to load collection cases."
          );
          return;
        }

        setCasesError(undefined);
        setCases(payload.cases);
        setCaseSummary(payload.summary);
        setCasePagination(payload.pagination);
      })
      .catch(() => {
        if (active) {
          setCasesError("Network error while loading collection cases.");
        }
      })
      .finally(() => {
        if (active) setCasesLoading(false);
      });

    return () => {
      active = false;
    };
  }, [casePage, appliedSearch, statusFilter, priorityFilter]);

  React.useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    params.set("page", String(promisePage));
    params.set("pageSize", "15");
    if (promiseStatusFilter) params.set("status", promiseStatusFilter);
    if (overduePromisesOnly) params.set("overdueOnly", "true");

    fetch(`/api/collections/promises?${params.toString()}`, {
      cache: "no-store",
    })
      .then(async (response) => {
        const payload = (await response.json()) as
          | (PromiseListResponseDto & { error?: undefined })
          | { error?: string };
        if (active && response.ok && "promises" in payload) {
          setPromises(payload.promises);
          setPromiseSummary(payload.summary);
          setPromisePagination(payload.pagination);
        }
      })
      .catch(() => {
        // Secondary tab fails gracefully
      });

    return () => {
      active = false;
    };
  }, [promisePage, promiseStatusFilter, overduePromisesOnly]);

  React.useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    params.set("page", String(assignmentPage));
    params.set("pageSize", "15");

    fetch(`/api/collections/assignments?${params.toString()}`, {
      cache: "no-store",
    })
      .then(async (response) => {
        const payload = (await response.json()) as
          | (CollectionAssignmentListResponseDto & { error?: undefined })
          | { error?: string };
        if (active && response.ok && "assignments" in payload) {
          setAssignments(payload.assignments);
          setAssignmentPagination(payload.pagination);
        }
      })
      .catch(() => {
        // Secondary tab fails gracefully
      });

    return () => {
      active = false;
    };
  }, [assignmentPage]);

  React.useEffect(() => {
    if (!canViewWorkload) return;
    let active = true;

    fetch("/api/collections/agents/workload", { cache: "no-store" })
      .then(async (response) => {
        const payload = (await response.json()) as
          | (AgentWorkloadOverviewDto & { error?: undefined })
          | { error?: string };
        if (active && response.ok && "agents" in payload) {
          setWorkload(payload);
        }
      })
      .catch(() => {
        // Secondary panel fails gracefully
      });

    return () => {
      active = false;
    };
  }, [canViewWorkload]);

  async function handleToggleCreateForm() {
    const nextOpen = !showCreateForm;
    setShowCreateForm(nextOpen);
    if (nextOpen && openEpisodes.length === 0) {
      try {
        const res = await fetch(
          "/api/delinquency?status=active&page=1&pageSize=25",
          { cache: "no-store" }
        );
        const payload = (await res.json()) as DelinquencyListResponseDto;
        if (res.ok && Array.isArray(payload.episodes)) {
          setOpenEpisodes(payload.episodes);
        }
      } catch {
        // User can still refresh manually
      }
    }
  }

  async function handleCreateCase(e: React.FormEvent) {
    e.preventDefault();
    setActionError(null);
    setActionMessage(null);
    setIsCreatingCase(true);

    try {
      const response = await fetch("/api/collections/cases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          delinquencyEpisodeId: selectedEpisodeId,
          assignedAgentId: initialAgentId || null,
          status: initialAgentId ? "in_progress" : "open",
          nextFollowUpAt: nextFollowUpAt
            ? new Date(nextFollowUpAt).toISOString()
            : null,
        }),
      });
      const payload = (await response.json()) as {
        collectionCase?: { caseNumber: string };
        error?: string;
      };

      if (!response.ok || !payload.collectionCase) {
        setActionError(payload.error ?? "Failed to open collection case.");
        return;
      }

      setActionMessage(
        `Opened collection case ${payload.collectionCase.caseNumber}.`
      );
      setShowCreateForm(false);
      setSelectedEpisodeId("");
      setInitialAgentId("");
      setNextFollowUpAt("");
      await Promise.all([loadCases(), loadWorkload(), loadAssignments()]);
    } catch {
      setActionError("Network error while opening collection case.");
    } finally {
      setIsCreatingCase(false);
    }
  }

  async function handleRunPrioritisation() {
    setActionError(null);
    setActionMessage(null);
    setIsPrioritizing(true);

    try {
      const response = await fetch("/api/collections/cases/prioritize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const payload = (await response.json()) as
        | (PrioritizeCasesResultDto & { error?: undefined })
        | { error?: string };

      if (!response.ok || !("casesEvaluated" in payload)) {
        setActionError(
          ("error" in payload && payload.error) ||
            "Failed to run collection prioritisation."
        );
        return;
      }

      setActionMessage(
        `Evaluated and updated ${payload.casesEvaluated} active collection case(s) using ${payload.scoringVersion}.`
      );
      await Promise.all([loadCases(), loadWorkload()]);
    } catch {
      setActionError("Network error while running prioritisation.");
    } finally {
      setIsPrioritizing(false);
    }
  }

  async function handleMarkPromiseBroken(promiseId: string) {
    setActionError(null);
    setActionMessage(null);
    setMutatingPromiseId(promiseId);

    try {
      const response = await fetch(`/api/collections/promises/${promiseId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: "broken",
          reason: "Marked broken from collections workbench",
        }),
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        setActionError(payload.error ?? "Failed to update promise status.");
        return;
      }
      setActionMessage("Promise status updated to broken.");
      await Promise.all([loadPromises(), loadCases()]);
    } catch {
      setActionError("Network error while updating promise.");
    } finally {
      setMutatingPromiseId(null);
    }
  }

  const activeCaseTotal =
    caseSummary.openCount +
    caseSummary.inProgressCount +
    caseSummary.ptpActiveCount +
    caseSummary.escalatedCount;

  const statusChartData = React.useMemo(
    () => [
      { stage: "Open", count: caseSummary.openCount },
      { stage: "In Progress", count: caseSummary.inProgressCount },
      { stage: "PTP Active", count: caseSummary.ptpActiveCount },
      { stage: "Escalated", count: caseSummary.escalatedCount },
      { stage: "Resolved", count: caseSummary.resolvedCount },
    ],
    [caseSummary]
  );

  const caseColumns: DataTableColumn<CollectionCaseListItemDto>[] = [
    {
      key: "caseNumber",
      header: "Case",
      render: (item) => (
        <div className="space-y-0.5">
          <Link
            href={`/collections/${item.collectionCase.id}`}
            className="inline-flex items-center gap-1 font-medium text-blue-300 hover:text-blue-200"
          >
            {item.collectionCase.caseNumber}
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
          <p className="text-[11px] text-slate-400">
            {item.borrower?.fullName ?? "Borrower"} •{" "}
            {item.loan?.loanAccountNumber ?? "Loan"}
          </p>
        </div>
      ),
    },
    {
      key: "dpd",
      header: "DPD / Overdue",
      align: "right",
      render: (item) => (
        <div className="text-right">
          <p className="font-semibold text-white">
            {formatPaiseINR(item.collectionCase.overduePaiseSnapshot)}
          </p>
          <p className="text-[11px] text-slate-400">
            {item.collectionCase.dpdSnapshot} DPD
          </p>
        </div>
      ),
    },
    {
      key: "priority",
      header: "Operational Priority",
      render: (item) => (
        <div className="space-y-1">
          <CollectionPriorityBadge
            category={item.collectionCase.priorityCategory}
            score={item.collectionCase.priorityScore}
          />
          <p className="text-[11px] text-slate-400">
            {formatRecommendedActionLabel(
              item.collectionCase.recommendedAction
            )}
          </p>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (item) => (
        <CollectionCaseStatusBadge status={item.collectionCase.status} />
      ),
    },
    {
      key: "agent",
      header: "Assigned Agent",
      render: (item) =>
        item.assignedAgent ? (
          <div className="space-y-0.5">
            <p className="text-xs font-medium text-slate-200">
              {item.assignedAgent.fullName}
            </p>
            <p className="text-[11px] text-slate-400">
              {item.assignedAgent.email}
            </p>
          </div>
        ) : (
          <span className="text-xs text-amber-300">Unassigned</span>
        ),
    },
    {
      key: "followUp",
      header: "Next Follow-Up",
      render: (item) => (
        <span className="text-xs text-slate-300">
          {item.collectionCase.nextFollowUpAt
            ? formatTimestampIST(item.collectionCase.nextFollowUpAt)
            : "Not scheduled"}
        </span>
      ),
    },
  ];

  const promiseColumns: DataTableColumn<PromiseListItemDto>[] = [
    {
      key: "case",
      header: "Case / Borrower",
      render: (item) => (
        <div className="space-y-0.5">
          <Link
            href={`/collections/${item.promise.caseId}`}
            className="inline-flex items-center gap-1 font-medium text-blue-300 hover:text-blue-200"
          >
            {item.caseNumber ?? "View Case"}
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
          <p className="text-[11px] text-slate-400">
            {item.borrowerName ?? "Borrower"} •{" "}
            {item.loanAccountNumber ?? "Loan"}
          </p>
        </div>
      ),
    },
    {
      key: "amounts",
      header: "Promised vs Fulfilled",
      align: "right",
      render: (item) => (
        <div className="text-right">
          <p className="font-semibold text-white">
            {formatPaiseINR(item.promise.promisedAmountPaise)}
          </p>
          <p className="text-[11px] text-emerald-300">
            Fulfilled: {formatPaiseINR(item.promise.fulfilledAmountPaise)}
          </p>
        </div>
      ),
    },
    {
      key: "promisedDate",
      header: "Promised Date",
      render: (item) => (
        <span className="text-xs text-slate-200">
          {item.promise.promisedDate}
        </span>
      ),
    },
    {
      key: "status",
      header: "Promise Status",
      render: (item) => <PromiseStatusBadge status={item.promise.status} />,
    },
    {
      key: "actions",
      header: "Action",
      render: (item) => (
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/collections/${item.promise.caseId}`}>
            <Button variant="outline" size="sm">
              Reconcile
            </Button>
          </Link>
          {canManagePromises && item.promise.status === "pending" && (
            <Button
              variant="ghost"
              size="sm"
              disabled={mutatingPromiseId === item.promise.id}
              onClick={() => handleMarkPromiseBroken(item.promise.id)}
            >
              Mark Broken
            </Button>
          )}
        </div>
      ),
    },
  ];

  const assignmentColumns: DataTableColumn<CollectionAssignmentHistoryItemDto>[] =
    [
      {
        key: "case",
        header: "Case",
        render: (item) => (
          <Link
            href={`/collections/${item.assignment.caseId}`}
            className="inline-flex items-center gap-1 font-medium text-blue-300 hover:text-blue-200"
          >
            {item.caseNumber ?? item.assignment.caseId.slice(0, 8)}
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        ),
      },
      {
        key: "fromAgent",
        header: "From Agent",
        render: (item) => (
          <span className="text-xs text-slate-300">
            {item.fromAgent?.fullName ?? "Unassigned"}
          </span>
        ),
      },
      {
        key: "toAgent",
        header: "To Agent",
        render: (item) => (
          <span className="text-xs font-medium text-white">
            {item.toAgent?.fullName ?? "Unassigned"}
          </span>
        ),
      },
      {
        key: "reason",
        header: "Reason",
        render: (item) => (
          <span className="text-xs text-slate-300">
            {item.assignment.reason}
          </span>
        ),
      },
      {
        key: "assignedAt",
        header: "Timestamp (IST)",
        render: (item) => (
          <span className="text-xs text-slate-400">
            {formatTimestampIST(item.assignment.assignedAt)}
          </span>
        ),
      },
    ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Intelligent Collections • ${
          authContext.institutionName ?? "RecoverIQ"
        }`}
        badgeLabel={supabaseStatus.configured ? "Live Ledger" : "Demo Shell"}
        badgeVariant={supabaseStatus.configured ? "live" : "warning"}
        title="Collections Case Workbench"
        description={
          canManageCases
            ? "Prioritize overdue cases with explainable reason codes, coordinate agent capacity, and reconcile confirmed promises-to-pay."
            : "Assigned recovery queue with outreach activity logging, promise tracking, and explainable next-action guidance."
        }
        actions={
          canManageCases ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleRunPrioritisation}
                disabled={isPrioritizing}
              >
                <Sparkles className="h-4 w-4" />
                {isPrioritizing ? "Scoring..." : "Run Prioritisation"}
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleToggleCreateForm}
              >
                <Plus className="h-4 w-4" />
                Open Collection Case
              </Button>
            </div>
          ) : (
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadCases()}
            >
              <RefreshCw className="h-4 w-4" />
              Refresh Queue
            </Button>
          )
        }
      />

      {actionMessage && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-4 py-3 text-sm text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>{actionMessage}</span>
        </div>
      )}

      {actionError && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-950/30 px-4 py-3 text-sm text-rose-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Open Collection Case Drawer Form (Admin / Manager only) */}
      {showCreateForm && canManageCases && (
        <Card className="border-blue-500/30 bg-[#0D1526]">
          <CardHeader>
            <CardTitle>Open Collection Case from Delinquency Episode</CardTitle>
            <CardDescription>
              Select an active or escalated delinquency episode without an open
              case. Operational priority is computed deterministically on
              creation.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={handleCreateCase}
              className="grid gap-4 md:grid-cols-3"
            >
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">
                  Delinquency Episode
                </label>
                <select
                  required
                  value={selectedEpisodeId}
                  onChange={(e) => setSelectedEpisodeId(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm text-white"
                >
                  <option value="">Select episode...</option>
                  {openEpisodes.map((ep) => (
                    <option key={ep.episode.id} value={ep.episode.id}>
                      {ep.borrower?.fullName ?? "Borrower"} •{" "}
                      {ep.loan?.loanAccountNumber ?? "Loan"} ({ep.episode.dpd}{" "}
                      DPD, {formatPaiseINR(ep.episode.totalOverduePaise)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">
                  Initial Agent (Optional)
                </label>
                <select
                  value={initialAgentId}
                  onChange={(e) => setInitialAgentId(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm text-white"
                >
                  <option value="">Leave unassigned</option>
                  {(workload?.agents ?? []).map((agent) => (
                    <option key={agent.userId} value={agent.userId}>
                      {agent.fullName} ({agent.activeCaseCount} active •{" "}
                      {agent.capacityStatus})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">
                  Next Follow-Up (Optional)
                </label>
                <Input
                  type="datetime-local"
                  value={nextFollowUpAt}
                  onChange={(e) => setNextFollowUpAt(e.target.value)}
                />
              </div>

              <div className="flex items-center gap-2 md:col-span-3">
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={isCreatingCase || !selectedEpisodeId}
                >
                  {isCreatingCase ? "Opening Case..." : "Create Case"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowCreateForm(false)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* KPI Metrics */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          title="Active Cases"
          value={formatCount(activeCaseTotal)}
          subtitle={`${caseSummary.openCount} open • ${caseSummary.inProgressCount} in progress`}
          icon={Briefcase}
          badgeLabel="Queue"
          badgeVariant="info"
        />
        <MetricCard
          title="Overdue Exposure"
          value={formatPaiseINR(caseSummary.totalOverduePaise)}
          subtitle="Snapshot across active cases"
          icon={Wallet}
          badgeLabel="Exposure"
          badgeVariant="warning"
        />
        <MetricCard
          title="Escalated Cases"
          value={formatCount(caseSummary.escalatedCount)}
          subtitle={`${caseSummary.ptpActiveCount} cases with active PTP`}
          icon={AlertTriangle}
          badgeLabel="Urgent"
          badgeVariant="danger"
        />
        <MetricCard
          title="Promise Fulfilment"
          value={formatPaiseINR(promiseSummary.totalFulfilledPaise)}
          subtitle={`${promiseSummary.pendingCount} pending • ${formatPaiseINR(
            promiseSummary.totalPromisedPaise
          )} promised`}
          icon={Handshake}
          badgeLabel="Confirmed"
          badgeVariant="success"
        />
      </div>

      {/* Charts & Agent Workload */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Collection Lifecycle Distribution</CardTitle>
            <CardDescription>
              Case counts across operational resolution stages.
            </CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            {mounted ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={statusChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                  <XAxis dataKey="stage" stroke="#94A3B8" fontSize={12} />
                  <YAxis
                    stroke="#94A3B8"
                    fontSize={12}
                    allowDecimals={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#0F172A",
                      borderColor: "#1E293B",
                      color: "#F8FAFC",
                    }}
                  />
                  <Bar dataKey="count" fill="#3B82F6" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full animate-pulse rounded-lg bg-slate-900/50" />
            )}
          </CardContent>
        </Card>

        {canViewWorkload ? (
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-blue-400" />
                  Agent Workload &amp; Capacity
                </CardTitle>
                <CardDescription>
                  {workload
                    ? `${workload.totalActiveAgents} active agents • ${workload.unassignedActiveCasesCount} unassigned (${formatPaiseINR(
                        workload.unassignedOverduePaise
                      )})`
                    : "Loading institution agent capacity..."}
                </CardDescription>
              </div>
              {workload && workload.unassignedActiveCasesCount > 0 && (
                <Badge variant="warning">
                  {workload.unassignedActiveCasesCount} Unassigned
                </Badge>
              )}
            </CardHeader>
            <CardContent className="space-y-3">
              {workload && workload.agents.length > 0 ? (
                workload.agents.slice(0, 5).map((agent) => (
                  <div
                    key={agent.userId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-2.5"
                  >
                    <div>
                      <p className="text-sm font-medium text-white">
                        {agent.fullName}
                      </p>
                      <p className="text-xs text-slate-400">
                        {agent.activeCaseCount} active •{" "}
                        {formatPaiseINR(agent.totalOverduePaise)} •{" "}
                        {agent.followUpsDueCount} follow-up(s) due
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-400">
                        Load {agent.workloadLoadIndex}
                      </span>
                      <AgentCapacityBadge status={agent.capacityStatus} />
                    </div>
                  </div>
                ))
              ) : (
                <p className="py-6 text-center text-xs text-slate-400">
                  No active collection agents found in this institution.
                </p>
              )}
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-blue-400" />
                Agent Queue Guidance
              </CardTitle>
              <CardDescription>
                Scoped strictly to cases assigned to your account.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-slate-300">
              <p>
                • Priority scores reflect operational urgency (DPD, overdue
                exposure, broken PTPs, and recent payment behaviour) — never a
                black-box Probability of Default.
              </p>
              <p>
                • Logging a Promise-to-Pay tracks borrower commitment only; loan
                balances update exclusively when a confirmed payment is recorded
                and verified.
              </p>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
        <Button
          variant={activeTab === "cases" ? "primary" : "ghost"}
          size="sm"
          onClick={() => setActiveTab("cases")}
        >
          Collection Cases ({casePagination.total})
        </Button>
        <Button
          variant={activeTab === "promises" ? "primary" : "ghost"}
          size="sm"
          onClick={() => setActiveTab("promises")}
        >
          Promises to Pay ({promisePagination.total})
        </Button>
        <Button
          variant={activeTab === "assignments" ? "primary" : "ghost"}
          size="sm"
          onClick={() => setActiveTab("assignments")}
        >
          Assignment Audit ({assignmentPagination.total})
        </Button>
      </div>

      {activeTab === "cases" && (
        <Card>
          <CardHeader>
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div>
                <CardTitle>Collection Cases Queue</CardTitle>
                <CardDescription>
                  Click any case number to manage outreach logs, PTPs, lifecycle
                  status, and agent assignment.
                </CardDescription>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setCasePage(1);
                  setAppliedSearch(searchInput.trim());
                }}
                className="flex flex-wrap items-center gap-2"
              >
                <div className="relative">
                  <Search className="pointer-events-none absolute top-2.5 left-2.5 h-4 w-4 text-slate-400" />
                  <Input
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search case, loan, borrower..."
                    className="w-56 pl-8"
                  />
                </div>
                <select
                  aria-label="Filter by case status"
                  value={statusFilter}
                  onChange={(e) => {
                    setCasePage(1);
                    setStatusFilter(e.target.value);
                  }}
                  className="h-10 rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm text-white"
                >
                  <option value="">All Statuses</option>
                  {COLLECTION_CASE_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s.replaceAll("_", " ")}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter by priority category"
                  value={priorityFilter}
                  onChange={(e) => {
                    setCasePage(1);
                    setPriorityFilter(e.target.value);
                  }}
                  className="h-10 rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm text-white"
                >
                  <option value="">All Priorities</option>
                  {COLLECTION_PRIORITY_CATEGORIES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                <Button type="submit" variant="outline" size="sm">
                  Search
                </Button>
              </form>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {casesError ? (
              <ErrorState
                title="Unable to load collection cases"
                message={casesError}
                onRetry={() => void loadCases()}
              />
            ) : casesLoading ? (
              <TableSkeleton rows={5} />
            ) : (
              <DataTable<CollectionCaseListItemDto>
                columns={caseColumns}
                data={cases}
                getRowKey={(row) => row.collectionCase.id}
                emptyTitle="No collection cases found"
                emptyDescription="No collection cases match the current filters or assigned queue."
              />
            )}
            <PaginationControls
              page={casePagination.page}
              pageSize={casePagination.pageSize}
              total={casePagination.total}
              totalPages={casePagination.totalPages}
              onPageChange={setCasePage}
            />
          </CardContent>
        </Card>
      )}

      {activeTab === "promises" && (
        <Card>
          <CardHeader>
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div>
                <CardTitle>Promise-to-Pay (PTP) Tracker</CardTitle>
                <CardDescription>
                  Promises only become kept or partially kept via confirmed
                  payment allocation.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter by promise status"
                  value={promiseStatusFilter}
                  onChange={(e) => {
                    setPromisePage(1);
                    setPromiseStatusFilter(e.target.value);
                  }}
                  className="h-10 rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm text-white"
                >
                  <option value="">All Promise Statuses</option>
                  {COLLECTION_PROMISE_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s.replaceAll("_", " ")}
                    </option>
                  ))}
                </select>
                <label className="inline-flex items-center gap-2 rounded-lg border border-slate-800 px-3 py-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={overduePromisesOnly}
                    onChange={(e) => {
                      setPromisePage(1);
                      setOverduePromisesOnly(e.target.checked);
                    }}
                  />
                  Overdue pending only
                </label>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <DataTable<PromiseListItemDto>
              columns={promiseColumns}
              data={promises}
              getRowKey={(row) => row.promise.id}
              emptyTitle="No promises recorded"
              emptyDescription="No promise-to-pay commitments match the current filters."
            />
            <PaginationControls
              page={promisePagination.page}
              pageSize={promisePagination.pageSize}
              total={promisePagination.total}
              totalPages={promisePagination.totalPages}
              onPageChange={setPromisePage}
            />
          </CardContent>
        </Card>
      )}

      {activeTab === "assignments" && (
        <Card>
          <CardHeader>
            <CardTitle>Assignment &amp; Reassignment Audit Trail</CardTitle>
            <CardDescription>
              Append-only log of collection case ownership changes.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <DataTable<CollectionAssignmentHistoryItemDto>
              columns={assignmentColumns}
              data={assignments}
              getRowKey={(row) => row.assignment.id}
              emptyTitle="No assignment history found"
              emptyDescription="Case assignment history appears once cases are assigned or reassigned."
            />
            <PaginationControls
              page={assignmentPagination.page}
              pageSize={assignmentPagination.pageSize}
              total={assignmentPagination.total}
              totalPages={assignmentPagination.totalPages}
              onPageChange={setAssignmentPage}
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
