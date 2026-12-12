import { z } from "zod";
import { DELINQUENCY_STATUSES, type DelinquencyStatus } from "@/types/phase2";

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

export const listDelinquencyQuerySchema = z.object({
  status: z.enum(DELINQUENCY_STATUSES).optional(),
  loanId: z.string().uuid("Invalid loan UUID").optional(),
  borrowerId: z.string().uuid("Invalid borrower UUID").optional(),
  minDpd: z.coerce.number().int().min(0).max(10000).optional(),
  search: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListDelinquencyQuery = z.infer<typeof listDelinquencyQuerySchema>;

export const recalculateDelinquencySchema = z
  .object({
    loanId: z.string().uuid("Invalid loan UUID").optional(),
    asOfDate: z
      .string()
      .trim()
      .refine(isValidCalendarDate, "asOfDate must be a valid YYYY-MM-DD date")
      .optional(),
  })
  .strict();

export type RecalculateDelinquencyInput = z.infer<
  typeof recalculateDelinquencySchema
>;

export const updateDelinquencyStatusSchema = z
  .object({
    status: z.enum(DELINQUENCY_STATUSES),
    reason: z
      .string()
      .trim()
      .min(3, "Reason must be at least 3 characters")
      .max(250, "Reason cannot exceed 250 characters"),
    resolutionDate: z
      .string()
      .trim()
      .refine(
        isValidCalendarDate,
        "resolutionDate must be a valid YYYY-MM-DD date"
      )
      .optional(),
  })
  .strict();

export type UpdateDelinquencyStatusInput = z.infer<
  typeof updateDelinquencyStatusSchema
>;

const ALLOWED_MANUAL_DELINQUENCY_TRANSITIONS: Record<
  DelinquencyStatus,
  ReadonlyArray<DelinquencyStatus>
> = {
  active: ["escalated", "closed"],
  escalated: ["active", "closed"],
  resolved: ["closed"],
  closed: [],
};

export function validateManualDelinquencyTransition(params: {
  currentStatus: DelinquencyStatus;
  nextStatus: DelinquencyStatus;
  totalOverduePaise: bigint;
}): { ok: true } | { ok: false; error: string } {
  const { currentStatus, nextStatus, totalOverduePaise } = params;

  if (currentStatus === nextStatus) {
    return { ok: true };
  }

  const allowed = ALLOWED_MANUAL_DELINQUENCY_TRANSITIONS[currentStatus];
  if (!allowed.includes(nextStatus)) {
    return {
      ok: false,
      error: `Manual transition from "${currentStatus}" to "${nextStatus}" is not permitted; use recalculation for automated resolution`,
    };
  }

  if (nextStatus === "closed" && totalOverduePaise > BigInt(0)) {
    return {
      ok: false,
      error:
        "Cannot close delinquency episode while overdue balance remains; resolve overdue installments or settle/write off the loan first",
    };
  }

  return { ok: true };
}
