"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  CalendarClock,
  CreditCard,
  Landmark,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  UserCog,
} from "lucide-react";
import type { AuthUserContext } from "@/types/auth";
import { BORROWER_STATUSES, type BorrowerStatus } from "@/types/phase2";
import { hasPermission } from "@/lib/auth/rbac";
import {
  formatBpsPercent,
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
import {
  BorrowerStatusBadge,
  DelinquencyStatusBadge,
  LoanStatusBadge,
  PaymentStatusBadge,
  RepaymentStatusBadge,
} from "@/components/ui/phase2-badges";
import type {
  LoanScheduleInstallmentDto,
  LoanScheduleResponseDto,
} from "@/features/loans/types";
import type {
  BorrowerDelinquencySummaryDto,
  BorrowerDetailDto,
  BorrowerLoanSummaryDto,
  BorrowerPaymentHistoryDto,
} from "../types";

export function BorrowerDetailWorkspace({
  borrowerId,
  authContext,
}: {
  borrowerId: string;
  authContext: AuthUserContext;
}) {
  const canManage = hasPermission(authContext.role, "borrowers:manage");

  const [detail, setDetail] = React.useState<BorrowerDetailDto | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [errorMessage, setErrorMessage] = React.useState<string | undefined>();

  // Schedule preview state for selected borrower loan
  const [selectedLoanId, setSelectedLoanId] = React.useState<string>("");
  const [schedule, setSchedule] = React.useState<LoanScheduleInstallmentDto[]>([]);
  const [isLoadingSchedule, setIsLoadingSchedule] = React.useState(false);

  // Edit borrower form state
  const [isEditing, setIsEditing] = React.useState(false);
  const [editFullName, setEditFullName] = React.useState("");
  const [editPhone, setEditPhone] = React.useState("");
  const [editEmail, setEditEmail] = React.useState("");
  const [editAddress, setEditAddress] = React.useState("");
  const [editStatus, setEditStatus] = React.useState<BorrowerStatus>("active");
  const [editError, setEditError] = React.useState<string | null>(null);
  const [isSaving, setIsSaving] = React.useState(false);

  const loadDetail = React.useCallback(async () => {
    try {
      const response = await fetch(`/api/borrowers/${borrowerId}`, {
        cache: "no-store",
      });
      const payload = (await response.json()) as
        | (BorrowerDetailDto & { error?: undefined })
        | { error?: string };

      if (!response.ok || !("borrower" in payload)) {
        setErrorMessage(
          ("error" in payload && payload.error) ||
            "Failed to load borrower details."
        );
        return;
      }

      setErrorMessage(undefined);
      setDetail(payload);
      setEditFullName(payload.borrower.fullName);
      setEditPhone(payload.borrower.phone);
      setEditEmail(payload.borrower.email ?? "");
      setEditAddress(payload.borrower.address ?? "");
      setEditStatus(payload.borrower.status);

      if (payload.loans.length > 0) {
        setSelectedLoanId((prev) => prev || payload.loans[0].id);
      }
    } catch {
      setErrorMessage("Network error while loading borrower details.");
    } finally {
      setIsLoading(false);
    }
  }, [borrowerId]);

  const refreshDetail = React.useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(undefined);
    await loadDetail();
  }, [loadDetail]);

  React.useEffect(() => {
    let active = true;
    fetch(`/api/borrowers/${borrowerId}`, { cache: "no-store" })
      .then(async (response) => {
        const payload = (await response.json()) as
          | (BorrowerDetailDto & { error?: undefined })
          | { error?: string };
        if (!active) return;
        if (!response.ok || !("borrower" in payload)) {
          setErrorMessage(
            ("error" in payload && payload.error) ||
              "Failed to load borrower details."
          );
          return;
        }
        setErrorMessage(undefined);
        setDetail(payload);
        setEditFullName(payload.borrower.fullName);
        setEditPhone(payload.borrower.phone);
        setEditEmail(payload.borrower.email ?? "");
        setEditAddress(payload.borrower.address ?? "");
        setEditStatus(payload.borrower.status);
        if (payload.loans.length > 0) {
          setSelectedLoanId((prev) => prev || payload.loans[0].id);
        }
      })
      .catch(() => {
        if (active) {
          setErrorMessage("Network error while loading borrower details.");
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [borrowerId]);

  React.useEffect(() => {
    if (!selectedLoanId) {
      return;
    }

    let cancelled = false;

    fetch(`/api/loans/${selectedLoanId}/schedule`, { cache: "no-store" })
      .then((res) => res.json())
      .then((payload: LoanScheduleResponseDto | { error?: string }) => {
        if (!cancelled && "installments" in payload) {
          setSchedule(payload.installments);
        }
      })
      .catch(() => {
        if (!cancelled) setSchedule([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingSchedule(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedLoanId]);

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    setEditError(null);
    setIsSaving(true);

    try {
      const response = await fetch(`/api/borrowers/${borrowerId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: editFullName.trim(),
          phone: editPhone.trim(),
          email: editEmail.trim() || null,
          address: editAddress.trim() || null,
          status: editStatus,
          reason: "Updated from borrower detail view",
        }),
      });
      const payload = (await response.json()) as { error?: string };

      if (!response.ok) {
        setEditError(payload.error ?? "Failed to update borrower profile.");
        return;
      }

      setIsEditing(false);
      await refreshDetail();
    } catch {
      setEditError("Network error while saving borrower updates.");
    } finally {
      setIsSaving(false);
    }
  }

  if (isLoading) {
    return (
      <div className="space-y-6">
        <TableSkeleton rows={6} columns={4} />
      </div>
    );
  }

  if (errorMessage || !detail) {
    return (
      <div className="space-y-4">
        <Link
          href="/borrowers"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-300 hover:text-blue-200"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Borrowers</span>
        </Link>
        <ErrorState
          message={errorMessage ?? "Borrower account not found."}
          onRetry={() => void refreshDetail()}
        />
      </div>
    );
  }

  const loanColumns: DataTableColumn<BorrowerLoanSummaryDto>[] = [
    {
      key: "account",
      header: "Loan Account",
      render: (loan) => (
        <Link
          href={`/loans/${loan.id}`}
          className="inline-flex items-center gap-1 font-medium text-white hover:text-blue-300"
        >
          <span>{loan.loanAccountNumber}</span>
          <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
        </Link>
      ),
    },
    { key: "product", header: "Product", render: (l) => l.productType },
    {
      key: "principal",
      header: "Principal / Rate",
      render: (l) => (
        <div className="text-xs">
          <p className="text-slate-200">{formatPaiseINR(l.principalPaise)}</p>
          <p className="text-slate-400">
            {formatBpsPercent(l.interestRateBps)} · {l.tenureMonths}m
          </p>
        </div>
      ),
    },
    {
      key: "outstanding",
      header: "Outstanding",
      align: "right",
      render: (l) => (
        <span className="font-medium text-white">
          {formatPaiseINR(l.outstandingPrincipalPaise)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (l) => <LoanStatusBadge status={l.status} />,
    },
  ];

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
      key: "paid",
      header: "Paid",
      align: "right",
      render: (s) => formatPaiseINR(s.paidAmountPaise),
    },
    {
      key: "outstanding",
      header: "Outstanding",
      align: "right",
      render: (s) => formatPaiseINR(s.outstandingAmountPaise),
    },
    {
      key: "status",
      header: "Status",
      render: (s) => <RepaymentStatusBadge status={s.status} />,
    },
  ];

  const paymentColumns: DataTableColumn<BorrowerPaymentHistoryDto>[] = [
    { key: "date", header: "Date", render: (p) => p.paymentDate },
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
      header: "Method",
      render: (p) => <span className="uppercase text-xs">{p.paymentMethod}</span>,
    },
    {
      key: "ref",
      header: "External Ref",
      render: (p) => (
        <span className="font-mono text-xs text-slate-400">
          {p.externalTxRef ?? "—"}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (p) => <PaymentStatusBadge status={p.status} />,
    },
  ];

  const delinquencyColumns: DataTableColumn<BorrowerDelinquencySummaryDto>[] = [
    { key: "startDate", header: "Episode Start", render: (d) => d.startDate },
    {
      key: "dpd",
      header: "DPD",
      render: (d) => (
        <Badge variant={d.dpd > 60 ? "danger" : d.dpd > 0 ? "warning" : "default"}>
          {d.dpd} days
        </Badge>
      ),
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
      render: (d) => formatCount(d.missedInstallments),
    },
    {
      key: "status",
      header: "Status",
      render: (d) => <DelinquencyStatusBadge status={d.status} />,
    },
    {
      key: "resolved",
      header: "Resolution Date",
      render: (d) => d.resolutionDate ?? "—",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <Link
          href="/borrowers"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-300 hover:text-blue-200"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Borrowers Registry</span>
        </Link>
      </div>

      <PageHeader
        eyebrow={`Customer Ref · ${detail.borrower.customerRefNo}`}
        title={detail.borrower.fullName}
        description={`Created ${formatTimestampIST(detail.borrower.createdAt)}`}
        badgeLabel={detail.borrower.status.toUpperCase()}
        badgeVariant={detail.borrower.status === "active" ? "success" : "default"}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void refreshDetail()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh</span>
            </Button>
            {canManage && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setIsEditing((v) => !v)}
              >
                <UserCog className="h-3.5 w-3.5" />
                <span>{isEditing ? "Close Editor" : "Edit Profile"}</span>
              </Button>
            )}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          title="Loan Accounts"
          value={formatCount(detail.financialSummary.totalLoans)}
          subtitle={`${detail.financialSummary.activeLoans} active · ${detail.financialSummary.overdueLoans} overdue`}
          icon={Landmark}
        />
        <MetricCard
          title="Outstanding Principal"
          value={formatPaiseINR(detail.financialSummary.totalOutstandingPrincipalPaise)}
          subtitle={`Originated: ${formatPaiseINR(detail.financialSummary.totalPrincipalPaise)}`}
          icon={CreditCard}
          badgeVariant="info"
        />
        <MetricCard
          title="Confirmed Collections"
          value={formatPaiseINR(detail.financialSummary.confirmedPaymentsPaise)}
          subtitle="Verified receipts applied"
          icon={CalendarClock}
          badgeVariant="success"
        />
        <MetricCard
          title="Active Overdue"
          value={formatPaiseINR(detail.financialSummary.totalOverduePaise)}
          subtitle={`Peak DPD: ${detail.financialSummary.maxDpd} days`}
          icon={AlertTriangle}
          badgeLabel={detail.financialSummary.maxDpd > 0 ? "Overdue" : "Current"}
          badgeVariant={detail.financialSummary.maxDpd > 0 ? "danger" : "success"}
        />
      </div>

      {isEditing && canManage && (
        <Card className="border-blue-500/30 bg-[#0D1628]">
          <CardHeader>
            <CardTitle className="text-base">Update Borrower Information</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveEdit} className="space-y-4">
              {editError && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  {editError}
                </div>
              )}
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-1">
                  <label className="text-xs text-slate-300">Full Name</label>
                  <Input
                    required
                    value={editFullName}
                    onChange={(e) => setEditFullName(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-300">Phone</label>
                  <Input
                    required
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-300">Status</label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as BorrowerStatus)}
                    className="h-9 w-full rounded-lg border border-slate-700/80 bg-[#0A101D] px-3 text-sm text-slate-200"
                  >
                    {BORROWER_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-300">Email</label>
                  <Input
                    type="email"
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <label className="text-xs text-slate-300">Address</label>
                  <Input
                    value={editAddress}
                    onChange={(e) => setEditAddress(e.target.value)}
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={() => setIsEditing(false)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm" isLoading={isSaving}>
                  Save Changes
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Profile & Contact</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Account Status</span>
              <BorrowerStatusBadge status={detail.borrower.status} />
            </div>
            <div className="flex items-center gap-2 text-slate-200">
              <Phone className="h-4 w-4 text-slate-400" />
              <span>{detail.borrower.phone}</span>
            </div>
            <div className="flex items-center gap-2 text-slate-200">
              <Mail className="h-4 w-4 text-slate-400" />
              <span>{detail.borrower.email ?? "No email recorded"}</span>
            </div>
            <div className="flex items-start gap-2 text-slate-200">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
              <span>{detail.borrower.address ?? "No address recorded"}</span>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Assigned Collection Agents</CardTitle>
            <CardDescription>
              Managed through Phase 1/2 `account_assignments` tenant isolation.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {detail.assignedAgents.length === 0 ? (
              <p className="text-sm text-slate-400">
                No collection agent is currently assigned to this borrower.
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {detail.assignedAgents.map((agent) => (
                  <div
                    key={agent.assignmentId}
                    className="rounded-lg border border-slate-800 bg-[#0A101D]/80 p-3 text-xs"
                  >
                    <p className="font-semibold text-white">{agent.fullName}</p>
                    <p className="text-slate-400">{agent.email}</p>
                    <p className="mt-1 font-mono text-[11px] text-blue-300">
                      Ref: {agent.accountReference}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Linked Loan Accounts</CardTitle>
        </CardHeader>
        <CardContent>
          <DataTable
            columns={loanColumns}
            data={detail.loans}
            getRowKey={(l) => l.id}
            emptyBadge="No Loans"
            emptyTitle="No loan accounts linked"
            emptyDescription="Originate a loan account for this borrower from the Loans dashboard."
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Repayment Schedule</CardTitle>
            <CardDescription>
              Installment breakdown for the selected borrower loan.
            </CardDescription>
          </div>
          {detail.loans.length > 0 && (
            <select
              aria-label="Select loan for repayment schedule"
              value={selectedLoanId}
              onChange={(e) => {
                setIsLoadingSchedule(true);
                setSelectedLoanId(e.target.value);
              }}
              className="h-9 rounded-lg border border-slate-700/80 bg-[#0A101D] px-3 text-xs text-slate-200"
            >
              {detail.loans.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.loanAccountNumber} ({l.productType})
                </option>
              ))}
            </select>
          )}
        </CardHeader>
        <CardContent>
          <DataTable
            columns={scheduleColumns}
            data={selectedLoanId ? schedule : []}
            getRowKey={(s) => s.id}
            isLoading={isLoadingSchedule}
            emptyBadge="No Schedule"
            emptyTitle="No repayment schedule generated"
            emptyDescription="Open the Loan Details page to generate the installment schedule."
          />
        </CardContent>
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Payment History</CardTitle>
          </CardHeader>
          <CardContent>
            <DataTable
              columns={paymentColumns}
              data={detail.recentPayments}
              getRowKey={(p) => p.id}
              emptyBadge="No Payments"
              emptyTitle="No payments recorded"
              emptyDescription="Verified and pending payments for this borrower appear here."
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Delinquency History</CardTitle>
          </CardHeader>
          <CardContent>
            <DataTable
              columns={delinquencyColumns}
              data={detail.delinquencyEpisodes}
              getRowKey={(d) => d.id}
              emptyBadge="Clean Standing"
              emptyTitle="No delinquency episodes"
              emptyDescription="No active or historical delinquency episodes recorded."
            />
          </CardContent>
        </Card>
      </div>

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
                <div className="space-y-0.5">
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
