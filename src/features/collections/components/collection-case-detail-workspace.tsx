"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Handshake,
  MessageSquarePlus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Wallet,
} from "lucide-react";
import type { AuthUserContext } from "@/types/auth";
import {
  COLLECTION_ACTIVITY_OUTCOMES,
  COLLECTION_ACTIVITY_TYPES,
  type CollectionActivityOutcome,
  type CollectionActivityType,
  type CollectionCaseStatus,
} from "@/types/phase3";
import { hasPermission } from "@/lib/auth/rbac";
import {
  formatPaiseINR,
  formatTimestampIST,
  rupeesInputToPaiseString,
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
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { TableSkeleton } from "@/components/ui/loading-skeleton";
import { PageHeader } from "@/components/ui/page-header";
import {
  ActivityOutcomeBadge,
  AgentCapacityBadge,
  CollectionCaseStatusBadge,
  CollectionPriorityBadge,
  PromiseStatusBadge,
  formatActivityTypeLabel,
  formatRecommendedActionLabel,
} from "@/components/ui/phase3-badges";
import type {
  PaymentListItemDto,
  PaymentListResponseDto,
} from "@/features/payments/types";
import type {
  AgentWorkloadOverviewDto,
  CollectionCaseDetailDto,
} from "../types";

export function CollectionCaseDetailWorkspace({
  caseId,
  authContext,
}: {
  caseId: string;
  authContext: AuthUserContext;
}) {
  const canManageCases = hasPermission(authContext.role, "collections:manage");
  const canAssignCases = hasPermission(authContext.role, "collections:assign");
  const canLogActivity = hasPermission(
    authContext.role,
    "collections:log_activity"
  );
  const canManagePromises = hasPermission(
    authContext.role,
    "collections:ptp_manage"
  );
  const canReconcilePromises = hasPermission(
    authContext.role,
    "collections:ptp_reconcile"
  );

  const [detail, setDetail] = React.useState<CollectionCaseDetailDto | null>(
    null
  );
  const [workload, setWorkload] =
    React.useState<AgentWorkloadOverviewDto | null>(null);
  const [confirmedPayments, setConfirmedPayments] = React.useState<
    PaymentListItemDto[]
  >([]);

  const [isLoading, setIsLoading] = React.useState(true);
  const [errorMessage, setErrorMessage] = React.useState<string | undefined>();
  const [actionMessage, setActionMessage] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);

  // Case lifecycle / reopen state
  const [nextStatus, setNextStatus] =
    React.useState<CollectionCaseStatus>("in_progress");
  const [lifecycleReason, setLifecycleReason] = React.useState("");
  const [reopenReason, setReopenReason] = React.useState("");
  const [isUpdatingCase, setIsUpdatingCase] = React.useState(false);
  const [isPrioritizing, setIsPrioritizing] = React.useState(false);

  // Assignment form state
  const [targetAgentId, setTargetAgentId] = React.useState("");
  const [assignmentReason, setAssignmentReason] = React.useState("");
  const [isAssigning, setIsAssigning] = React.useState(false);

  // Activity form state
  const [activityType, setActivityType] =
    React.useState<CollectionActivityType>("call");
  const [outcome, setOutcome] =
    React.useState<CollectionActivityOutcome>("contacted");
  const [borrowerResponse, setBorrowerResponse] = React.useState("");
  const [activityNotes, setActivityNotes] = React.useState("");
  const [activityFollowUp, setActivityFollowUp] = React.useState("");
  const [correctsActivityId, setCorrectsActivityId] = React.useState("");
  const [isLoggingActivity, setIsLoggingActivity] = React.useState(false);

  // Promise form state
  const [promiseInr, setPromiseInr] = React.useState("");
  const [promisedDate, setPromisedDate] = React.useState(() =>
    new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10)
  );
  const [promiseFollowUpAction, setPromiseFollowUpAction] = React.useState("");
  const [isCreatingPromise, setIsCreatingPromise] = React.useState(false);

  // Promise allocation form state
  const [allocatingPromiseId, setAllocatingPromiseId] = React.useState<
    string | null
  >(null);
  const [selectedPaymentId, setSelectedPaymentId] = React.useState("");
  const [allocateInr, setAllocateInr] = React.useState("");
  const [isAllocating, setIsAllocating] = React.useState(false);

  const loadDetail = React.useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(undefined);

    try {
      const response = await fetch(`/api/collections/cases/${caseId}`, {
        cache: "no-store",
      });
      const payload = (await response.json()) as
        | (CollectionCaseDetailDto & { error?: undefined })
        | { error?: string };

      if (!response.ok || !("collectionCase" in payload)) {
        setErrorMessage(
          ("error" in payload && payload.error) ||
            "Failed to load collection case details."
        );
        return;
      }

      setDetail(payload);
      setNextStatus(payload.collectionCase.status);

      if (canAssignCases) {
        const wRes = await fetch(
          `/api/collections/agents/workload?caseId=${caseId}`,
          { cache: "no-store" }
        );
        const wPayload = (await wRes.json()) as AgentWorkloadOverviewDto;
        if (wRes.ok && Array.isArray(wPayload.agents)) {
          setWorkload(wPayload);
        }
      }

      if (canReconcilePromises && payload.collectionCase.loanId) {
        const pRes = await fetch(
          `/api/payments?loanId=${payload.collectionCase.loanId}&status=confirmed&pageSize=25`,
          { cache: "no-store" }
        );
        const pPayload = (await pRes.json()) as PaymentListResponseDto;
        if (pRes.ok && Array.isArray(pPayload.payments)) {
          setConfirmedPayments(pPayload.payments);
        }
      }
    } catch {
      setErrorMessage("Network error while loading collection case details.");
    } finally {
      setIsLoading(false);
    }
  }, [caseId, canAssignCases, canReconcilePromises]);

  React.useEffect(() => {
    let active = true;
    fetch(`/api/collections/cases/${caseId}`, { cache: "no-store" })
      .then(async (response) => {
        const payload = (await response.json()) as
          | (CollectionCaseDetailDto & { error?: undefined })
          | { error?: string };
        if (!active) return;

        if (!response.ok || !("collectionCase" in payload)) {
          setErrorMessage(
            ("error" in payload && payload.error) ||
              "Failed to load collection case details."
          );
          return;
        }

        setErrorMessage(undefined);
        setDetail(payload);
        setNextStatus(payload.collectionCase.status);

        if (canAssignCases) {
          const wRes = await fetch(
            `/api/collections/agents/workload?caseId=${caseId}`,
            { cache: "no-store" }
          );
          const wPayload = (await wRes.json()) as AgentWorkloadOverviewDto;
          if (active && wRes.ok && Array.isArray(wPayload.agents)) {
            setWorkload(wPayload);
          }
        }

        if (canReconcilePromises && payload.collectionCase.loanId) {
          const pRes = await fetch(
            `/api/payments?loanId=${payload.collectionCase.loanId}&status=confirmed&pageSize=25`,
            { cache: "no-store" }
          );
          const pPayload = (await pRes.json()) as PaymentListResponseDto;
          if (active && pRes.ok && Array.isArray(pPayload.payments)) {
            setConfirmedPayments(pPayload.payments);
          }
        }
      })
      .catch(() => {
        if (active) {
          setErrorMessage("Network error while loading collection case details.");
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [caseId, canAssignCases, canReconcilePromises]);

  async function handleReprioritizeCase() {
    setActionError(null);
    setActionMessage(null);
    setIsPrioritizing(true);

    try {
      const res = await fetch("/api/collections/cases/prioritize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ caseId }),
      });
      const payload = (await res.json()) as { error?: string };
      if (!res.ok) {
        setActionError(payload.error ?? "Failed to re-evaluate priority.");
        return;
      }
      setActionMessage("Operational priority score and next action updated.");
      await loadDetail();
    } catch {
      setActionError("Network error while re-evaluating priority.");
    } finally {
      setIsPrioritizing(false);
    }
  }

  async function handleUpdateCaseStatus(e: React.FormEvent) {
    e.preventDefault();
    setActionError(null);
    setActionMessage(null);
    setIsUpdatingCase(true);

    try {
      const res = await fetch(`/api/collections/cases/${caseId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
          reason: lifecycleReason.trim() || undefined,
        }),
      });
      const payload = (await res.json()) as { error?: string };
      if (!res.ok) {
        setActionError(payload.error ?? "Failed to update case status.");
        return;
      }
      setActionMessage(`Updated collection case status to ${nextStatus}.`);
      setLifecycleReason("");
      await loadDetail();
    } catch {
      setActionError("Network error while updating case status.");
    } finally {
      setIsUpdatingCase(false);
    }
  }

  async function handleReopenCase(e: React.FormEvent) {
    e.preventDefault();
    setActionError(null);
    setActionMessage(null);
    setIsUpdatingCase(true);

    try {
      const res = await fetch(`/api/collections/cases/${caseId}/reopen`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: reopenReason }),
      });
      const payload = (await res.json()) as { error?: string };
      if (!res.ok) {
        setActionError(payload.error ?? "Failed to reopen case.");
        return;
      }
      setActionMessage("Collection case reopened via controlled workflow.");
      setReopenReason("");
      await loadDetail();
    } catch {
      setActionError("Network error while reopening case.");
    } finally {
      setIsUpdatingCase(false);
    }
  }

  async function handleAssignCase(e: React.FormEvent) {
    e.preventDefault();
    setActionError(null);
    setActionMessage(null);
    setIsAssigning(true);

    try {
      const res = await fetch(`/api/collections/cases/${caseId}/assign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          toAgentId: targetAgentId || null,
          reason: assignmentReason,
        }),
      });
      const payload = (await res.json()) as {
        assignedAgent?: { fullName: string } | null;
        error?: string;
      };
      if (!res.ok) {
        setActionError(payload.error ?? "Failed to assign collection case.");
        return;
      }
      setActionMessage(
        payload.assignedAgent
          ? `Assigned case to ${payload.assignedAgent.fullName}.`
          : "Case unassigned."
      );
      setAssignmentReason("");
      setTargetAgentId("");
      await loadDetail();
    } catch {
      setActionError("Network error while assigning case.");
    } finally {
      setIsAssigning(false);
    }
  }

  async function handleLogActivity(e: React.FormEvent) {
    e.preventDefault();
    setActionError(null);
    setActionMessage(null);
    setIsLoggingActivity(true);

    try {
      const res = await fetch(
        `/api/collections/cases/${caseId}/activities`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            activityType,
            outcome,
            borrowerResponse: borrowerResponse.trim() || null,
            notes: activityNotes.trim() || null,
            nextFollowUpAt: activityFollowUp
              ? new Date(activityFollowUp).toISOString()
              : null,
            correctsActivityId: correctsActivityId || null,
          }),
        }
      );
      const payload = (await res.json()) as { error?: string };
      if (!res.ok) {
        setActionError(payload.error ?? "Failed to log outreach activity.");
        return;
      }
      setActionMessage("Outreach activity appended to immutable case log.");
      setBorrowerResponse("");
      setActivityNotes("");
      setActivityFollowUp("");
      setCorrectsActivityId("");
      await loadDetail();
    } catch {
      setActionError("Network error while recording activity.");
    } finally {
      setIsLoggingActivity(false);
    }
  }

  async function handleCreatePromise(e: React.FormEvent) {
    e.preventDefault();
    setActionError(null);
    setActionMessage(null);

    const paiseStr = rupeesInputToPaiseString(promiseInr);
    if (!paiseStr || paiseStr === "0") {
      setActionError("Enter a valid positive INR amount (up to 2 decimals).");
      return;
    }

    setIsCreatingPromise(true);
    try {
      const res = await fetch("/api/collections/promises", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          caseId,
          promisedAmountPaise: paiseStr,
          promisedDate,
          followUpAction: promiseFollowUpAction.trim() || null,
        }),
      });
      const payload = (await res.json()) as { error?: string };
      if (!res.ok) {
        setActionError(payload.error ?? "Failed to record promise to pay.");
        return;
      }
      setActionMessage(
        "Promise-to-Pay recorded as pending (awaits confirmed payment allocation)."
      );
      setPromiseInr("");
      setPromiseFollowUpAction("");
      await loadDetail();
    } catch {
      setActionError("Network error while creating promise.");
    } finally {
      setIsCreatingPromise(false);
    }
  }

  async function handleAllocatePayment(e: React.FormEvent) {
    e.preventDefault();
    if (!allocatingPromiseId) return;
    setActionError(null);
    setActionMessage(null);

    const paiseStr = rupeesInputToPaiseString(allocateInr);
    if (!paiseStr || paiseStr === "0") {
      setActionError("Enter a valid positive INR amount (up to 2 decimals).");
      return;
    }

    setIsAllocating(true);
    try {
      const idempotencyKey = `ptp-${allocatingPromiseId.slice(0, 8)}-${selectedPaymentId.slice(0, 8)}-${Date.now()}`;
      const res = await fetch(
        `/api/collections/promises/${allocatingPromiseId}/allocate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            paymentId: selectedPaymentId,
            amountPaise: paiseStr,
            idempotencyKey,
          }),
        }
      );
      const payload = (await res.json()) as {
        promiseStatus?: string;
        error?: string;
      };
      if (!res.ok) {
        setActionError(payload.error ?? "Failed to allocate payment.");
        return;
      }
      setActionMessage(
        `Confirmed payment allocated to promise (status: ${payload.promiseStatus ?? "updated"}).`
      );
      setAllocatingPromiseId(null);
      setSelectedPaymentId("");
      setAllocateInr("");
      await loadDetail();
    } catch {
      setActionError("Network error while allocating confirmed payment.");
    } finally {
      setIsAllocating(false);
    }
  }

  async function handlePromiseStatusChange(
    promiseId: string,
    status: "broken" | "cancelled"
  ) {
    setActionError(null);
    setActionMessage(null);

    try {
      const res = await fetch(`/api/collections/promises/${promiseId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status,
          reason: `Marked ${status} on case ${detail?.collectionCase.caseNumber ?? caseId}`,
        }),
      });
      const payload = (await res.json()) as { error?: string };
      if (!res.ok) {
        setActionError(payload.error ?? "Failed to update promise status.");
        return;
      }
      setActionMessage(`Promise marked ${status}.`);
      await loadDetail();
    } catch {
      setActionError("Network error while updating promise.");
    }
  }

  if (isLoading) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="Collection Case"
          title="Loading Case Workspace..."
          description="Fetching case details, outreach history, promises, and priority breakdown."
        />
        <TableSkeleton rows={6} />
      </div>
    );
  }

  if (errorMessage || !detail) {
    return (
      <div className="space-y-4">
        <Link
          href="/collections"
          className="inline-flex items-center gap-1.5 text-sm text-blue-300 hover:text-blue-200"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Collections Workbench
        </Link>
        <ErrorState
          title="Collection Case Unavailable"
          message={errorMessage ?? "Unable to load collection case."}
          onRetry={() => void loadDetail()}
        />
      </div>
    );
  }

  const {
    collectionCase,
    loan,
    borrower,
    delinquencyEpisode,
    assignedAgent,
    recentActivities,
    promises,
    assignmentHistory,
    stateHistory,
  } = detail;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/collections"
          className="inline-flex items-center gap-1.5 text-sm text-blue-300 hover:text-blue-200"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Collections Workbench
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {loan && (
            <Link href={`/loans/${loan.id}`}>
              <Button variant="outline" size="sm">
                Loan {loan.loanAccountNumber}
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
          )}
          {borrower && (
            <Link href={`/borrowers/${borrower.id}`}>
              <Button variant="outline" size="sm">
                Borrower {borrower.customerRefNo}
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
          )}
        </div>
      </div>

      <PageHeader
        eyebrow={`Collection Case • ${borrower?.fullName ?? "Borrower"}`}
        badgeLabel={`Priority: ${collectionCase.priorityCategory.toUpperCase()} (${collectionCase.priorityScore})`}
        badgeVariant={
          collectionCase.priorityCategory === "critical"
            ? "danger"
            : collectionCase.priorityCategory === "high"
            ? "warning"
            : "info"
        }
        title={collectionCase.caseNumber}
        description={`Loan ${loan?.loanAccountNumber ?? "—"} (${
          loan?.productType ?? "Loan"
        }) • Episode DPD ${collectionCase.dpdSnapshot} • Assigned to ${
          assignedAgent?.fullName ?? "Unassigned"
        }`}
        actions={
          canManageCases ? (
            <Button
              variant="outline"
              size="sm"
              onClick={handleReprioritizeCase}
              disabled={isPrioritizing}
            >
              <Sparkles className="h-4 w-4" />
              {isPrioritizing ? "Scoring..." : "Re-evaluate Priority"}
            </Button>
          ) : undefined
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

      {/* Top Metrics */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          title="Overdue Snapshot"
          value={formatPaiseINR(collectionCase.overduePaiseSnapshot)}
          subtitle={`Episode status: ${delinquencyEpisode?.status ?? "unknown"}`}
          icon={Wallet}
          badgeLabel="Snapshot"
          badgeVariant="warning"
        />
        <MetricCard
          title="Days Past Due"
          value={`${collectionCase.dpdSnapshot} DPD`}
          subtitle={`${delinquencyEpisode?.missedInstallments ?? 0} missed installment(s)`}
          icon={AlertTriangle}
          badgeLabel="DPD"
          badgeVariant="danger"
        />
        <MetricCard
          title="Operational Priority"
          value={`${collectionCase.priorityScore} / 100`}
          subtitle={`${collectionCase.scoringVersion} (non-PD)`}
          icon={Sparkles}
          badgeLabel={collectionCase.priorityCategory.toUpperCase()}
          badgeVariant="info"
        />
        <MetricCard
          title="Next Follow-Up"
          value={
            collectionCase.nextFollowUpAt
              ? formatTimestampIST(collectionCase.nextFollowUpAt)
              : "Unscheduled"
          }
          subtitle={`Current status: ${collectionCase.status.replaceAll("_", " ")}`}
          icon={CalendarClock}
        />
      </div>

      {/* Explainable Priority & Recommended Next Action */}
      <Card className="border-blue-500/25">
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-blue-400" />
              Explainable Operational Priority &amp; Next Action
            </CardTitle>
            <CardDescription>
              Deterministic rubric factors explaining case priority. Not a
              statistical Probability of Default model.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <CollectionCaseStatusBadge status={collectionCase.status} />
            <CollectionPriorityBadge
              category={collectionCase.priorityCategory}
              score={collectionCase.priorityScore}
            />
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-lg border border-blue-500/30 bg-blue-950/25 px-4 py-3">
            <p className="text-xs uppercase tracking-wider text-blue-300">
              Recommended Next Action
            </p>
            <p className="mt-1 text-sm font-semibold text-white">
              {formatRecommendedActionLabel(collectionCase.recommendedAction)}
            </p>
          </div>

          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {collectionCase.priorityFactors.map((factor) => (
              <div
                key={factor.code}
                className="rounded-lg border border-slate-800 bg-slate-900/50 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white">
                    {factor.label}
                  </span>
                  <Badge variant="info">+{factor.points} pts</Badge>
                </div>
                <p className="mt-1.5 text-xs text-slate-400">{factor.detail}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Admin/Manager Lifecycle & Assignment Controls */}
      {(canManageCases || canAssignCases) && (
        <div className="grid gap-6 lg:grid-cols-2">
          {canManageCases && (
            <Card>
              <CardHeader>
                <CardTitle>Case Lifecycle Control</CardTitle>
                <CardDescription>
                  Status transitions require active delinquency verification;
                  resolved cases require controlled reopening.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {collectionCase.status === "resolved" ? (
                  <form onSubmit={handleReopenCase} className="space-y-3">
                    <p className="text-xs text-slate-300">
                      This case is currently <strong>resolved</strong>. Use the
                      controlled reopen workflow if overdue obligations recur.
                    </p>
                    <Input
                      required
                      minLength={3}
                      value={reopenReason}
                      onChange={(e) => setReopenReason(e.target.value)}
                      placeholder="Mandatory reopen reason..."
                    />
                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      disabled={isUpdatingCase}
                    >
                      <RotateCcw className="h-4 w-4" />
                      Reopen Collection Case
                    </Button>
                  </form>
                ) : (
                  <form onSubmit={handleUpdateCaseStatus} className="space-y-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <select
                        aria-label="Case status transition"
                        value={nextStatus}
                        onChange={(e) =>
                          setNextStatus(e.target.value as CollectionCaseStatus)
                        }
                        className="h-10 rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm text-white"
                      >
                        <option value="open">open</option>
                        <option value="in_progress">in_progress</option>
                        <option value="ptp_active">ptp_active</option>
                        <option value="escalated">escalated</option>
                        <option value="resolved">resolved</option>
                        <option value="closed">closed</option>
                      </select>
                      <Input
                        value={lifecycleReason}
                        onChange={(e) => setLifecycleReason(e.target.value)}
                        placeholder="Transition reason (optional)..."
                      />
                    </div>
                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      disabled={isUpdatingCase}
                    >
                      Update Lifecycle Status
                    </Button>
                  </form>
                )}
              </CardContent>
            </Card>
          )}

          {canAssignCases && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <UserPlus className="h-4 w-4 text-blue-400" />
                  Agent Assignment &amp; Workload Recommendations
                </CardTitle>
                <CardDescription>
                  Executes through transactional assign_collection_case RPC
                  without altering borrower-level defaults.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {workload && workload.recommendations.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-slate-300">
                      Recommended Agents (Ranked by Workload &amp; Priority Fit)
                    </p>
                    <div className="space-y-2">
                      {workload.recommendations.slice(0, 3).map((rec) => (
                        <button
                          key={rec.agentUserId}
                          type="button"
                          onClick={() => setTargetAgentId(rec.agentUserId)}
                          className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2 text-left hover:border-blue-500/50 cursor-pointer"
                        >
                          <div>
                            <p className="text-xs font-semibold text-white">
                              {rec.fullName} (Score {rec.suitabilityScore})
                            </p>
                            <p className="text-[11px] text-slate-400">
                              {rec.reasons[0] ?? `${rec.activeCaseCount} cases`}
                            </p>
                          </div>
                          <AgentCapacityBadge status={rec.capacityStatus} />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <form onSubmit={handleAssignCase} className="space-y-3">
                  <select
                    aria-label="Target collection agent"
                    value={targetAgentId}
                    onChange={(e) => setTargetAgentId(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm text-white"
                  >
                    <option value="">Unassign case</option>
                    {(workload?.agents ?? []).map((agent) => (
                      <option key={agent.userId} value={agent.userId}>
                        {agent.fullName} ({agent.activeCaseCount} active •{" "}
                        {agent.capacityStatus})
                      </option>
                    ))}
                  </select>
                  <Input
                    required
                    minLength={3}
                    value={assignmentReason}
                    onChange={(e) => setAssignmentReason(e.target.value)}
                    placeholder="Assignment / reassignment reason..."
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    disabled={isAssigning}
                  >
                    {isAssigning ? "Assigning..." : "Apply Case Assignment"}
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* Outreach Activities & Promise-to-Pay */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MessageSquarePlus className="h-4 w-4 text-blue-400" />
              Outreach Activities (Append-Only)
            </CardTitle>
            <CardDescription>
              Historical outreach records are immutable; corrections reference
              earlier entries.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {canLogActivity && (
              <form
                onSubmit={handleLogActivity}
                className="space-y-3 rounded-lg border border-slate-800 bg-slate-900/40 p-3.5"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <select
                    aria-label="Activity channel"
                    value={activityType}
                    onChange={(e) =>
                      setActivityType(e.target.value as CollectionActivityType)
                    }
                    className="h-10 rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm text-white"
                  >
                    {COLLECTION_ACTIVITY_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {formatActivityTypeLabel(t)}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Activity outcome"
                    value={outcome}
                    onChange={(e) =>
                      setOutcome(e.target.value as CollectionActivityOutcome)
                    }
                    className="h-10 rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm text-white"
                  >
                    {COLLECTION_ACTIVITY_OUTCOMES.map((o) => (
                      <option key={o} value={o}>
                        {o.replaceAll("_", " ")}
                      </option>
                    ))}
                  </select>
                </div>

                <Input
                  value={borrowerResponse}
                  onChange={(e) => setBorrowerResponse(e.target.value)}
                  placeholder="Borrower response summary (no sensitive PII)..."
                />
                <Input
                  value={activityNotes}
                  onChange={(e) => setActivityNotes(e.target.value)}
                  placeholder="Operational notes..."
                />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    type="datetime-local"
                    aria-label="Next follow up timestamp"
                    value={activityFollowUp}
                    onChange={(e) => setActivityFollowUp(e.target.value)}
                  />
                  {recentActivities.length > 0 && (
                    <select
                      aria-label="Corrects earlier activity"
                      value={correctsActivityId}
                      onChange={(e) => setCorrectsActivityId(e.target.value)}
                      className="h-10 rounded-lg border border-slate-700 bg-slate-900 px-3 text-xs text-slate-300"
                    >
                      <option value="">New activity (not a correction)</option>
                      {recentActivities.map((act) => (
                        <option key={act.id} value={act.id}>
                          Corrects {formatActivityTypeLabel(act.activityType)} (
                          {formatTimestampIST(act.contactedAt)})
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={isLoggingActivity}
                >
                  {isLoggingActivity ? "Saving..." : "Append Outreach Activity"}
                </Button>
              </form>
            )}

            <div className="space-y-2.5">
              {recentActivities.length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-400">
                  No outreach activities logged yet.
                </p>
              ) : (
                recentActivities.map((act) => (
                  <div
                    key={act.id}
                    className="rounded-lg border border-slate-800 bg-slate-900/50 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-white">
                          {formatActivityTypeLabel(act.activityType)}
                        </span>
                        <ActivityOutcomeBadge outcome={act.outcome} />
                        {act.correctsActivityId && (
                          <Badge variant="warning">Correction</Badge>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-400">
                        {formatTimestampIST(act.contactedAt)}
                      </span>
                    </div>
                    {act.borrowerResponse && (
                      <p className="mt-1.5 text-xs text-slate-200">
                        Response: {act.borrowerResponse}
                      </p>
                    )}
                    {act.notes && (
                      <p className="mt-1 text-xs text-slate-400">{act.notes}</p>
                    )}
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        {/* Promise-to-Pay & Confirmed Payment Reconciliation */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Handshake className="h-4 w-4 text-emerald-400" />
              Promises to Pay &amp; Reconciliation
            </CardTitle>
            <CardDescription>
              Promises never change loan balances directly. Only confirmed
              payments can be allocated to fulfil a promise.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {canManagePromises &&
              collectionCase.status !== "resolved" &&
              collectionCase.status !== "closed" && (
                <form
                  onSubmit={handleCreatePromise}
                  className="space-y-3 rounded-lg border border-slate-800 bg-slate-900/40 p-3.5"
                >
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Input
                      required
                      value={promiseInr}
                      onChange={(e) => setPromiseInr(e.target.value)}
                      placeholder="Promised INR (e.g. 5000.00)"
                    />
                    <Input
                      required
                      type="date"
                      value={promisedDate}
                      onChange={(e) => setPromisedDate(e.target.value)}
                    />
                  </div>
                  <Input
                    value={promiseFollowUpAction}
                    onChange={(e) => setPromiseFollowUpAction(e.target.value)}
                    placeholder="Follow-up action (e.g. Send SatyaPay UPI link)..."
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    disabled={isCreatingPromise}
                  >
                    {isCreatingPromise ? "Recording..." : "Record Pending Promise"}
                  </Button>
                </form>
              )}

            {allocatingPromiseId && canReconcilePromises && (
              <form
                onSubmit={handleAllocatePayment}
                className="space-y-3 rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-3.5"
              >
                <p className="text-xs font-semibold text-emerald-200">
                  Allocate Confirmed Payment to Promise
                </p>
                <select
                  required
                  aria-label="Confirmed loan payment"
                  value={selectedPaymentId}
                  onChange={(e) => setSelectedPaymentId(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm text-white"
                >
                  <option value="">Select confirmed payment...</option>
                  {confirmedPayments.map((p) => (
                    <option key={p.payment.id} value={p.payment.id}>
                      {formatPaiseINR(p.payment.amountPaise)} •{" "}
                      {p.payment.paymentDate} ({p.payment.paymentMethod} •{" "}
                      {p.payment.externalTxRef ?? p.payment.id.slice(0, 8)})
                    </option>
                  ))}
                </select>
                <Input
                  required
                  value={allocateInr}
                  onChange={(e) => setAllocateInr(e.target.value)}
                  placeholder="Allocation amount in INR..."
                />
                <div className="flex items-center gap-2">
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    disabled={isAllocating || !selectedPaymentId}
                  >
                    {isAllocating ? "Allocating..." : "Confirm Allocation"}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setAllocatingPromiseId(null)}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            )}

            <div className="space-y-2.5">
              {promises.length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-400">
                  No promises recorded for this case.
                </p>
              ) : (
                promises.map((ptp) => (
                  <div
                    key={ptp.id}
                    className="space-y-2 rounded-lg border border-slate-800 bg-slate-900/50 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-white">
                          {formatPaiseINR(ptp.promisedAmountPaise)}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          Due {ptp.promisedDate} • Fulfilled{" "}
                          {formatPaiseINR(ptp.fulfilledAmountPaise)}
                        </p>
                      </div>
                      <PromiseStatusBadge status={ptp.status} />
                    </div>
                    {ptp.followUpAction && (
                      <p className="text-xs text-slate-300">
                        {ptp.followUpAction}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      {canReconcilePromises &&
                        (ptp.status === "pending" ||
                          ptp.status === "partially_kept") && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setAllocatingPromiseId(ptp.id)}
                          >
                            Allocate Confirmed Payment
                          </Button>
                        )}
                      {canManagePromises && ptp.status === "pending" && (
                        <>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              void handlePromiseStatusChange(ptp.id, "broken")
                            }
                          >
                            Mark Broken
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              void handlePromiseStatusChange(
                                ptp.id,
                                "cancelled"
                              )
                            }
                          >
                            Cancel
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Assignment History & State Transition Audit */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Case Assignment History</CardTitle>
            <CardDescription>
              Immutable agent assignment records for this case.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {assignmentHistory.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-400">
                No assignments recorded yet.
              </p>
            ) : (
              assignmentHistory.map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg border border-slate-800 bg-slate-900/50 p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2 text-slate-200">
                    <span>
                      {item.fromAgentId ? item.fromAgentId.slice(0, 8) : "None"}{" "}
                      → {item.toAgentId ? item.toAgentId.slice(0, 8) : "Unassigned"}
                    </span>
                    <span className="text-slate-400">
                      {formatTimestampIST(item.assignedAt)}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-400">{item.reason}</p>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>State Transition History</CardTitle>
            <CardDescription>
              Append-only account_state_history entries for this case.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {stateHistory.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-400">
                No state transitions logged yet.
              </p>
            ) : (
              stateHistory.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-lg border border-slate-800 bg-slate-900/50 p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2 text-slate-200">
                    <span>
                      {entry.previousState ?? "init"} →{" "}
                      <strong>{entry.newState}</strong>
                    </span>
                    <span className="text-slate-400">
                      {formatTimestampIST(entry.createdAt)}
                    </span>
                  </div>
                  {entry.reason && (
                    <p className="mt-1 text-slate-400">{entry.reason}</p>
                  )}
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
