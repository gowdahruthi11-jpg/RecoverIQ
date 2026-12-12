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
    filters: Array<{ col: string; val: unknown }>;
    payload?: unknown;
  }) => { data: unknown; error: { message: string; code?: string } | null; count?: number | null };

  const queryState: { handler: QueryHandler } = {
    handler: () => ({ data: null, error: null, count: 0 }),
  };

  const adminInsertHistory = vi.fn(async () => ({ error: null }));
  const recordAuditEvent = vi.fn(async () => {});

  function createQueryBuilder(table: string) {
    const state: {
      table: string;
      op: "select" | "insert" | "update";
      filters: Array<{ col: string; val: unknown }>;
      payload?: unknown;
    } = {
      table,
      op: "select",
      filters: [],
    };

    const execute = () => Promise.resolve(queryState.handler(state));

    const builder: Record<string, unknown> = {
      select: () => builder,
      insert: (payload: unknown) => {
        state.op = "insert";
        state.payload = payload;
        return builder;
      },
      update: (payload: unknown) => {
        state.op = "update";
        state.payload = payload;
        return builder;
      },
      eq: (col: string, val: unknown) => {
        state.filters.push({ col, val });
        return builder;
      },
      in: (col: string, val: unknown) => {
        state.filters.push({ col, val });
        return builder;
      },
      or: () => builder,
      order: () => builder,
      range: () => builder,
      limit: () => builder,
      single: () => execute(),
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
              email: "operator@recoveriq.test",
              user_metadata: { full_name: "Test Operator" },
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
            email: "operator@recoveriq.test",
            full_name: "Test Operator",
            default_institution_id: authState.institutionId,
            is_active: true,
          },
          error: null,
        });
        const profileBuilder: Record<string, unknown> = {
          select: () => profileBuilder,
          eq: () => profileBuilder,
          maybeSingle: () => profileResult,
        };
        return profileBuilder;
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
        const membershipBuilder: Record<string, unknown> = {
          select: () => membershipBuilder,
          eq: () => membershipBuilder,
          order: () => membershipResult,
        };
        return membershipBuilder;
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

import { addMonthsISO, computeIntegerEmiPaise } from "./emi-math";
import {
  createLoanSchema,
  updateLoanSchema,
  validateLoanStatusTransition,
} from "./validation";
import { GET as listLoansHandler, POST as createLoanHandler } from "@/app/api/loans/route";
import {
  GET as getLoanHandler,
  PATCH as patchLoanHandler,
} from "@/app/api/loans/[id]/route";

function buildSampleLoanRow(overrides: Record<string, unknown> = {}) {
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

describe("Loan EMI fixed-point math & calendar date helpers", () => {
  it("computes exact integer EMI for 0% interest with half-up rounding", () => {
    expect(
      computeIntegerEmiPaise({
        principalPaise: BigInt(120000),
        interestRateBps: 0,
        tenureMonths: 12,
      })
    ).toBe(BigInt(10000));

    expect(
      computeIntegerEmiPaise({
        principalPaise: BigInt(10000),
        interestRateBps: 0,
        tenureMonths: 3,
      })
    ).toBe(BigInt(3333));

    expect(
      computeIntegerEmiPaise({
        principalPaise: BigInt(10001),
        interestRateBps: 0,
        tenureMonths: 3,
      })
    ).toBe(BigInt(3334));
  });

  it("computes standard 12% reducing-balance EMI in integer paise", () => {
    const emi = computeIntegerEmiPaise({
      principalPaise: BigInt(10_000_000), // INR 1,00,000.00
      interestRateBps: 1200, // 12% p.a.
      tenureMonths: 12,
    });
    expect(emi).toBe(BigInt(888488));
  });

  it("preserves exact BigInt precision above Number.MAX_SAFE_INTEGER", () => {
    const largePrincipal = BigInt("9500000000000000"); // > 9.007e15
    const emi = computeIntegerEmiPaise({
      principalPaise: largePrincipal,
      interestRateBps: 1200,
      tenureMonths: 24,
    });
    expect(typeof emi).toBe("bigint");
    expect(emi).toBeGreaterThan(BigInt(0));
  });

  it("rejects invalid EMI parameters", () => {
    expect(() =>
      computeIntegerEmiPaise({
        principalPaise: BigInt(0),
        interestRateBps: 1200,
        tenureMonths: 12,
      })
    ).toThrow();
    expect(() =>
      computeIntegerEmiPaise({
        principalPaise: BigInt(100000),
        interestRateBps: -1,
        tenureMonths: 12,
      })
    ).toThrow();
    expect(() =>
      computeIntegerEmiPaise({
        principalPaise: BigInt(100000),
        interestRateBps: 1200,
        tenureMonths: 0,
      })
    ).toThrow();
  });

  it("adds calendar months with end-of-month clamping", () => {
    expect(addMonthsISO("2025-01-31", 1)).toBe("2025-02-28");
    expect(addMonthsISO("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonthsISO("2025-11-15", 3)).toBe("2026-02-15");
    expect(() => addMonthsISO("invalid-date", 1)).toThrow();
  });
});

describe("Loan validation schemas & status transitions", () => {
  it("validates createLoanSchema with bigint/string paise and rejects invalid dates or zero principal", () => {
    const valid = createLoanSchema.safeParse({
      borrowerId: TEST_BORROWER_ID,
      loanAccountNumber: "LN-2026-0001",
      productType: "MSME Working Capital",
      principalPaise: "10000000",
      interestRateBps: 1200,
      tenureMonths: 12,
      startDate: "2026-01-15",
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.principalPaise).toBe(BigInt(10_000_000));
    }

    const zeroPrincipal = createLoanSchema.safeParse({
      borrowerId: TEST_BORROWER_ID,
      loanAccountNumber: "LN-2026-0002",
      productType: "MSME Working Capital",
      principalPaise: "0",
      interestRateBps: 1200,
      tenureMonths: 12,
      startDate: "2026-01-15",
    });
    expect(zeroPrincipal.success).toBe(false);

    const invalidDate = createLoanSchema.safeParse({
      borrowerId: TEST_BORROWER_ID,
      loanAccountNumber: "LN-2026-0003",
      productType: "MSME Working Capital",
      principalPaise: "100000",
      interestRateBps: 1200,
      tenureMonths: 12,
      startDate: "2025-02-30",
    });
    expect(invalidDate.success).toBe(false);

    const badMaturity = createLoanSchema.safeParse({
      borrowerId: TEST_BORROWER_ID,
      loanAccountNumber: "LN-2026-0004",
      productType: "MSME Working Capital",
      principalPaise: "100000",
      interestRateBps: 1200,
      tenureMonths: 12,
      startDate: "2026-05-01",
      maturityDate: "2026-04-30",
    });
    expect(badMaturity.success).toBe(false);
  });

  it("rejects unauthorized balance or structural fields on updateLoanSchema", () => {
    const tampered = updateLoanSchema.safeParse({
      status: "closed",
      outstandingPrincipalPaise: "0",
    });
    expect(tampered.success).toBe(false);

    const empty = updateLoanSchema.safeParse({});
    expect(empty.success).toBe(false);

    const valid = updateLoanSchema.safeParse({
      status: "defaulted",
      reason: "90+ DPD escalation",
    });
    expect(valid.success).toBe(true);
  });

  it("enforces loan status transition rules and positive principal guard", () => {
    expect(
      validateLoanStatusTransition({
        currentStatus: "active",
        nextStatus: "closed",
        outstandingPrincipalPaise: BigInt(50000),
      }).ok
    ).toBe(false);

    expect(
      validateLoanStatusTransition({
        currentStatus: "active",
        nextStatus: "closed",
        outstandingPrincipalPaise: BigInt(0),
      }).ok
    ).toBe(true);

    expect(
      validateLoanStatusTransition({
        currentStatus: "active",
        nextStatus: "defaulted",
        outstandingPrincipalPaise: BigInt(50000),
      }).ok
    ).toBe(true);

    expect(
      validateLoanStatusTransition({
        currentStatus: "closed",
        nextStatus: "active",
        outstandingPrincipalPaise: BigInt(0),
      }).ok
    ).toBe(false);
  });
});

describe("Loan REST API endpoints RBAC, validation & persistence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthState.authenticated = true;
    mockAuthState.role = "manager";
    mockAuthState.institutionId = TEST_INST_ID;
    mockQueryState.handler = () => ({ data: null, error: null, count: 0 });
  });

  it("returns 401 when unauthenticated on GET /api/loans", async () => {
    mockAuthState.authenticated = false;
    const req = new NextRequest("http://localhost/api/loans");
    const res = await listLoansHandler(req);
    expect(res.status).toBe(401);
  });

  it("denies executive direct loan access on GET /api/loans and GET /api/loans/[id]", async () => {
    mockAuthState.role = "executive";

    const listRes = await listLoansHandler(
      new NextRequest("http://localhost/api/loans")
    );
    expect(listRes.status).toBe(403);

    const detailRes = await getLoanHandler(
      new NextRequest(`http://localhost/api/loans/${TEST_LOAN_ID}`),
      { params: Promise.resolve({ id: TEST_LOAN_ID }) }
    );
    expect(detailRes.status).toBe(403);
  });

  it("denies agent and borrower from creating or updating loans (403)", async () => {
    for (const role of ["agent", "borrower"] as const) {
      mockAuthState.role = role;

      const postRes = await createLoanHandler(
        new NextRequest("http://localhost/api/loans", {
          method: "POST",
          body: JSON.stringify({
            borrowerId: TEST_BORROWER_ID,
            loanAccountNumber: "LN-2026-0099",
            productType: "Term Loan",
            principalPaise: "500000",
            interestRateBps: 1000,
            tenureMonths: 6,
            startDate: "2026-01-01",
          }),
        })
      );
      expect(postRes.status).toBe(403);

      const patchRes = await patchLoanHandler(
        new NextRequest(`http://localhost/api/loans/${TEST_LOAN_ID}`, {
          method: "PATCH",
          body: JSON.stringify({ productType: "Updated Loan" }),
        }),
        { params: Promise.resolve({ id: TEST_LOAN_ID }) }
      );
      expect(patchRes.status).toBe(403);
    }
  });

  it("returns 404 when originating a loan for a borrower outside the institution", async () => {
    mockQueryState.handler = ({ table }) => {
      if (table === "borrower_accounts") {
        return { data: null, error: null };
      }
      return { data: null, error: null };
    };

    const res = await createLoanHandler(
      new NextRequest("http://localhost/api/loans", {
        method: "POST",
        body: JSON.stringify({
          borrowerId: TEST_BORROWER_ID,
          loanAccountNumber: "LN-2026-0010",
          productType: "Term Loan",
          principalPaise: "500000",
          interestRateBps: 1200,
          tenureMonths: 12,
          startDate: "2026-01-15",
        }),
      })
    );

    expect(res.status).toBe(404);
  });

  it("returns 409 when loanAccountNumber already exists in the institution", async () => {
    mockQueryState.handler = ({ table }) => {
      if (table === "borrower_accounts") {
        return { data: { id: TEST_BORROWER_ID, status: "active" }, error: null };
      }
      if (table === "loan_accounts") {
        return { data: { id: TEST_LOAN_ID }, error: null };
      }
      return { data: null, error: null };
    };

    const res = await createLoanHandler(
      new NextRequest("http://localhost/api/loans", {
        method: "POST",
        body: JSON.stringify({
          borrowerId: TEST_BORROWER_ID,
          loanAccountNumber: "LN-2026-0001",
          productType: "Term Loan",
          principalPaise: "500000",
          interestRateBps: 1200,
          tenureMonths: 12,
          startDate: "2026-01-15",
        }),
      })
    );

    expect(res.status).toBe(409);
  });

  it("creates a loan, initializes outstanding principal, computes EMI/maturity, and records history + audit", async () => {
    const captured: { insertPayload?: Record<string, unknown> } = {};
    mockQueryState.handler = ({ table, op, payload }) => {
      if (table === "borrower_accounts") {
        return { data: { id: TEST_BORROWER_ID, status: "active" }, error: null };
      }
      if (table === "loan_accounts" && op === "select") {
        return { data: null, error: null };
      }
      if (table === "loan_accounts" && op === "insert") {
        captured.insertPayload = payload as Record<string, unknown>;
        return { data: buildSampleLoanRow(), error: null };
      }
      return { data: null, error: null };
    };

    const res = await createLoanHandler(
      new NextRequest("http://localhost/api/loans", {
        method: "POST",
        body: JSON.stringify({
          borrowerId: TEST_BORROWER_ID,
          loanAccountNumber: "LN-2026-0001",
          productType: "Personal Term Loan",
          principalPaise: "10000000",
          interestRateBps: 1200,
          tenureMonths: 12,
          startDate: "2026-01-15",
        }),
      })
    );

    expect(res.status).toBe(201);
    expect(captured.insertPayload).toBeDefined();
    expect(captured.insertPayload?.institution_id).toBe(TEST_INST_ID);
    expect(captured.insertPayload?.principal_paise).toBe("10000000");
    expect(captured.insertPayload?.outstanding_principal_paise).toBe("10000000");
    expect(captured.insertPayload?.emi_amount_paise).toBe("888488");
    expect(captured.insertPayload?.maturity_date).toBe("2027-01-15");

    expect(mockAdminInsertHistory).toHaveBeenCalledTimes(1);
    expect(mockRecordAuditEvent).toHaveBeenCalledTimes(1);
  });

  it("lists loans with borrower summary and active delinquency rollup", async () => {
    mockQueryState.handler = ({ table }) => {
      if (table === "loan_accounts") {
        return { data: [buildSampleLoanRow()], error: null, count: 1 };
      }
      if (table === "borrower_accounts") {
        return {
          data: [
            {
              id: TEST_BORROWER_ID,
              customer_ref_no: "CUST-001",
              full_name: "Asha Rao",
              phone: "+919876543210",
              email: "asha@example.com",
              status: "active",
            },
          ],
          error: null,
        };
      }
      if (table === "delinquency_episodes") {
        return {
          data: [
            {
              id: "55555555-5555-4555-8555-555555555555",
              loan_id: TEST_LOAN_ID,
              dpd: 18,
              total_overdue_paise: "888488",
              missed_installments: 1,
              status: "active",
            },
          ],
          error: null,
        };
      }
      return { data: [], error: null };
    };

    const res = await listLoansHandler(
      new NextRequest("http://localhost/api/loans?status=active&page=1")
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.loans).toHaveLength(1);
    expect(body.loans[0].borrower.fullName).toBe("Asha Rao");
    expect(body.loans[0].activeDelinquency.dpd).toBe(18);
    expect(body.pagination.total).toBe(1);
  });

  it("hides internal account_state_history from borrower role on GET /api/loans/[id]", async () => {
    mockAuthState.role = "borrower";
    mockQueryState.handler = ({ table }) => {
      if (table === "loan_accounts") {
        return { data: buildSampleLoanRow(), error: null };
      }
      if (table === "borrower_accounts") {
        return {
          data: {
            id: TEST_BORROWER_ID,
            customer_ref_no: "CUST-001",
            full_name: "Asha Rao",
            phone: null,
            email: "asha@example.com",
            status: "active",
          },
          error: null,
        };
      }
      if (table === "account_state_history") {
        throw new Error("borrower role should not query account_state_history");
      }
      return { data: [], error: null };
    };

    const res = await getLoanHandler(
      new NextRequest(`http://localhost/api/loans/${TEST_LOAN_ID}`),
      { params: Promise.resolve({ id: TEST_LOAN_ID }) }
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.loan.id).toBe(TEST_LOAN_ID);
    expect(body.stateHistory).toEqual([]);
  });

  it("blocks PATCH /api/loans/[id] balance tampering and invalid close transition, allows valid transition", async () => {
    const tamperedRes = await patchLoanHandler(
      new NextRequest(`http://localhost/api/loans/${TEST_LOAN_ID}`, {
        method: "PATCH",
        body: JSON.stringify({
          outstandingPrincipalPaise: "0",
          status: "closed",
        }),
      }),
      { params: Promise.resolve({ id: TEST_LOAN_ID }) }
    );
    expect(tamperedRes.status).toBe(400);

    mockQueryState.handler = ({ table, op }) => {
      if (table === "loan_accounts" && op === "select") {
        return {
          data: buildSampleLoanRow({ outstanding_principal_paise: "500000" }),
          error: null,
        };
      }
      if (table === "loan_accounts" && op === "update") {
        return {
          data: buildSampleLoanRow({
            outstanding_principal_paise: "500000",
            status: "defaulted",
          }),
          error: null,
        };
      }
      return { data: null, error: null };
    };

    const invalidCloseRes = await patchLoanHandler(
      new NextRequest(`http://localhost/api/loans/${TEST_LOAN_ID}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "closed" }),
      }),
      { params: Promise.resolve({ id: TEST_LOAN_ID }) }
    );
    expect(invalidCloseRes.status).toBe(400);

    const validTransitionRes = await patchLoanHandler(
      new NextRequest(`http://localhost/api/loans/${TEST_LOAN_ID}`, {
        method: "PATCH",
        body: JSON.stringify({
          status: "defaulted",
          reason: "Escalated after 90 DPD",
        }),
      }),
      { params: Promise.resolve({ id: TEST_LOAN_ID }) }
    );
    expect(validTransitionRes.status).toBe(200);
    expect(mockAdminInsertHistory).toHaveBeenCalledTimes(1);
    expect(mockRecordAuditEvent).toHaveBeenCalledTimes(1);
  });
});
