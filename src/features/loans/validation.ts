import { z } from "zod";
import {
  LOAN_STATUSES,
  REPAYMENT_STATUSES,
  toBigIntPaise,
  type LoanStatus,
} from "@/types/phase2";

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

function isValidCalendarDate(isoDate: string): boolean {
  if (!isoDateRegex.test(isoDate)) return false;
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

const positivePaiseSchema = z
  .union([z.bigint(), z.number().int().safe(), z.string().trim().regex(/^\d+$/)])
  .transform((val, ctx) => {
    try {
      const parsed = toBigIntPaise(val);
      if (parsed <= BigInt(0)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Amount in paise must be greater than zero",
        });
        return z.NEVER;
      }
      return parsed;
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Amount must be a valid integer in paise",
      });
      return z.NEVER;
    }
  });

const nonNegativePaiseSchema = z
  .union([z.bigint(), z.number().int().safe(), z.string().trim().regex(/^\d+$/)])
  .transform((val, ctx) => {
    try {
      const parsed = toBigIntPaise(val);
      if (parsed < BigInt(0)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Amount in paise cannot be negative",
        });
        return z.NEVER;
      }
      return parsed;
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Amount must be a valid integer in paise",
      });
      return z.NEVER;
    }
  });

export const listLoansQuerySchema = z.object({
  search: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  status: z.enum(LOAN_STATUSES).optional(),
  borrowerId: z.string().uuid("Invalid borrower UUID").optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListLoansQuery = z.infer<typeof listLoansQuerySchema>;

export const createLoanSchema = z
  .object({
    borrowerId: z.string().uuid("Invalid borrower UUID"),
    loanAccountNumber: z
      .string()
      .trim()
      .min(3, "Loan account number must be at least 3 characters")
      .max(64, "Loan account number cannot exceed 64 characters")
      .regex(
        /^[A-Za-z0-9_.-]+$/,
        "Loan account number may only contain letters, numbers, dots, underscores, or hyphens"
      ),
    productType: z
      .string()
      .trim()
      .min(2, "Product type must be at least 2 characters")
      .max(80, "Product type cannot exceed 80 characters"),
    principalPaise: positivePaiseSchema,
    interestRateBps: z
      .number()
      .int("Interest rate (bps) must be an integer")
      .min(0, "Interest rate cannot be negative")
      .max(100000, "Interest rate cannot exceed 100000 bps"),
    tenureMonths: z
      .number()
      .int("Tenure must be an integer")
      .min(1, "Tenure must be at least 1 month")
      .max(600, "Tenure cannot exceed 600 months"),
    emiAmountPaise: nonNegativePaiseSchema.optional(),
    startDate: z
      .string()
      .trim()
      .refine(isValidCalendarDate, "Start date must be a valid YYYY-MM-DD date"),
    maturityDate: z
      .string()
      .trim()
      .refine(
        isValidCalendarDate,
        "Maturity date must be a valid YYYY-MM-DD date"
      )
      .optional(),
    status: z.enum(["draft", "active"]).default("active"),
  })
  .refine(
    (data) => !data.maturityDate || data.maturityDate >= data.startDate,
    {
      message: "Maturity date must be on or after start date",
      path: ["maturityDate"],
    }
  );

export type CreateLoanInput = z.infer<typeof createLoanSchema>;

/**
 * Strict schema for PATCH /api/loans/[id]: rejects direct modifications to
 * principal, outstanding balance, interest rate, tenure, EMI, or tenant/borrower links.
 */
export const updateLoanSchema = z
  .object({
    productType: z
      .string()
      .trim()
      .min(2, "Product type must be at least 2 characters")
      .max(80, "Product type cannot exceed 80 characters")
      .optional(),
    status: z.enum(LOAN_STATUSES).optional(),
    reason: z.string().trim().min(2).max(250).optional(),
  })
  .strict()
  .refine(
    (data) => data.productType !== undefined || data.status !== undefined,
    { message: "Provide productType or status to update" }
  );

export type UpdateLoanInput = z.infer<typeof updateLoanSchema>;

const ALLOWED_LOAN_TRANSITIONS: Record<LoanStatus, ReadonlyArray<LoanStatus>> = {
  draft: ["active", "closed"],
  active: ["closed", "settled", "written_off", "defaulted"],
  defaulted: ["active", "settled", "written_off", "closed"],
  settled: [],
  written_off: [],
  closed: [],
};

export function validateLoanStatusTransition(params: {
  currentStatus: LoanStatus;
  nextStatus: LoanStatus;
  outstandingPrincipalPaise: bigint;
}): { ok: true } | { ok: false; error: string } {
  const { currentStatus, nextStatus, outstandingPrincipalPaise } = params;

  if (currentStatus === nextStatus) {
    return { ok: true };
  }

  const allowed = ALLOWED_LOAN_TRANSITIONS[currentStatus];
  if (!allowed.includes(nextStatus)) {
    return {
      ok: false,
      error: `Transition from "${currentStatus}" to "${nextStatus}" is not permitted`,
    };
  }

  if (nextStatus === "closed" && outstandingPrincipalPaise > BigInt(0)) {
    return {
      ok: false,
      error:
        "Cannot mark loan as closed while outstanding principal remains; record confirmed payments or use settled/written_off",
    };
  }

  return { ok: true };
}

export const listScheduleQuerySchema = z.object({
  status: z.enum(REPAYMENT_STATUSES).optional(),
});

export type ListScheduleQuery = z.infer<typeof listScheduleQuerySchema>;

export const generateScheduleSchema = z
  .object({
    firstDueDate: z
      .string()
      .trim()
      .refine(
        isValidCalendarDate,
        "First due date must be a valid YYYY-MM-DD date"
      )
      .optional(),
    asOfDate: z
      .string()
      .trim()
      .refine(isValidCalendarDate, "asOfDate must be a valid YYYY-MM-DD date")
      .optional(),
  })
  .strict();

export type GenerateScheduleInput = z.infer<typeof generateScheduleSchema>;
