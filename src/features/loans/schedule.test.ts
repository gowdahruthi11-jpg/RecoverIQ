// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { AppRole } from "@/types/auth";

const TEST_INST_ID = "11111111-1111-4111-8111-111111111111";
const TEST_USER_ID = "22222222-2222-4222-8222-222222222222";
const TEST_BORROWER_ID = "33333333-3333-4333-8333-333333333333";
const TEST_LOAN_ID = "44444444-4444-4444-8444-444444444444";

const {
  mockAuthState,
  mockQueryState,
  mockAdminInsertHistory,
  mockRecordAuditEvent,
  mockCreateSupabaseServerClient,
} = vi.hoisted(() => {
  const authState: {
    authenticated: boolean;
    role: AppRole;
    institutionId: string;
  } = {
    authenticated: true,
    role: "manager",
    institutionId: "11111111-1111-4111-8111-111111111111",
  };

  type QueryHandler = (state: {
    table: string;
    op: "select" | "insert" | "update";
    payload?: unknown;
  }) => { data: unknown; error: { message: string; code?: string } | null };

  const queryState: { handler: QueryHandler } = {
    handler: () => ({ data: null, error: null }),
  };

  const adminInsertHistory = vi.fn(async () => ({ error: null }));
  const recordAuditEvent = vi.fn(async () => {});

  function createQueryBuilder(table: string) {
    const state: {
      table: string;
      op: "select" | "insert" | "update";
      payload?: unknown;
    } = {
      table,
      op: "select",
    };

    const execute = () => Promise.resolve(queryState.handler(state));

    const builder: Record<string, unknown> = {
      select: () => builder,
      insert: (payload: unknown) => {
        state.op = "insert";
        state.payload = payload;
        return builder;
      },
      eq: () => builder,
      order: () => builder,
      limit: () => builder,
      maybeSingle: () => execute(),
      then: (
        onFulfilled?: (val: unknown) => unknown,
        onRejected?: (err: unknown) => unknown
      ) => execute().then(onFulfilled, onRejected),
    };

    return builder;
  }

  const createSupabaseServerClient = vi.fn(async () => ({
    auth: {
      getUser: vi.fn(async () => {
        if (!authState.authenticated) {
          return {
            data: { user: null },
            error: { message: "Not authenticated" },
          };
        }
        return {
          data: {
            user: {
              id: TEST_USER_ID,
              email: "manager@recoveriq.test",
              user_metadata: { full_name: "Test Manager" },
            },
          },
          error: null,
        };
      }),
    },
    from: (table: string) => {
      if (table === "user_profiles") {
        const profileResult = Promise.resolve({
          data: {
            id: TEST_USER_ID,
            email: "manager@recoveriq.test",
            full_name: "Test Manager",
            default_institution_id: authState.institutionId,
            is_active: true,
          },
          error: null,
        });
        const b: Record<string, unknown> = {
          select: () => b,
          eq: () => b,
          maybeSingle: () => profileResult,
        };
        return b;
      }

      if (table === "institution_memberships") {
        const membershipResult = Promise.resolve({
          data: [
            {
              id: "99999999-9999-4999-8999-999999999999",
              institution_id: authState.institutionId,
              role: authState.role,
              status: "active",
              institutions: {
                id: authState.institutionId,
                name: "Test FinBank",
                code: "TFB",
              },
            },
          ],
          error: null,
        });
        const b: Record<string, unknown> = {
          select: () => b,
          eq: () => b,
          order: () => membershipResult,
        };
        return b;
      }

      return createQueryBuilder(table);
    },
  }));

  return {
    mockAuthState: authState,
    mockQueryState: queryState,
    mockAdminInsertHistory: adminInsertHistory,
    mockRecordAuditEvent: recordAuditEvent,
    mockCreateSupabaseServerClient: createSupabaseServerClient,
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: mockCreateSupabaseServerClient,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: vi.fn(() => ({
    from: vi.fn(() => ({
      insert: mockAdminInsertHistory,
    })),
  })),
}));

vi.mock("@/lib/auth/audit", () => ({
  extractRequestAuditMetadata: vi.fn(() => ({
    ipAddress: "127.0.0.1",
    userAgent: "vitest",
  })),
  recordAuditEvent: mockRecordAuditEvent,
}));

import { generateAmortizationSchedule } from "./emi-math";
import {
  GET as getScheduleHandler,
  POST as generateScheduleHandler,
} from "@/app/api/loans/[id]/schedule/route";

function buildLoanRow(overrides: Record<string, unknown> = {}) {
  return {
    id: TEST_LOAN_ID,
    institution_id: TEST_INST_ID,
    borrower_id: TEST_BORROWER_ID,
    loan_account_number: "LN-2026-0001",
    product_type: "Personal Term Loan",
    principal_paise: "10000000",
    outstanding_principal_paise: "10000000",
    interest_rate_bps: 1200,
    tenure_months: 12,
    emi_amount_paise: "888488",
    start_date: "2026-01-15",
    maturity_date: "2027-01-15",
    status: "active",
    created_at: "2026-01-15T10:00:00Z",
    updated_at: "2026-01-15T10:00:00Z",
    ...overrides,
  };
}

describe("Amortization schedule generator (pure BigInt)", () => {
  it("generates exact reducing-balance schedule whose principal sums strictly to original principal", () => {
    const rows = generateAmortizationSchedule({
      principalPaise: BigInt(10_000_000),
      interestRateBps: 1200,
      tenureMonths: 12,
      emiAmountPaise: BigInt(888488),
      firstDueDate: "2026-02-15",
      asOfDate: "2026-02-20",
    });

    expect(rows).toHaveLength(12);
    expect(rows[0].status).toBe("due");
    expect(rows[1].status).toBe("upcoming");

    let principalSum = BigInt(0);
    for (const row of rows) {
      expect(row.principalComponentPaise + row.interestComponentPaise).toBe(
        row.emiAmountPaise
      );
      expect(row.principalComponentPaise).toBeGreaterThanOrEqual(BigInt(0));
      principalSum += row.principalComponentPaise;
    }

    expect(principalSum).toBe(BigInt(10_000_000));
  });

  it("handles 0% interest loans with exact final-installment remainder adjustment", () => {
    const rows = generateAmortizationSchedule({
      principalPaise: BigInt(100000),
      interestRateBps: 0,
      tenureMonths: 3,
      firstDueDate: "2026-02-01",
      asOfDate: "2026-01-15",
    });

    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.principalComponentPaise)).toEqual([
      BigInt(33333),
      BigInt(33333),
      BigInt(33334),
    ]);
    expect(rows.every((r) => r.interestComponentPaise === BigInt(0))).toBe(
      true
    );
  });

  it("rejects negative-amortization custom EMI lower than period interest", () => {
    expect(() =>
      generateAmortizationSchedule({
        principalPaise: BigInt(10_000_000),
        interestRateBps: 1200, // first-month interest = 100,000 paise
        tenureMonths: 12,
        emiAmountPaise: BigInt(50_000),
        firstDueDate: "2026-02-15",
        asOfDate: "2026-01-15",
      })
    ).toThrow(/negative amortization/i);
  });
});

describe("Loan repayment schedule API (/api/loans/[id]/schedule)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthState.authenticated = true;
    mockAuthState.role = "manager";
    mockAuthState.institutionId = TEST_INST_ID;
    mockQueryState.handler = () => ({ data: null, error: null });
  });

  it("enforces 401/403 RBAC on schedule GET and POST", async () => {
    mockAuthState.authenticated = false;
    const unauthRes = await getScheduleHandler(
      new NextRequest(`http://localhost/api/loans/${TEST_LOAN_ID}/schedule`),
      { params: Promise.resolve({ id: TEST_LOAN_ID }) }
    );
    expect(unauthRes.status).toBe(401);

    mockAuthState.authenticated = true;
    mockAuthState.role = "executive";
    const execRes = await getScheduleHandler(
      new NextRequest(`http://localhost/api/loans/${TEST_LOAN_ID}/schedule`),
      { params: Promise.resolve({ id: TEST_LOAN_ID }) }
    );
    expect(execRes.status).toBe(403);

    for (const role of ["agent", "borrower"] as const) {
      mockAuthState.role = role;
      const postRes = await generateScheduleHandler(
        new NextRequest(`http://localhost/api/loans/${TEST_LOAN_ID}/schedule`, {
          method: "POST",
          body: JSON.stringify({}),
        }),
        { params: Promise.resolve({ id: TEST_LOAN_ID }) }
      );
      expect(postRes.status).toBe(403);
    }
  });

  it("returns 409 when schedule already exists and 400 when loan is closed or firstDueDate precedes startDate", async () => {
    mockQueryState.handler = ({ table }) => {
      if (table === "loan_accounts") {
        return { data: buildLoanRow({ status: "closed" }), error: null };
      }
      return { data: null, error: null };
    };

    const closedRes = await generateScheduleHandler(
      new NextRequest(`http://localhost/api/loans/${TEST_LOAN_ID}/schedule`, {
        method: "POST",
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: TEST_LOAN_ID }) }
    );
    expect(closedRes.status).toBe(400);

    mockQueryState.handler = ({ table }) => {
      if (table === "loan_accounts") {
        return { data: buildLoanRow(), error: null };
      }
      return { data: [{ id: "existing-sched-1" }], error: null };
    };

    const earlyDateRes = await generateScheduleHandler(
      new NextRequest(`http://localhost/api/loans/${TEST_LOAN_ID}/schedule`, {
        method: "POST",
        body: JSON.stringify({ firstDueDate: "2026-01-01" }),
      }),
      { params: Promise.resolve({ id: TEST_LOAN_ID }) }
    );
    expect(earlyDateRes.status).toBe(400);

    const dupRes = await generateScheduleHandler(
      new NextRequest(`http://localhost/api/loans/${TEST_LOAN_ID}/schedule`, {
        method: "POST",
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: TEST_LOAN_ID }) }
    );
    expect(dupRes.status).toBe(409);
  });

  it("generates and persists full repayment schedule and records history + audit", async () => {
    let insertedRows: Array<Record<string, unknown>> = [];
    mockQueryState.handler = ({ table, op, payload }) => {
      if (table === "loan_accounts") {
        return { data: buildLoanRow(), error: null };
      }
      if (table === "loan_repayment_schedule" && op === "select") {
        return { data: [], error: null };
      }
      if (table === "loan_repayment_schedule" && op === "insert") {
        insertedRows = payload as Array<Record<string, unknown>>;
        return {
          data: insertedRows.map((row, idx) => ({
            ...row,
            id: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
            paid_at: null,
            created_at: "2026-01-15T10:00:00Z",
            updated_at: "2026-01-15T10:00:00Z",
          })),
          error: null,
        };
      }
      return { data: null, error: null };
    };

    const res = await generateScheduleHandler(
      new NextRequest(`http://localhost/api/loans/${TEST_LOAN_ID}/schedule`, {
        method: "POST",
        body: JSON.stringify({
          firstDueDate: "2026-02-15",
          asOfDate: "2026-02-01",
        }),
      }),
      { params: Promise.resolve({ id: TEST_LOAN_ID }) }
    );

    expect(res.status).toBe(201);
    expect(insertedRows).toHaveLength(12);
    expect(insertedRows.every((r) => r.paid_amount_paise === "0")).toBe(true);
    expect(insertedRows.every((r) => r.status === "upcoming")).toBe(true);

    const body = await res.json();
    expect(body.summary.totalInstallments).toBe(12);
    expect(body.summary.totalPrincipalPaise).toBe("10000000");
    expect(body.summary.totalPaidPaise).toBe("0");
    expect(mockAdminInsertHistory).toHaveBeenCalledTimes(1);
    expect(mockRecordAuditEvent).toHaveBeenCalledTimes(1);
  });

  it("loads schedule installments and BigInt totals on GET /api/loans/[id]/schedule", async () => {
    mockQueryState.handler = ({ table }) => {
      if (table === "loan_accounts") {
        return { data: buildLoanRow(), error: null };
      }
      if (table === "loan_repayment_schedule") {
        return {
          data: [
            {
              id: "sched-1",
              institution_id: TEST_INST_ID,
              loan_id: TEST_LOAN_ID,
              installment_number: 1,
              due_date: "2026-02-15",
              emi_amount_paise: "888488",
              principal_component_paise: "788488",
              interest_component_paise: "100000",
              paid_amount_paise: "888488",
              outstanding_amount_paise: "0",
              status: "paid",
              paid_at: "2026-02-14T10:00:00Z",
            },
            {
              id: "sched-2",
              institution_id: TEST_INST_ID,
              loan_id: TEST_LOAN_ID,
              installment_number: 2,
              due_date: "2026-03-15",
              emi_amount_paise: "888488",
              principal_component_paise: "796373",
              interest_component_paise: "92115",
              paid_amount_paise: "400000",
              outstanding_amount_paise: "488488",
              status: "partially_paid",
              paid_at: null,
            },
          ],
          error: null,
        };
      }
      return { data: null, error: null };
    };

    const res = await getScheduleHandler(
      new NextRequest(`http://localhost/api/loans/${TEST_LOAN_ID}/schedule`),
      { params: Promise.resolve({ id: TEST_LOAN_ID }) }
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.installments).toHaveLength(2);
    expect(body.summary.totalScheduledPaise).toBe("1776976");
    expect(body.summary.totalPaidPaise).toBe("1288488");
    expect(body.summary.totalOutstandingPaise).toBe("488488");
    expect(body.summary.paidCount).toBe(1);
    expect(body.summary.partiallyPaidCount).toBe(1);
  });
});
