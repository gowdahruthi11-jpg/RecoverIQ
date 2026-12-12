"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  CalendarPlus,
  CheckCircle2,
  CreditCard,
  Landmark,
  Plus,
  RefreshCw,
  RotateCcw,
  Wallet,
} from "lucide-react";
import type { AuthUserContext } from "@/types/auth";
import { PAYMENT_METHODS, type PaymentMethodType } from "@/types/phase2";
import { hasPermission } from "@/lib/auth/rbac";
import {
  formatBpsPercent,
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
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { TableSkeleton } from "@/components/ui/loading-skeleton";
import { PageHeader } from "@/components/ui/page-header";
import {
  DelinquencyStatusBadge,
  LoanStatusBadge,
  PaymentStatusBadge,
  RepaymentStatusBadge,
} from "@/components/ui/phase2-badges";
import type {
  LoanDelinquencyDto,
  LoanDetailDto,
  LoanPaymentSummaryDto,
  LoanScheduleInstallmentDto,
} from "../types";

export function LoanDetailWorkspace({
  loanId,
  authContext,
}: {
  loanId: string;
  authContext: AuthUserContext;
}) {
  const canManageLoans = hasPermission(authContext.role, "loans:manage");
  const canRecordPayment = hasPermission(authContext.role, "payments:record");
  const canVerifyPayment = hasPermission(authContext.role, "payments:verify");
  const canRecalcDelinquency = hasPermission(
    authContext.role,
    "delinquency:manage"
  );

  const [detail, setDetail] = React.useState<LoanDetailDto | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [errorMessage, setErrorMessage] = React.useState<string | undefined>();
  const [actionMessage, setActionMessage] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [isGeneratingSchedule, setIsGeneratingSchedule] = React.useState(false);
  const [isRecalculating, setIsRecalculating] = React.useState(false);
  const [mutatingPaymentId, setMutatingPaymentId] = React.useState<
    string | null
  >(null);

  // Record payment form state
  const [showPaymentForm, setShowPaymentForm] = React.useState(false);
  const [paymentInr, setPaymentInr] = React.useState("");
  const [paymentDate, setPaymentDate] = React.useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [paymentMethod, setPaymentMethod] =
    React.useState<PaymentMethodType>("upi");
  const [externalTxRef, setExternalTxRef] = React.useState("");
  const [isRecordingPayment, setIsRecordingPayment] = React.useState(false);

  const refreshDetail = React.useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(undefined);

    try {
      const response = await fetch(`/api/loans/${loanId}`, {
        cache: "no-store",
      });
      const payload = (await response.json()) as
        | (LoanDetailDto & { error?: undefined })
        | { error?: string };

      if (!response.ok || !("loan" in payload)) {
        setErrorMessage(
          ("error" in payload && payload.error) ||
            "Failed to load loan details."
        );
        return;
      }

      setDetail(payload);
    } catch {
      setErrorMessage("Network error while loading loan details.");
    } finally {
      setIsLoading(false);
    }
  }, [loanId]);

  React.useEffect(() => {
    let active = true;
    fetch(`/api/loans/${loanId}`, { cache: "no-store" })
      .then(async (response) => {
        const payload = (await response.json()) as
          | (LoanDetailDto & { error?: undefined })
          | { error?: string };
        if (!active) return;
        if (!response.ok || !("loan" in payload)) {
          setErrorMessage(
            ("error" in payload && payload.error) ||
              "Failed to load loan details."
          );
          return;
        }
        setErrorMessage(undefined);
        setDetail(payload);
      })
      .catch(() => {
        if (active) {
          setErrorMessage("Network error while loading loan details.");
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [loanId]);

  async function handleGenerateSchedule() {
    setActionError(null);
    setActionMessage(null);
    setIsGeneratingSchedule(true);

    try {
      const response = await fetch(`/api/loans/${loanId}/schedule`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        setActionError(payload.error ?? "Unable to generate EMI schedule.");
        return;
      }
      setActionMessage("EMI repayment schedule generated.");
      await refreshDetail();
    } catch {
      setActionError("Network error while generating EMI schedule.");
    } finally {
      setIsGeneratingSchedule(false);
    }
  }

  async function handleRecalculateDelinquency() {
    setActionError(null);
    setActionMessage(null);
    setIsRecalculating(true);

    try {
      const response = await fetch("/api/delinquency/recalculate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ loanId }),
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        setActionError(payload.error ?? "Failed to recalculate delinquency.");
        return;
      }
      setActionMessage("Delinquency and DPD recalculated for this loan.");
      await refreshDetail();
    } catch {
      setActionError("Network error while recalculating delinquency.");
    } finally {
      setIsRecalculating(false);
    }
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    setActionError(null);
    setActionMessage(null);

    const amountPaise = rupeesInputToPaiseString(paymentInr);
    if (!amountPaise || BigInt(amountPaise) <= BigInt(0)) {
      setActionError("Payment amount must be a positive INR value.");
      return;
    }

    setIsRecordingPayment(true);
    try {
      const response = await fetch("/api/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          loanId,
          amountPaise,
          paymentDate,
          paymentMethod,
          externalTxRef: externalTxRef.trim() || undefined,
          status: "pending",
        }),
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        setActionError(payload.error ?? "Failed to record payment.");
        return;
      }
      setPaymentInr("");
      setExternalTxRef("");
      setShowPaymentForm(false);
      setActionMessage("Payment recorded as pending verification.");
      await refreshDetail();
    } catch {
      setActionError("Network error while recording payment.");
    } finally {
      setIsRecordingPayment(false);
    }
  }

  async function handleConfirmPayment(paymentId: string) {
    setActionError(null);
    setActionMessage(null);
    setMutatingPaymentId(paymentId);

    try {
      const key = `confirm-${paymentId}-${Date.now()}`;
      const response = await fetch(`/api/payments/${paymentId}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idempotencyKey: key }),
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        setActionError(payload.error ?? "Payment confirmation failed.");
        return;
      }
      setActionMessage(
        "Payment confirmed and allocated atomically across EMI installments."
      );
      await refreshDetail();
    } catch {
      setActionError("Network error while confirming payment.");
    } finally {
      setMutatingPaymentId(null);
    }
  }

  async function handleReversePayment(paymentId: string) {
    setActionError(null);
    setActionMessage(null);
    setMutatingPaymentId(paymentId);

    try {
      const key = `reverse-${paymentId}-${Date.now()}`;
      const response = await fetch(`/api/payments/${paymentId}/reverse`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason: "Manual compensating reversal from loan ledger",
          idempotencyKey: key,
        }),
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        setActionError(payload.error ?? "Payment reversal failed.");
        return;
      }
      setActionMessage("Confirmed payment reversed via compensating ledger entry.");
      await refreshDetail();
    } catch {
      setActionError("Network error while reversing payment.");
    } finally {
      setMutatingPaymentId(null);
    }
  }

  if (isLoading) {
    return <TableSkeleton rows={6} columns={5} />;
  }

  if (errorMessage || !detail) {
    return (
      <div className="space-y-4">
        <Link
          href="/loans"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-300 hover:text-blue-200"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Loan Accounts</span>
        </Link>
        <ErrorState
          message={errorMessage ?? "Loan account not found."}
          onRetry={() => void refreshDetail()}
        />
      </div>
    );
  }

  const activeEpisode =
    detail.delinquencyEpisodes.find(
      (ep) => ep.status === "active" || ep.status === "escalated"
    ) ?? null;

  const scheduleColumns: DataTableColumn<LoanScheduleInstallmentDto>[] = [
    { key: "num", header: "#", render: (s) => s.installmentNumber },
    { key: "dueDate", header: "Due Date", render: (s) => s.dueDate },
    {
      key: "emi",
      header: "EMI",
      align: "right",
      render: (s) => formatPaiseINR(s.emiAmountPaise),
    },
    {
      key: "principal",
      header: "Principal",
      align: "right",
      render: (s) => formatPaiseINR(s.principalComponentPaise),
    },
    {
      key: "interest",
      header: "Interest",
      align: "right",
      render: (s) => formatPaiseINR(s.interestComponentPaise),
    },
    {
      key: "paid",
      header: "Paid",
      align: "right",
      render: (s) => formatPaiseINR(s.paidAmountPaise),
    },
    {
      key: "outstanding",
      header: "Outstanding",
      align: "right",
      render: (s) => (
        <span className="font-medium text-white">
          {formatPaiseINR(s.outstandingAmountPaise)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (s) => <RepaymentStatusBadge status={s.status} />,
    },
  ];

  const paymentColumns: DataTableColumn<LoanPaymentSummaryDto>[] = [
    { key: "date", header: "Payment Date", render: (p) => p.paymentDate },
    {
      key: "amount",
      header: "Amount",
      align: "right",
      render: (p) => (
        <span className="font-medium text-white">
          {formatPaiseINR(p.amountPaise)}
        </span>
      ),
    },
    {
      key: "method",
      header: "Method / Ref",
      render: (p) => (
        <div className="text-xs">
          <p className="uppercase text-slate-200">{p.paymentMethod}</p>
          <p className="font-mono text-[11px] text-slate-400">
            {p.externalTxRef ?? "—"}
          </p>
        </div>
      ),
    },
    {
      key: "allocation",
      header: "Allocation (P / I / Excess)",
      render: (p) => (
        <span className="text-xs text-slate-300">
          {formatPaiseINR(p.allocatedPrincipalPaise)} /{" "}
          {formatPaiseINR(p.allocatedInterestPaise)} /{" "}
          {formatPaiseINR(p.unappliedExcessPaise)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (p) => <PaymentStatusBadge status={p.status} />,
    },
    ...(canVerifyPayment
      ? [
          {
            key: "actions",
            header: "Verification",
            render: (p: LoanPaymentSummaryDto) => {
              const busy = mutatingPaymentId === p.id;
              if (p.status === "pending" || p.status === "under_review") {
                return (
                  <Button
                    variant="primary"
                    size="sm"
                    isLoading={busy}
                    onClick={() => void handleConfirmPayment(p.id)}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Confirm</span>
                  </Button>
                );
              }
              if (p.status === "confirmed") {
                return (
                  <Button
                    variant="outline"
                    size="sm"
                    isLoading={busy}
                    onClick={() => void handleReversePayment(p.id)}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Reverse</span>
                  </Button>
                );
              }
              return <span className="text-xs text-slate-500">—</span>;
            },
          } satisfies DataTableColumn<LoanPaymentSummaryDto>,
        ]
      : []),
  ];

  const delinquencyColumns: DataTableColumn<LoanDelinquencyDto>[] = [
    { key: "start", header: "Episode Start", render: (d) => d.startDate },
    {
      key: "dpd",
      header: "DPD",
      render: (d) => <Badge variant={d.dpd > 0 ? "danger" : "default"}>{d.dpd} days</Badge>,
    },
    {
      key: "overdue",
      header: "Overdue",
      align: "right",
      render: (d) => formatPaiseINR(d.totalOverduePaise),
    },
    {
      key: "missed",
      header: "Missed EMIs",
      render: (d) => d.missedInstallments,
    },
    {
      key: "status",
      header: "Status",
      render: (d) => <DelinquencyStatusBadge status={d.status} />,
    },
    {
      key: "reopened",
      header: "Reopened",
      render: (d) => d.reopenedCount,
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/loans"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-300 hover:text-blue-200"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Loan Accounts</span>
        </Link>
      </div>

      <PageHeader
        eyebrow={detail.loan.productType}
        title={detail.loan.loanAccountNumber}
        description={`Start ${detail.loan.startDate} · Maturity ${detail.loan.maturityDate} · Rate ${formatBpsPercent(detail.loan.interestRateBps)}`}
        badgeLabel={detail.loan.status.replace("_", " ").toUpperCase()}
        badgeVariant={detail.loan.status === "active" ? "info" : "default"}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => void refreshDetail()}>
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh</span>
            </Button>
            {canManageLoans && detail.schedule.length === 0 && (
              <Button
                variant="primary"
                size="sm"
                isLoading={isGeneratingSchedule}
                onClick={() => void handleGenerateSchedule()}
              >
                <CalendarPlus className="h-3.5 w-3.5" />
                <span>Generate EMI Schedule</span>
              </Button>
            )}
            {canRecalcDelinquency && (
              <Button
                variant="secondary"
                size="sm"
                isLoading={isRecalculating}
                onClick={() => void handleRecalculateDelinquency()}
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>Recalculate DPD</span>
              </Button>
            )}
          </>
        }
      />

      {actionMessage && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          {actionMessage}
        </div>
      )}
      {actionError && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          {actionError}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          title="Principal Amount"
          value={formatPaiseINR(detail.loan.principalPaise)}
          subtitle={`Tenure: ${detail.loan.tenureMonths} months`}
          icon={Landmark}
        />
        <MetricCard
          title="Outstanding Principal"
          value={formatPaiseINR(detail.loan.outstandingPrincipalPaise)}
          subtitle={`Rate: ${formatBpsPercent(detail.loan.interestRateBps)}`}
          icon={Wallet}
          badgeVariant="info"
        />
        <MetricCard
          title="Scheduled EMI"
          value={formatPaiseINR(detail.loan.emiAmountPaise)}
          subtitle={`${detail.schedule.length} installment(s) generated`}
          icon={CreditCard}
        />
        <MetricCard
          title="Delinquency & DPD"
          value={activeEpisode ? `${activeEpisode.dpd} DPD` : "0 DPD"}
          subtitle={
            activeEpisode
              ? `Overdue: ${formatPaiseINR(activeEpisode.totalOverduePaise)}`
              : "No active overdue episode"
          }
          icon={AlertTriangle}
          badgeLabel={activeEpisode ? activeEpisode.status.toUpperCase() : "CURRENT"}
          badgeVariant={activeEpisode ? "danger" : "success"}
        />
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Loan Overview & Borrower</CardTitle>
            <CardDescription>
              Authoritative balances are updated strictly via verified payment transactions.
            </CardDescription>
          </div>
          <LoanStatusBadge status={detail.loan.status} />
        </CardHeader>
        <CardContent className="grid gap-4 text-sm sm:grid-cols-3">
          <div>
            <p className="text-xs text-slate-400">Borrower</p>
            {detail.borrower ? (
              <Link
                href={`/borrowers/${detail.borrower.id}`}
                className="mt-1 inline-flex items-center gap-1 font-medium text-blue-300 hover:text-blue-200"
              >
                <span>{detail.borrower.fullName}</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            ) : (
              <p className="mt-1 text-slate-300">—</p>
            )}
          </div>
          <div>
            <p className="text-xs text-slate-400">Customer Ref / Phone</p>
            <p className="mt-1 text-slate-200">
              {detail.borrower
                ? `${detail.borrower.customerRefNo} · ${detail.borrower.phone}`
                : "—"}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Maturity Window</p>
            <p className="mt-1 text-slate-200">
              {detail.loan.startDate} → {detail.loan.maturityDate}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">EMI Repayment Schedule</CardTitle>
          <CardDescription>
            Reducing-balance principal & interest installments in integer paise.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            columns={scheduleColumns}
            data={detail.schedule}
            getRowKey={(s) => s.id}
            emptyBadge="Not Generated"
            emptyTitle="Repayment schedule not generated yet"
            emptyDescription="Use Generate EMI Schedule above to persist the amortization installments."
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Payment Records</CardTitle>
            <CardDescription>
              Pending entries do not alter loan balances until confirmed via transactional allocation RPC.
            </CardDescription>
          </div>
          {canRecordPayment && (
            <Button
              variant="primary"
              size="sm"
              onClick={() => setShowPaymentForm((v) => !v)}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Record Payment</span>
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {showPaymentForm && canRecordPayment && (
            <form
              onSubmit={handleRecordPayment}
              className="rounded-lg border border-blue-500/30 bg-[#0D1628] p-4 space-y-3"
            >
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1">
                  <label className="text-xs text-slate-300">Amount (INR) *</label>
                  <Input
                    required
                    value={paymentInr}
                    onChange={(e) => setPaymentInr(e.target.value)}
                    placeholder="8884.88"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-300">Payment Date *</label>
                  <Input
                    required
                    type="date"
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-300">Method *</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) =>
                      setPaymentMethod(e.target.value as PaymentMethodType)
                    }
                    className="h-9 w-full rounded-lg border border-slate-700/80 bg-[#0A101D] px-3 text-xs text-slate-200"
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m.toUpperCase()}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-300">External Tx Ref</label>
                  <Input
                    value={externalTxRef}
                    onChange={(e) => setExternalTxRef(e.target.value)}
                    placeholder="UTR / UPI Reference"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowPaymentForm(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" isLoading={isRecordingPayment}>
                  Save Pending Payment
                </Button>
              </div>
            </form>
          )}

          <DataTable
            columns={paymentColumns}
            data={detail.payments}
            getRowKey={(p) => p.id}
            emptyBadge="No Payments"
            emptyTitle="No payment records yet"
            emptyDescription="Record a pending receipt and confirm it to allocate principal and interest."
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Delinquency Episodes</CardTitle>
        </CardHeader>
        <CardContent>
          <DataTable
            columns={delinquencyColumns}
            data={detail.delinquencyEpisodes}
            getRowKey={(d) => d.id}
            emptyBadge="Current"
            emptyTitle="No delinquency episodes"
            emptyDescription="Delinquency history for this loan will appear here if installments become overdue."
          />
        </CardContent>
      </Card>

      {detail.stateHistory.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Account State History</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {detail.stateHistory.map((h) => (
              <div
                key={h.id}
                className="flex flex-col gap-1 rounded-lg border border-slate-800/80 bg-[#0A101D]/60 px-3 py-2 text-xs sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <span className="font-medium text-white">
                    {h.previousState ?? "init"} → {h.newState}
                  </span>
                  {h.reason && <p className="text-slate-400">{h.reason}</p>}
                </div>
                <span className="text-slate-500">
                  {formatTimestampIST(h.createdAt)}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
