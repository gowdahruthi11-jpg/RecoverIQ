"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  FileSpreadsheet,
  Landmark,
  Plus,
  RefreshCw,
  Search,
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
import { LOAN_STATUSES, type LoanStatus, toBigIntPaise } from "@/types/phase2";
import { hasPermission } from "@/lib/auth/rbac";
import {
  formatBpsPercent,
  formatCount,
  formatPaiseINR,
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
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { PaginationControls } from "@/components/ui/pagination-controls";
import { LoanStatusBadge } from "@/components/ui/phase2-badges";
import type { BorrowerListResponseDto } from "@/features/borrowers/types";
import type { LoanListItemDto, LoanListResponseDto } from "../types";

const emptySubscribe = () => () => {};

export function LoansDashboard({
  authContext,
  supabaseStatus,
}: {
  authContext: AuthUserContext;
  supabaseStatus: SupabaseStatusSummary;
}) {
  const canManage = hasPermission(authContext.role, "loans:manage");
  const mounted = React.useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const [items, setItems] = React.useState<LoanListItemDto[]>([]);
  const [pagination, setPagination] = React.useState({
    page: 1,
    pageSize: 15,
    total: 0,
    totalPages: 0,
  });
  const [searchInput, setSearchInput] = React.useState("");
  const [appliedSearch, setAppliedSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<string>("");
  const [page, setPage] = React.useState(1);

  const [isLoading, setIsLoading] = React.useState(true);
  const [errorMessage, setErrorMessage] = React.useState<string | undefined>();

  // Loan origination form state
  const [showCreateForm, setShowCreateForm] = React.useState(false);
  const [activeBorrowers, setActiveBorrowers] = React.useState<
    Array<{ id: string; label: string }>
  >([]);
  const [borrowerId, setBorrowerId] = React.useState("");
  const [loanAccountNumber, setLoanAccountNumber] = React.useState("");
  const [productType, setProductType] = React.useState("MSME Term Loan");
  const [principalInr, setPrincipalInr] = React.useState("100000");
  const [interestPercent, setInterestPercent] = React.useState("12.00");
  const [tenureMonths, setTenureMonths] = React.useState("12");
  const [startDate, setStartDate] = React.useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [createError, setCreateError] = React.useState<string | null>(null);
  const [isCreating, setIsCreating] = React.useState(false);

  const refreshLoans = React.useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(undefined);

    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("pageSize", "15");
    if (appliedSearch) params.set("search", appliedSearch);
    if (statusFilter) params.set("status", statusFilter);

    try {
      const response = await fetch(`/api/loans?${params.toString()}`, {
        cache: "no-store",
      });
      const payload = (await response.json()) as
        | (LoanListResponseDto & { error?: undefined })
        | { error?: string };

      if (!response.ok || !("loans" in payload)) {
        setErrorMessage(
          ("error" in payload && payload.error) ||
            "Failed to load loan accounts."
        );
        return;
      }

      setItems(payload.loans);
      setPagination(payload.pagination);
    } catch {
      setErrorMessage("Network error while loading loan accounts.");
    } finally {
      setIsLoading(false);
    }
  }, [page, appliedSearch, statusFilter]);

  React.useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("pageSize", "15");
    if (appliedSearch) params.set("search", appliedSearch);
    if (statusFilter) params.set("status", statusFilter);

    fetch(`/api/loans?${params.toString()}`, { cache: "no-store" })
      .then(async (response) => {
        const payload = (await response.json()) as
          | (LoanListResponseDto & { error?: undefined })
          | { error?: string };
        if (!active) return;
        if (!response.ok || !("loans" in payload)) {
          setErrorMessage(
            ("error" in payload && payload.error) ||
              "Failed to load loan accounts."
          );
          return;
        }
        setErrorMessage(undefined);
        setItems(payload.loans);
        setPagination(payload.pagination);
      })
      .catch(() => {
        if (active) {
          setErrorMessage("Network error while loading loan accounts.");
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [page, appliedSearch, statusFilter]);

  React.useEffect(() => {
    if (!showCreateForm || !canManage) return;
    let cancelled = false;
    fetch("/api/borrowers?status=active&pageSize=100", { cache: "no-store" })
      .then((res) => res.json())
      .then((payload: BorrowerListResponseDto | { error?: string }) => {
        if (!cancelled && "borrowers" in payload) {
          const opts = payload.borrowers.map((b) => ({
            id: b.borrower.id,
            label: `${b.borrower.fullName} (${b.borrower.customerRefNo})`,
          }));
          setActiveBorrowers(opts);
          if (opts.length > 0 && !borrowerId) {
            setBorrowerId(opts[0].id);
          }
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [showCreateForm, canManage, borrowerId]);

  const metrics = React.useMemo(() => {
    let activeCount = 0;
    let closedCount = 0;
    let outstandingPaise = BigInt(0);
    let overduePaise = BigInt(0);

    const statusCounts: Record<LoanStatus, number> = {
      draft: 0,
      active: 0,
      closed: 0,
      settled: 0,
      written_off: 0,
      defaulted: 0,
    };

    for (const item of items) {
      statusCounts[item.loan.status] += 1;
      if (item.loan.status === "active") activeCount++;
      if (item.loan.status === "closed" || item.loan.status === "settled") {
        closedCount++;
      }
      outstandingPaise += toBigIntPaise(item.loan.outstandingPrincipalPaise);
      if (item.activeDelinquency) {
        overduePaise += toBigIntPaise(item.activeDelinquency.totalOverduePaise);
      }
    }

    const chartData = LOAN_STATUSES.map((st) => ({
      status: st.replace("_", " ").toUpperCase(),
      count: statusCounts[st],
    }));

    return {
      totalCount: pagination.total,
      activeCount,
      closedCount,
      outstandingPaise: outstandingPaise.toString(),
      overduePaise: overduePaise.toString(),
      chartData,
    };
  }, [items, pagination.total]);

  async function handleCreateLoan(e: React.FormEvent) {
    e.preventDefault();
    setCreateError(null);

    const principalPaise = rupeesInputToPaiseString(principalInr);
    if (!principalPaise || BigInt(principalPaise) <= BigInt(0)) {
      setCreateError("Principal amount must be a positive INR amount.");
      return;
    }

    const bpsString = rupeesInputToPaiseString(interestPercent);
    if (!bpsString) {
      setCreateError("Interest rate must be a valid percentage (e.g. 12.50).");
      return;
    }

    setIsCreating(true);
    try {
      const response = await fetch("/api/loans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          borrowerId,
          loanAccountNumber: loanAccountNumber.trim(),
          productType: productType.trim(),
          principalPaise,
          interestRateBps: Number(bpsString),
          tenureMonths: Number(tenureMonths),
          startDate,
          status: "active",
        }),
      });
      const payload = (await response.json()) as { error?: string };

      if (!response.ok) {
        setCreateError(payload.error ?? "Failed to create loan account.");
        return;
      }

      setLoanAccountNumber("");
      setShowCreateForm(false);
      setPage(1);
      await refreshLoans();
    } catch {
      setCreateError("Network error while creating loan account.");
    } finally {
      setIsCreating(false);
    }
  }

  const columns: DataTableColumn<LoanListItemDto>[] = [
    {
      key: "loanAccount",
      header: "Loan Account",
      render: (item) => (
        <div className="space-y-0.5">
          <Link
            href={`/loans/${item.loan.id}`}
            className="inline-flex items-center gap-1 font-medium text-white hover:text-blue-300 transition-colors"
          >
            <span>{item.loan.loanAccountNumber}</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
          </Link>
          <p className="text-[11px] text-slate-400">{item.loan.productType}</p>
        </div>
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
      key: "terms",
      header: "Terms",
      render: (item) => (
        <div className="text-xs">
          <p className="text-slate-200">
            {formatBpsPercent(item.loan.interestRateBps)} · {item.loan.tenureMonths}m
          </p>
          <p className="text-slate-400">
            EMI: {formatPaiseINR(item.loan.emiAmountPaise)}
          </p>
        </div>
      ),
    },
    {
      key: "outstanding",
      header: "Principal / Outstanding",
      align: "right",
      render: (item) => (
        <div className="text-right">
          <p className="font-medium text-white">
            {formatPaiseINR(item.loan.outstandingPrincipalPaise)}
          </p>
          <p className="text-[11px] text-slate-400">
            of {formatPaiseINR(item.loan.principalPaise)}
          </p>
        </div>
      ),
    },
    {
      key: "delinquency",
      header: "Delinquency",
      render: (item) =>
        item.activeDelinquency ? (
          <div className="space-y-0.5">
            <Badge variant="danger">{item.activeDelinquency.dpd} DPD</Badge>
            <p className="text-[11px] text-rose-300">
              {formatPaiseINR(item.activeDelinquency.totalOverduePaise)}
            </p>
          </div>
        ) : (
          <Badge variant="success">On Schedule</Badge>
        ),
    },
    {
      key: "status",
      header: "Status",
      render: (item) => <LoanStatusBadge status={item.loan.status} />,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Phase 2 · Module B"
        title="Loan Portfolio & Origination"
        description="Integer-paise loan ledger, EMI schedule tracking, and delinquency posture across your institution."
        badgeLabel={supabaseStatus.dataMode === "live" ? "Live Ledger" : "Demo Environment"}
        badgeVariant={supabaseStatus.dataMode === "live" ? "live" : "demo"}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void refreshLoans()}
              disabled={isLoading}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh</span>
            </Button>
            {canManage && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setShowCreateForm((v) => !v)}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Originate Loan</span>
              </Button>
            )}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <MetricCard
          title="Total Loans"
          value={formatCount(metrics.totalCount)}
          subtitle="Institution portfolio"
          icon={FileSpreadsheet}
        />
        <MetricCard
          title="Active Loans (Page)"
          value={formatCount(metrics.activeCount)}
          subtitle="Currently servicing"
          icon={Landmark}
          badgeVariant="info"
        />
        <MetricCard
          title="Closed / Settled"
          value={formatCount(metrics.closedCount)}
          subtitle="Completed on page"
          icon={CheckCircle2}
          badgeVariant="success"
        />
        <MetricCard
          title="Outstanding Portfolio"
          value={formatPaiseINR(metrics.outstandingPaise)}
          subtitle="Unpaid principal (page)"
          icon={Wallet}
        />
        <MetricCard
          title="Total Overdue"
          value={formatPaiseINR(metrics.overduePaise)}
          subtitle="Open delinquency balance"
          icon={AlertTriangle}
          badgeVariant={toBigIntPaise(metrics.overduePaise) > BigInt(0) ? "danger" : "success"}
        />
      </div>

      {showCreateForm && canManage && (
        <Card className="border-blue-500/30 bg-[#0D1628]">
          <CardHeader>
            <CardTitle className="text-base">Originate New Loan Account</CardTitle>
            <CardDescription>
              EMI and maturity date are computed deterministically on the server using fixed-point integer math.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateLoan} className="space-y-4">
              {createError && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  {createError}
                </div>
              )}
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">
                    Active Borrower *
                  </label>
                  <select
                    required
                    value={borrowerId}
                    onChange={(e) => setBorrowerId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-700/80 bg-[#0A101D] px-3 text-xs text-slate-200"
                  >
                    {activeBorrowers.length === 0 ? (
                      <option value="">No active borrowers available</option>
                    ) : (
                      activeBorrowers.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.label}
                        </option>
                      ))
                    )}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">
                    Loan Account Number *
                  </label>
                  <Input
                    required
                    value={loanAccountNumber}
                    onChange={(e) => setLoanAccountNumber(e.target.value)}
                    placeholder="LN-2026-0001"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">
                    Product Type *
                  </label>
                  <Input
                    required
                    value={productType}
                    onChange={(e) => setProductType(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">
                    Principal (INR) *
                  </label>
                  <Input
                    required
                    value={principalInr}
                    onChange={(e) => setPrincipalInr(e.target.value)}
                    placeholder="100000.00"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">
                    Interest Rate (% p.a.) *
                  </label>
                  <Input
                    required
                    value={interestPercent}
                    onChange={(e) => setInterestPercent(e.target.value)}
                    placeholder="12.00"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-300">
                      Tenure (Months) *
                    </label>
                    <Input
                      required
                      type="number"
                      min={1}
                      max={600}
                      value={tenureMonths}
                      onChange={(e) => setTenureMonths(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-300">
                      Start Date *
                    </label>
                    <Input
                      required
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                    />
                  </div>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowCreateForm(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  isLoading={isCreating}
                  disabled={!borrowerId}
                >
                  Create Loan Account
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Loan Status Distribution</CardTitle>
          <CardDescription>
            Breakdown of loan accounts across lifecycle states on the current view.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="h-52 w-full">
            {mounted ? (
              <ResponsiveContainer width="100%" height="100%" minWidth={260}>
                <BarChart data={metrics.chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis
                    dataKey="status"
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
                  <Bar dataKey="count" fill="#3b82f6" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Recent Loan Accounts</CardTitle>
            <CardDescription>
              Filter by loan status or search by loan account number and product type.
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
            <div className="relative w-56">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-500" />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search loans..."
                className="pl-8"
              />
            </div>
            <select
              aria-label="Filter loan status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-lg border border-slate-700/80 bg-[#0A101D] px-3 text-xs text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">All Statuses</option>
              {LOAN_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st.replace("_", " ").toUpperCase()}
                </option>
              ))}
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
            getRowKey={(item) => item.loan.id}
            isLoading={isLoading}
            errorMessage={errorMessage}
            onRetry={() => void refreshLoans()}
            emptyBadge="No Loans"
            emptyTitle="No loan accounts found"
            emptyDescription="No loan records matched your current filters in this institution."
            caption="Loan portfolio table"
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
