// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { AppRole } from "@/types/auth";

const {
  mockGetUser,
  mockServerClient,
  mockAdminInsertHistory,
  mockRecordAuditEvent,
} = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockServerClient: vi.fn(),
  mockAdminInsertHistory: vi.fn(),
  mockRecordAuditEvent: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: mockServerClient,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: vi.fn(() => ({
    from: () => ({
      insert: mockAdminInsertHistory,
    }),
  })),
}));

vi.mock("@/lib/auth/audit", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/auth/audit")>();
  return {
    ...original,
    recordAuditEvent: mockRecordAuditEvent,
  };
});

import {
  GET as listBorrowersGet,
  POST as createBorrowerPost,
} from "@/app/api/borrowers/route";
import {
  GET as getBorrowerGet,
  PATCH as updateBorrowerPatch,
} from "@/app/api/borrowers/[id]/route";
import {
  buildBorrowerFinancialSummary,
  createBorrowerSchema,
  escapePostgrestSearchTerm,
  listBorrowersQuerySchema,
  updateBorrowerSchema,
} from "@/features/borrowers";

const INST_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const MANAGER_ID = "11111111-1111-4111-8111-111111111101";
const AGENT_ID = "11111111-1111-4111-8111-111111111102";
const EXEC_ID = "11111111-1111-4111-8111-111111111103";
const BORROWER_ID = "22222222-2222-4222-8222-222222222201";
const LOAN_ID = "33333333-3333-4333-8333-333333333301";

function makeQueryBuilder(resolveWith: () => Promise<unknown> | unknown) {
  const builder: Record<string, unknown> = {};
  const chainMethods = [
    "select",
    "insert",
    "update",
    "eq",
    "is",
    "in",
    "not",
    "or",
    "order",
    "range",
    "limit",
    "maybeSingle",
    "single",
  ];
  for (const method of chainMethods) {
    builder[method] = () => builder;
  }
  builder.then = (
    onFulfilled: (val: unknown) => unknown,
    onRejected?: (err: unknown) => unknown
  ) => Promise.resolve(resolveWith()).then(onFulfilled, onRejected);
  return builder;
}

function setupAuthenticatedSession(options: {
  userId: string;
  email: string;
  role: AppRole;
  fromHandler?: (table: string) => unknown;
}) {
  mockGetUser.mockResolvedValue({
    data: { user: { id: options.userId, email: options.email } },
    error: null,
  });

  mockServerClient.mockResolvedValue({
    auth: {
      getUser: mockGetUser,
    },
    from: (table: string) => {
      if (table === "user_profiles") {
        return makeQueryBuilder(() => ({
          data: {
            id: options.userId,
            email: options.email,
            full_name: "Test Operator",
            default_institution_id: INST_A,
            is_active: true,
          },
        }));
      }
      if (table === "institution_memberships") {
        return {
          select: () => ({
            eq: (_col: string, val: string) => {
              // getAuthContext queries eq("user_id", ...).eq("status","active").order(...)
              if (_col === "user_id") {
                return {
                  eq: () => ({
                    order: async () => ({
                      data: [
                        {
                          id: "mem-auth",
                          institution_id: INST_A,
                          role: options.role,
                          status: "active",
                          institutions: {
                            id: INST_A,
                            name: "NBFC A",
                            code: "NBFC-A",
                          },
                        },
                      ],
                    }),
                  }),
                };
              }
              // verifyMemberRoleInInstitution queries eq("institution_id", ...)
              return makeQueryBuilder(() => ({
                data: { id: `mem-${val}` },
              }));
            },
          }),
        };
      }

      if (options.fromHandler) {
        return options.fromHandler(table);
      }

      return makeQueryBuilder(() => ({ data: null, error: null }));
    },
  });
}

describe("Borrower management validation & BigInt financial summary", () => {
  it("validates borrower creation, updates, and query parameters", () => {
    expect(
      createBorrowerSchema.safeParse({
        customerRefNo: "CUST-001",
        fullName: "Aarav Sharma",
        phone: "+91 98765 43210",
        email: "Aarav@Example.IN",
      }).success
    ).toBe(true);

    expect(
      createBorrowerSchema.safeParse({
        customerRefNo: "BAD REF WITH SPACES!",
        fullName: "A",
        phone: "12",
      }).success
    ).toBe(false);

    expect(updateBorrowerSchema.safeParse({}).success).toBe(false);
    expect(
      listBorrowersQuerySchema.safeParse({ page: "2", pageSize: "25" }).success
    ).toBe(true);
    expect(escapePostgrestSearchTerm("test%_,()")).toBe("test\\%\\_   ");
  });

  it("computes financial summaries with exact BigInt arithmetic above MAX_SAFE_INTEGER", () => {
    const summary = buildBorrowerFinancialSummary({
      loans: [
        {
          id: LOAN_ID,
          status: "active",
          principal_paise: "900719925474099300",
          outstanding_principal_paise: "900719925474099200",
        },
        {
          id: "33333333-3333-4333-8333-333333333302",
          status: "closed",
          principal_paise: 100000,
          outstanding_principal_paise: 0,
        },
      ],
      delinquencies: [
        {
          loan_id: LOAN_ID,
          status: "active",
          dpd: 42,
          total_overdue_paise: 250500,
        },
      ],
      confirmedPayments: [
        { amount_paise: 100, status: "confirmed" },
        { amount_paise: 50000, status: "pending" },
      ],
    });

    expect(summary.totalLoans).toBe(2);
    expect(summary.activeLoans).toBe(1);
    expect(summary.overdueLoans).toBe(1);
    expect(summary.totalPrincipalPaise).toBe("900719925474199300");
    expect(summary.totalOutstandingPrincipalPaise).toBe("900719925474099200");
    expect(summary.totalOverduePaise).toBe("250500");
    expect(summary.confirmedPaymentsPaise).toBe("100");
    expect(summary.maxDpd).toBe(42);
  });
});

describe("Borrower management API endpoints (/api/borrowers)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAdminInsertHistory.mockResolvedValue({ error: null });
    mockRecordAuditEvent.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("rejects unauthenticated requests and denies executive PII access", async () => {
    mockServerClient.mockResolvedValueOnce({
      auth: {
        getUser: async () => ({ data: { user: null }, error: null }),
      },
    });
    const unauthRes = await listBorrowersGet(
      new NextRequest("http://localhost:3000/api/borrowers")
    );
    expect(unauthRes.status).toBe(401);

    setupAuthenticatedSession({
      userId: EXEC_ID,
      email: "exec@nbfc-a.in",
      role: "executive",
    });

    const execListRes = await listBorrowersGet(
      new NextRequest("http://localhost:3000/api/borrowers")
    );
    expect(execListRes.status).toBe(403);

    const execDetailRes = await getBorrowerGet(
      new NextRequest(`http://localhost:3000/api/borrowers/${BORROWER_ID}`),
      { params: Promise.resolve({ id: BORROWER_ID }) }
    );
    expect(execDetailRes.status).toBe(403);
  });

  it("prevents agents and borrowers from creating or modifying borrowers", async () => {
    setupAuthenticatedSession({
      userId: AGENT_ID,
      email: "agent@nbfc-a.in",
      role: "agent",
    });

    const createRes = await createBorrowerPost(
      new NextRequest("http://localhost:3000/api/borrowers", {
        method: "POST",
        body: JSON.stringify({
          customerRefNo: "CUST-99",
          fullName: "Blocked Borrower",
          phone: "+919999999999",
        }),
      })
    );
    expect(createRes.status).toBe(403);

    const patchRes = await updateBorrowerPatch(
      new NextRequest(`http://localhost:3000/api/borrowers/${BORROWER_ID}`, {
        method: "PATCH",
        body: JSON.stringify({ fullName: "Tamper" }),
      }),
      { params: Promise.resolve({ id: BORROWER_ID }) }
    );
    expect(patchRes.status).toBe(403);
  });

  it("registers a borrower, assigns an agent via account_assignments, and writes audit_events", async () => {
    const insertedBorrower = {
      id: BORROWER_ID,
      institution_id: INST_A,
      portal_user_id: null,
      customer_ref_no: "CUST-101",
      full_name: "Priya Nair",
      phone: "+919820011223",
      email: "priya@example.in",
      address: "Bengaluru, KA",
      status: "active",
      created_at: "2026-12-11T10:00:00Z",
      updated_at: "2026-12-11T10:00:00Z",
    };

    const assignmentInsertSpy = vi.fn();
    let borrowerQueryStep = 0;

    setupAuthenticatedSession({
      userId: MANAGER_ID,
      email: "manager@nbfc-a.in",
      role: "manager",
      fromHandler: (table: string) => {
        if (table === "borrower_accounts") {
          borrowerQueryStep += 1;
          if (borrowerQueryStep === 1) {
            return makeQueryBuilder(() => ({ data: null }));
          }
          return makeQueryBuilder(() => ({
            data: insertedBorrower,
            error: null,
          }));
        }
        if (table === "account_assignments") {
          return {
            select: () => makeQueryBuilder(() => ({ data: [], error: null })),
            insert: (payload: unknown) => {
              assignmentInsertSpy(payload);
              return Promise.resolve({ error: null });
            },
          };
        }
        return makeQueryBuilder(() => ({ data: [], error: null }));
      },
    });

    const req = new NextRequest("http://localhost:3000/api/borrowers", {
      method: "POST",
      body: JSON.stringify({
        customerRefNo: "CUST-101",
        fullName: "Priya Nair",
        phone: "+919820011223",
        email: "priya@example.in",
        address: "Bengaluru, KA",
        assignedAgentId: AGENT_ID,
      }),
    });

    const res = await createBorrowerPost(req);
    const body = (await res.json()) as {
      borrower: { id: string; customerRefNo: string };
    };

    expect(res.status).toBe(201);
    expect(body.borrower.customerRefNo).toBe("CUST-101");
    expect(assignmentInsertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        institution_id: INST_A,
        borrower_account_id: BORROWER_ID,
        agent_user_id: AGENT_ID,
        account_reference: "CUST-101",
      })
    );
    expect(mockAdminInsertHistory).toHaveBeenCalledTimes(1);
    expect(mockRecordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        institutionId: INST_A,
        eventType: "borrower.created",
        targetId: BORROWER_ID,
      })
    );
  });

  it("rejects duplicate customer_ref_no with 409 Conflict", async () => {
    setupAuthenticatedSession({
      userId: MANAGER_ID,
      email: "manager@nbfc-a.in",
      role: "manager",
      fromHandler: () => makeQueryBuilder(() => ({ data: { id: BORROWER_ID } })),
    });

    const req = new NextRequest("http://localhost:3000/api/borrowers", {
      method: "POST",
      body: JSON.stringify({
        customerRefNo: "CUST-101",
        fullName: "Duplicate Borrower",
        phone: "+919820011223",
      }),
    });

    const res = await createBorrowerPost(req);
    expect(res.status).toBe(409);
  });

  it("returns 404 for cross-institution or missing borrower on PATCH and GET", async () => {
    setupAuthenticatedSession({
      userId: MANAGER_ID,
      email: "manager@nbfc-a.in",
      role: "manager",
      fromHandler: () => makeQueryBuilder(() => ({ data: null, error: null })),
    });

    const getRes = await getBorrowerGet(
      new NextRequest(`http://localhost:3000/api/borrowers/${BORROWER_ID}`),
      { params: Promise.resolve({ id: BORROWER_ID }) }
    );
    expect(getRes.status).toBe(404);

    const patchRes = await updateBorrowerPatch(
      new NextRequest(`http://localhost:3000/api/borrowers/${BORROWER_ID}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "inactive" }),
      }),
      { params: Promise.resolve({ id: BORROWER_ID }) }
    );
    expect(patchRes.status).toBe(404);
  });
});
