import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import type { AuthUserContext } from "@/types/auth";
import type { SupabaseStatusSummary } from "@/types/platform";
import { BorrowersDashboard } from "./borrowers-dashboard";
import { LoansDashboard } from "@/features/loans/components/loans-dashboard";
import { DelinquencyDashboard } from "@/features/delinquency/components/delinquency-dashboard";

const mockSupabaseStatus: SupabaseStatusSummary = {
  configured: true,
  hasUrl: true,
  hasAnonKey: true,
  dataMode: "live",
};

function makeAuth(role: AuthUserContext["role"]): AuthUserContext {
  return {
    userId: "22222222-2222-4222-8222-222222222222",
    email: "user@recoveriq.test",
    fullName: "Test User",
    membershipId: "99999999-9999-4999-8999-999999999999",
    institutionId: "11111111-1111-4111-8111-111111111111",
    institutionName: "Test FinBank",
    institutionCode: "TFB",
    role,
    membershipStatus: "active",
  };
}

describe("Phase 2 Dashboard UI Components (RBAC & Data Rendering)", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("renders BorrowersDashboard with live INR metrics and gates registration button by role", async () => {
    global.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        borrowers: [
          {
            borrower: {
              id: "b-1",
              institutionId: "11111111-1111-4111-8111-111111111111",
              portalUserId: null,
              customerRefNo: "CUST-2026-001",
              fullName: "Asha Kulkarni",
              phone: "+919876543210",
              email: "asha@example.com",
              address: "Bengaluru",
              status: "active",
              createdAt: "2026-02-01T10:00:00Z",
              updatedAt: "2026-02-01T10:00:00Z",
            },
            assignedAgents: [],
            financialSummary: {
              totalLoans: 1,
              activeLoans: 1,
              overdueLoans: 0,
              totalPrincipalPaise: "10000000",
              totalOutstandingPrincipalPaise: "9200000",
              totalOverduePaise: "0",
              confirmedPaymentsPaise: "800000",
              maxDpd: 0,
            },
          },
        ],
        pagination: { page: 1, pageSize: 15, total: 1, totalPages: 1 },
      }),
    })) as unknown as typeof fetch;

    const { rerender } = render(
      <BorrowersDashboard
        authContext={makeAuth("manager")}
        supabaseStatus={mockSupabaseStatus}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Asha Kulkarni")).toBeInTheDocument();
    });
    expect(
      screen.getByRole("button", { name: /Register Borrower/i })
    ).toBeInTheDocument();
    expect(screen.getAllByText("₹92,000").length).toBeGreaterThan(0);

    rerender(
      <BorrowersDashboard
        authContext={makeAuth("agent")}
        supabaseStatus={mockSupabaseStatus}
      />
    );
    expect(
      screen.queryByRole("button", { name: /Register Borrower/i })
    ).not.toBeInTheDocument();
  });

  it("renders LoansDashboard and DelinquencyDashboard error/data states cleanly", async () => {
    global.fetch = vi.fn(async () => ({
      ok: false,
      json: async () => ({ error: "Database offline" }),
    })) as unknown as typeof fetch;

    render(
      <LoansDashboard
        authContext={makeAuth("manager")}
        supabaseStatus={mockSupabaseStatus}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Database offline")).toBeInTheDocument();
    });
    expect(
      screen.getByRole("button", { name: /Originate Loan/i })
    ).toBeInTheDocument();

    global.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        episodes: [],
        summary: {
          activeCount: 0,
          escalatedCount: 0,
          resolvedCount: 2,
          closedCount: 1,
          totalOverduePaise: "0",
          buckets: {
            dpd1To30Count: 0,
            dpd31To60Count: 0,
            dpd61To90Count: 0,
            dpd90PlusCount: 0,
          },
        },
        pagination: { page: 1, pageSize: 15, total: 0, totalPages: 0 },
      }),
    })) as unknown as typeof fetch;

    render(
      <DelinquencyDashboard
        authContext={makeAuth("borrower")}
        supabaseStatus={mockSupabaseStatus}
      />
    );

    await waitFor(() => {
      expect(
        screen.getByText("No delinquency episodes found")
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole("button", { name: /Recalculate Portfolio DPD/i })
    ).not.toBeInTheDocument();
  });
});
