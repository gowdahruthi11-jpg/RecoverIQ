"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Plus,
  RefreshCw,
  Search,
  UserCheck,
  Users,
  Wallet,
} from "lucide-react";
import type { AuthUserContext } from "@/types/auth";
import type { SupabaseStatusSummary } from "@/types/platform";
import { BORROWER_STATUSES, type BorrowerStatus, toBigIntPaise } from "@/types/phase2";
import { hasPermission } from "@/lib/auth/rbac";
import { formatCount, formatPaiseINR, formatTimestampIST } from "@/lib/utils/format";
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
import { BorrowerStatusBadge } from "@/components/ui/phase2-badges";
import type { BorrowerListItemDto, BorrowerListResponseDto } from "../types";

export function BorrowersDashboard({
  authContext,
  supabaseStatus,
}: {
  authContext: AuthUserContext;
  supabaseStatus: SupabaseStatusSummary;
}) {
  const canManage = hasPermission(authContext.role, "borrowers:manage");

  const [items, setItems] = React.useState<BorrowerListItemDto[]>([]);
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

  // Registration drawer/panel state
  const [showCreateForm, setShowCreateForm] = React.useState(false);
  const [customerRefNo, setCustomerRefNo] = React.useState("");
  const [fullName, setFullName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [address, setAddress] = React.useState("");
  const [createError, setCreateError] = React.useState<string | null>(null);
  const [isCreating, setIsCreating] = React.useState(false);

  const loadBorrowers = React.useCallback(async () => {
    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("pageSize", "15");
    if (appliedSearch) params.set("search", appliedSearch);
    if (statusFilter) params.set("status", statusFilter);

    try {
      const response = await fetch(`/api/borrowers?${params.toString()}`, {
        cache: "no-store",
      });
      const payload = (await response.json()) as
        | (BorrowerListResponseDto & { error?: undefined })
        | { error?: string };

      if (!response.ok || !("borrowers" in payload)) {
        setErrorMessage(
          ("error" in payload && payload.error) ||
            "Failed to load borrower accounts."
        );
        return;
      }

      setErrorMessage(undefined);
      setItems(payload.borrowers);
      setPagination(payload.pagination);
    } catch {
      setErrorMessage("Network error while loading borrower accounts.");
    } finally {
      setIsLoading(false);
    }
  }, [page, appliedSearch, statusFilter]);

  const refreshBorrowers = React.useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(undefined);
    await loadBorrowers();
  }, [loadBorrowers]);

  React.useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("pageSize", "15");
    if (appliedSearch) params.set("search", appliedSearch);
    if (statusFilter) params.set("status", statusFilter);

    fetch(`/api/borrowers?${params.toString()}`, { cache: "no-store" })
      .then(async (response) => {
        const payload = (await response.json()) as
          | (BorrowerListResponseDto & { error?: undefined })
          | { error?: string };
        if (!active) return;
        if (!response.ok || !("borrowers" in payload)) {
          setErrorMessage(
            ("error" in payload && payload.error) ||
              "Failed to load borrower accounts."
          );
          return;
        }
        setErrorMessage(undefined);
        setItems(payload.borrowers);
        setPagination(payload.pagination);
      })
      .catch(() => {
        if (active) {
          setErrorMessage("Network error while loading borrower accounts.");
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [page, appliedSearch, statusFilter]);

  const metrics = React.useMemo(() => {
    let activeCount = 0;
    let overdueBorrowersCount = 0;
    let totalOutstanding = BigInt(0);
    let totalOverdue = BigInt(0);

    for (const item of items) {
      if (item.borrower.status === "active") activeCount++;
      if (item.financialSummary.overdueLoans > 0) overdueBorrowersCount++;
      totalOutstanding += toBigIntPaise(
        item.financialSummary.totalOutstandingPrincipalPaise
      );
      totalOverdue += toBigIntPaise(item.financialSummary.totalOverduePaise);
    }

    return {
      totalCount: pagination.total,
      activeCount,
      overdueBorrowersCount,
      totalOutstandingPaise: totalOutstanding.toString(),
      totalOverduePaise: totalOverdue.toString(),
    };
  }, [items, pagination.total]);

  async function handleCreateBorrower(e: React.FormEvent) {
    e.preventDefault();
    setCreateError(null);
    setIsCreating(true);

    try {
      const response = await fetch("/api/borrowers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerRefNo: customerRefNo.trim(),
          fullName: fullName.trim(),
          phone: phone.trim(),
          email: email.trim() || undefined,
          address: address.trim() || undefined,
          status: "active",
        }),
      });
      const payload = (await response.json()) as { error?: string };

      if (!response.ok) {
        setCreateError(payload.error ?? "Unable to register borrower.");
        return;
      }

      setCustomerRefNo("");
      setFullName("");
      setPhone("");
      setEmail("");
      setAddress("");
      setShowCreateForm(false);
      setPage(1);
      await refreshBorrowers();
    } catch {
      setCreateError("Network error while registering borrower.");
    } finally {
      setIsCreating(false);
    }
  }

  const columns: DataTableColumn<BorrowerListItemDto>[] = [
    {
      key: "borrower",
      header: "Borrower",
      render: (item) => (
        <div className="space-y-0.5">
          <Link
            href={`/borrowers/${item.borrower.id}`}
            className="inline-flex items-center gap-1 font-medium text-white hover:text-blue-300 transition-colors"
          >
            <span>{item.borrower.fullName}</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
          </Link>
          <p className="font-mono text-[11px] text-slate-400">
            {item.borrower.customerRefNo}
          </p>
        </div>
      ),
    },
    {
      key: "contact",
      header: "Contact",
      render: (item) => (
        <div className="space-y-0.5 text-xs">
          <p className="text-slate-200">{item.borrower.phone}</p>
          <p className="text-slate-400">{item.borrower.email ?? "—"}</p>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (item) => <BorrowerStatusBadge status={item.borrower.status} />,
    },
    {
      key: "agents",
      header: "Assigned Agent",
      render: (item) =>
        item.assignedAgents.length > 0 ? (
          <div className="space-y-0.5 text-xs">
            <p className="text-slate-200">{item.assignedAgents[0].fullName}</p>
            {item.assignedAgents.length > 1 && (
              <p className="text-slate-400">
                +{item.assignedAgents.length - 1} more
              </p>
            )}
          </div>
        ) : (
          <span className="text-xs text-slate-500">Unassigned</span>
        ),
    },
    {
      key: "loans",
      header: "Loans / Overdue",
      render: (item) => (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <Badge variant="default">
            {item.financialSummary.totalLoans} loan(s)
          </Badge>
          {item.financialSummary.overdueLoans > 0 && (
            <Badge variant="danger">
              {item.financialSummary.maxDpd} DPD
            </Badge>
          )}
        </div>
      ),
    },
    {
      key: "outstanding",
      header: "Outstanding Principal",
      align: "right",
      render: (item) => (
        <div className="text-right">
          <p className="font-medium text-white">
            {formatPaiseINR(item.financialSummary.totalOutstandingPrincipalPaise)}
          </p>
          {toBigIntPaise(item.financialSummary.totalOverduePaise) > BigInt(0) && (
            <p className="text-[11px] text-rose-300">
              Overdue: {formatPaiseINR(item.financialSummary.totalOverduePaise)}
            </p>
          )}
        </div>
      ),
    },
    {
      key: "createdAt",
      header: "Registered",
      render: (item) => (
        <span className="text-xs text-slate-400">
          {formatTimestampIST(item.borrower.createdAt)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Phase 2 · Module A"
        title="Borrower Accounts Dashboard"
        description="Institution-scoped borrower profiles, collection agent assignments, and real-time loan exposure summaries."
        badgeLabel={supabaseStatus.dataMode === "live" ? "Live Ledger" : "Demo Environment"}
        badgeVariant={supabaseStatus.dataMode === "live" ? "live" : "demo"}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void refreshBorrowers()}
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
                <span>Register Borrower</span>
              </Button>
            )}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          title="Total Borrowers"
          value={formatCount(metrics.totalCount)}
          subtitle="Institution-scoped registry"
          icon={Users}
          badgeLabel="Active Query"
          badgeVariant="info"
        />
        <MetricCard
          title="Active Borrowers (Page)"
          value={formatCount(metrics.activeCount)}
          subtitle="Accounts eligible for origination"
          icon={UserCheck}
          badgeVariant="success"
        />
        <MetricCard
          title="Borrowers With Overdue"
          value={formatCount(metrics.overdueBorrowersCount)}
          subtitle={`Overdue on page: ${formatPaiseINR(metrics.totalOverduePaise)}`}
          icon={AlertTriangle}
          badgeLabel={metrics.overdueBorrowersCount > 0 ? "Attention" : "Clear"}
          badgeVariant={metrics.overdueBorrowersCount > 0 ? "danger" : "success"}
        />
        <MetricCard
          title="Outstanding Exposure (Page)"
          value={formatPaiseINR(metrics.totalOutstandingPaise)}
          subtitle="Sum of active loan principals"
          icon={Wallet}
        />
      </div>

      {showCreateForm && canManage && (
        <Card className="border-blue-500/30 bg-[#0D1628]">
          <CardHeader>
            <CardTitle className="text-base">Register New Borrower</CardTitle>
            <CardDescription>
              Creates a tenant-isolated borrower profile inside {authContext.institutionName ?? "your institution"}.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateBorrower} className="space-y-4">
              {createError && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  {createError}
                </div>
              )}
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">
                    Customer Reference No *
                  </label>
                  <Input
                    required
                    value={customerRefNo}
                    onChange={(e) => setCustomerRefNo(e.target.value)}
                    placeholder="CUST-2026-0001"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">
                    Full Name *
                  </label>
                  <Input
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Asha Kulkarni"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">
                    Phone Number *
                  </label>
                  <Input
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+919876543210"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">
                    Email
                  </label>
                  <Input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="asha@example.com"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-xs font-medium text-slate-300">
                    Address
                  </label>
                  <Input
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Bengaluru, Karnataka"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowCreateForm(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" isLoading={isCreating}>
                  Save Borrower
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Borrower Directory</CardTitle>
            <CardDescription>
              Search by full name, customer reference number, phone, or email.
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
                placeholder="Search borrowers..."
                className="pl-8"
              />
            </div>
            <select
              aria-label="Filter borrower status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as BorrowerStatus | "");
                setPage(1);
              }}
              className="h-9 rounded-lg border border-slate-700/80 bg-[#0A101D] px-3 text-xs text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">All Statuses</option>
              {BORROWER_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st.charAt(0).toUpperCase() + st.slice(1)}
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
            getRowKey={(item) => item.borrower.id}
            isLoading={isLoading}
            errorMessage={errorMessage}
            onRetry={() => void refreshBorrowers()}
            emptyBadge="No Borrowers"
            emptyTitle="No borrower accounts found"
            emptyDescription="No borrower records matched your current filters in this institution."
            caption="Borrower directory table"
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
