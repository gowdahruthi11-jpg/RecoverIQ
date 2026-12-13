import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import type { AuthUserContext } from "@/types/auth";
import type { SupabaseStatusSummary } from "@/types/platform";
import { CollectionsDashboard } from "./collections-dashboard";
import { CollectionCaseDetailWorkspace } from "./collection-case-detail-workspace";
import { ExecutiveCollectionsPanel } from "./executive-collections-panel";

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

describe("Phase 3 Stage 7 Collections Dashboard & Detail UI", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("renders CollectionsDashboard with live INR metrics and gates manager-only actions from agents", async () => {
    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("/api/collections/cases")) {
        return {
          ok: true,
          json: async () => ({
            cases: [
              {
                collectionCase: {
                  id: "case-1",
                  institutionId: "11111111-1111-4111-8111-111111111111",
                  caseNumber: "COL-2026-CASE01",
                  loanId: "loan-1",
                  borrowerId: "borr-1",
                  delinquencyEpisodeId: "ep-1",
                  assignedAgentId: "agent-1",
                  status: "escalated",
                  priorityScore: 84,
                  priorityCategory: "critical",
                  priorityFactors: [],
                  scoringVersion: "v1.0-deterministic-rubric",
                  recommendedAction: "supervisor_escalation_and_field_outreach",
                  dpdSnapshot: 72,
                  overduePaiseSnapshot: "4500000",
                  nextFollowUpAt: "2026-03-20T09:00:00Z",
                  escalatedAt: null,
                  escalatedBy: null,
                  resolutionNotes: null,
                  closedAt: null,
                  createdBy: "22222222-2222-4222-8222-222222222222",
                  createdAt: "2026-03-01T00:00:00Z",
                  updatedAt: "2026-03-10T00:00:00Z",
                },
                loan: {
                  id: "loan-1",
                  loanAccountNumber: "LN-2026-0091",
                  productType: "MSME Working Capital",
                  status: "active",
                  outstandingPrincipalPaise: "25000000",
                },
                borrower: {
                  id: "borr-1",
                  customerRefNo: "CUST-0091",
                  fullName: "Rohan Deshmukh",
                  phone: "+919876543210",
                  status: "active",
                },
                delinquencyEpisode: null,
                assignedAgent: {
                  userId: "agent-1",
                  fullName: "Field Officer One",
                  email: "agent@recoveriq.test",
                },
              },
            ],
            summary: {
              openCount: 0,
              inProgressCount: 0,
              ptpActiveCount: 0,
              escalatedCount: 1,
              resolvedCount: 0,
              closedCount: 0,
              totalOverduePaise: "4500000",
            },
            pagination: { page: 1, pageSize: 15, total: 1, totalPages: 1 },
          }),
        };
      }
      if (url.startsWith("/api/collections/promises")) {
        return {
          ok: true,
          json: async () => ({
            promises: [],
            summary: {
              pendingCount: 1,
              keptCount: 0,
              partiallyKeptCount: 0,
              brokenCount: 0,
              cancelledCount: 0,
              totalPromisedPaise: "1500000",
              totalFulfilledPaise: "0",
            },
            pagination: { page: 1, pageSize: 15, total: 0, totalPages: 1 },
          }),
        };
      }
      if (url.startsWith("/api/collections/assignments")) {
        return {
          ok: true,
          json: async () => ({
            assignments: [],
            pagination: { page: 1, pageSize: 15, total: 0, totalPages: 1 },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          asOfIso: "2026-03-15T00:00:00Z",
          totalActiveAgents: 1,
          totalAssignedActiveCases: 1,
          unassignedActiveCasesCount: 0,
          unassignedOverduePaise: "0",
          targetCaseId: null,
          agents: [
            {
              userId: "agent-1",
              fullName: "Field Officer One",
              email: "agent@recoveriq.test",
              activeCaseCount: 1,
              openCount: 0,
              inProgressCount: 0,
              ptpActiveCount: 0,
              escalatedCount: 1,
              criticalPriorityCount: 1,
              highPriorityCount: 0,
              followUpsDueCount: 0,
              overduePromisesCount: 0,
              totalOverduePaise: "4500000",
              averagePriorityScore: 84,
              maxDpd: 72,
              workloadLoadIndex: 8,
              capacityStatus: "available",
            },
          ],
          recommendations: [],
        }),
      };
    }) as unknown as typeof fetch;

    const { rerender } = render(
      <CollectionsDashboard
        authContext={makeAuth("manager")}
        supabaseStatus={mockSupabaseStatus}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("COL-2026-CASE01")).toBeInTheDocument();
    });
    expect(screen.getAllByText("₹45,000").length).toBeGreaterThan(0);
    expect(
      screen.getByRole("button", { name: /Open Collection Case/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Run Prioritisation/i })
    ).toBeInTheDocument();

    rerender(
      <CollectionsDashboard
        authContext={makeAuth("agent")}
        supabaseStatus={mockSupabaseStatus}
      />
    );
    expect(
      screen.queryByRole("button", { name: /Open Collection Case/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Run Prioritisation/i })
    ).not.toBeInTheDocument();
  });

  it("renders CollectionCaseDetailWorkspace with explainable priority factors and gates assignment/lifecycle from agents", async () => {
    global.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        collectionCase: {
          id: "case-1",
          institutionId: "11111111-1111-4111-8111-111111111111",
          caseNumber: "COL-2026-CASE01",
          loanId: "loan-1",
          borrowerId: "borr-1",
          delinquencyEpisodeId: "ep-1",
          assignedAgentId: "agent-1",
          status: "in_progress",
          priorityScore: 84,
          priorityCategory: "critical",
          priorityFactors: [
            {
              code: "DPD_SEVERITY",
              label: "DPD Severity",
              points: 28,
              maxPoints: 32,
              detail: "72 days past due",
            },
          ],
          scoringVersion: "v1.0-deterministic-rubric",
          recommendedAction: "supervisor_escalation_and_field_outreach",
          dpdSnapshot: 72,
          overduePaiseSnapshot: "4500000",
          nextFollowUpAt: null,
          escalatedAt: null,
          escalatedBy: null,
          resolutionNotes: null,
          closedAt: null,
          createdBy: "22222222-2222-4222-8222-222222222222",
          createdAt: "2026-03-01T00:00:00Z",
          updatedAt: "2026-03-10T00:00:00Z",
        },
        loan: {
          id: "loan-1",
          loanAccountNumber: "LN-2026-0091",
          productType: "MSME Working Capital",
          status: "active",
          outstandingPrincipalPaise: "25000000",
        },
        borrower: {
          id: "borr-1",
          customerRefNo: "CUST-0091",
          fullName: "Rohan Deshmukh",
          phone: "+919876543210",
          status: "active",
        },
        delinquencyEpisode: {
          id: "ep-1",
          startDate: "2026-01-10",
          dpd: 72,
          totalOverduePaise: "4500000",
          missedInstallments: 2,
          lastPaymentDate: null,
          status: "active",
        },
        assignedAgent: {
          userId: "agent-1",
          fullName: "Field Officer One",
          email: "agent@recoveriq.test",
        },
        recentActivities: [],
        promises: [],
        assignmentHistory: [],
        stateHistory: [],
      }),
    })) as unknown as typeof fetch;

    render(
      <CollectionCaseDetailWorkspace
        caseId="case-1"
        authContext={makeAuth("agent")}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("COL-2026-CASE01")).toBeInTheDocument();
    });

    expect(screen.getByText("DPD Severity")).toBeInTheDocument();
    expect(
      screen.getByText("Supervisor Escalation & Field Visit")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Append Outreach Activity/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Record Pending Promise/i })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Apply Case Assignment/i })
    ).not.toBeInTheDocument();
  });

  it("renders ExecutiveCollectionsPanel with zero-PII aggregate metrics", async () => {
    global.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        institutionId: "11111111-1111-4111-8111-111111111111",
        openCases: 4,
        inProgressCases: 6,
        ptpActiveCases: 3,
        escalatedCases: 2,
        resolvedCases: 5,
        closedCases: 1,
        lowPriorityOpenCases: 3,
        mediumPriorityOpenCases: 5,
        highPriorityOpenCases: 4,
        criticalPriorityOpenCases: 3,
        totalOpenOverduePaise: "12000000",
        pendingPtpCount: 3,
        keptPtpCount: 4,
        partiallyKeptPtpCount: 1,
        brokenPtpCount: 1,
        totalPromisedPaise: "5000000",
        totalFulfilledPaise: "3250000",
        ptpFulfilmentRateBps: 6500,
        agentsWithOpenCases: 4,
        followUpsDueCount: 2,
      }),
    })) as unknown as typeof fetch;

    render(<ExecutiveCollectionsPanel />);

    await waitFor(() => {
      expect(screen.getByText("₹1,20,000")).toBeInTheDocument();
    });
    expect(screen.getByText("65.00%")).toBeInTheDocument();
    expect(screen.getByText("15")).toBeInTheDocument();
  });
});
