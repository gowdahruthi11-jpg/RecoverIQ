import { z } from "zod";
import { toBigIntPaise } from "@/types/phase2";
import {
  COLLECTION_ACTIVITY_OUTCOMES,
  COLLECTION_ACTIVITY_TYPES,
  COLLECTION_CASE_STATUSES,
  COLLECTION_PRIORITY_CATEGORIES,
  COLLECTION_PROMISE_STATUSES,
  type CollectionCaseStatus,
} from "@/types/phase3";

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

const isoDateTimeSchema = z
  .string()
  .trim()
  .refine((val) => !Number.isNaN(Date.parse(val)), {
    message: "Must be a valid ISO-8601 timestamp",
  });

export const listCollectionCasesQuerySchema = z.object({
  status: z.enum(COLLECTION_CASE_STATUSES).optional(),
  priorityCategory: z.enum(COLLECTION_PRIORITY_CATEGORIES).optional(),
  assignedAgentId: z.string().uuid("Invalid agent UUID").optional(),
  loanId: z.string().uuid("Invalid loan UUID").optional(),
  borrowerId: z.string().uuid("Invalid borrower UUID").optional(),
  search: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListCollectionCasesQuery = z.infer<
  typeof listCollectionCasesQuerySchema
>;

export const createCollectionCaseSchema = z
  .object({
    delinquencyEpisodeId: z.string().uuid("Invalid delinquency episode UUID"),
    caseNumber: z
      .string()
      .trim()
      .min(3, "Case number must be at least 3 characters")
      .max(64, "Case number cannot exceed 64 characters")
      .regex(
        /^[A-Za-z0-9_.-]+$/,
        "Case number may only contain letters, numbers, dots, underscores, or hyphens"
      )
      .optional(),
    assignedAgentId: z.string().uuid("Invalid agent UUID").nullable().optional(),
    status: z.enum(["open", "in_progress"]).default("open"),
    nextFollowUpAt: isoDateTimeSchema.nullable().optional(),
    resolutionNotes: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

export type CreateCollectionCaseInput = z.infer<
  typeof createCollectionCaseSchema
>;

/**
 * Strict PATCH schema for collection_cases.
 * Rejects direct tampering with assignedAgentId (requires /assign RPC),
 * loan/borrower/episode links, or priority/overdue snapshots.
 */
export const updateCollectionCaseSchema = z
  .object({
    status: z.enum(COLLECTION_CASE_STATUSES).optional(),
    nextFollowUpAt: isoDateTimeSchema.nullable().optional(),
    resolutionNotes: z.string().trim().max(500).nullable().optional(),
    reason: z.string().trim().min(3).max(250).optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.status !== undefined ||
      data.nextFollowUpAt !== undefined ||
      data.resolutionNotes !== undefined,
    { message: "Provide status, nextFollowUpAt, or resolutionNotes to update" }
  );

export type UpdateCollectionCaseInput = z.infer<
  typeof updateCollectionCaseSchema
>;

export const reopenCollectionCaseSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(3, "Reopen reason must be at least 3 characters")
      .max(250, "Reopen reason cannot exceed 250 characters"),
  })
  .strict();

export type ReopenCollectionCaseInput = z.infer<
  typeof reopenCollectionCaseSchema
>;

const ALLOWED_CASE_TRANSITIONS: Record<
  CollectionCaseStatus,
  ReadonlyArray<CollectionCaseStatus>
> = {
  open: ["in_progress", "escalated"],
  in_progress: ["ptp_active", "escalated", "resolved"],
  ptp_active: ["in_progress", "escalated", "resolved"],
  escalated: ["in_progress", "resolved"],
  resolved: ["closed"],
  closed: [],
};

export function validateCollectionCaseTransition(params: {
  currentStatus: CollectionCaseStatus;
  nextStatus: CollectionCaseStatus;
  hasOpenDelinquency: boolean;
}): { ok: true } | { ok: false; error: string } {
  const { currentStatus, nextStatus, hasOpenDelinquency } = params;

  if (currentStatus === nextStatus) {
    return { ok: true };
  }

  if (
    currentStatus === "resolved" &&
    (nextStatus === "open" || nextStatus === "in_progress")
  ) {
    return {
      ok: false,
      error:
        "Resolved collection cases must be reopened through the controlled POST /api/collections/cases/[id]/reopen workflow",
    };
  }

  const allowed = ALLOWED_CASE_TRANSITIONS[currentStatus];
  if (!allowed.includes(nextStatus)) {
    return {
      ok: false,
      error: `Collection case transition from "${currentStatus}" to "${nextStatus}" is not permitted`,
    };
  }

  if (nextStatus === "resolved" && hasOpenDelinquency) {
    return {
      ok: false,
      error:
        "Cannot resolve collection case while active or escalated delinquency remains on the loan",
    };
  }

  return { ok: true };
}

export const listActivitiesQuerySchema = z.object({
  activityType: z.enum(COLLECTION_ACTIVITY_TYPES).optional(),
  outcome: z.enum(COLLECTION_ACTIVITY_OUTCOMES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListActivitiesQuery = z.infer<typeof listActivitiesQuerySchema>;

export const createCollectionActivitySchema = z
  .object({
    activityType: z.enum(COLLECTION_ACTIVITY_TYPES),
    outcome: z.enum(COLLECTION_ACTIVITY_OUTCOMES),
    borrowerResponse: z.string().trim().max(500).nullable().optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
    contactedAt: isoDateTimeSchema.optional(),
    nextFollowUpAt: isoDateTimeSchema.nullable().optional(),
    correctsActivityId: z
      .string()
      .uuid("Invalid correction activity UUID")
      .nullable()
      .optional(),
  })
  .strict();

export type CreateCollectionActivityInput = z.infer<
  typeof createCollectionActivitySchema
>;

export const listPromisesQuerySchema = z.object({
  caseId: z.string().uuid("Invalid case UUID").optional(),
  loanId: z.string().uuid("Invalid loan UUID").optional(),
  borrowerId: z.string().uuid("Invalid borrower UUID").optional(),
  status: z.enum(COLLECTION_PROMISE_STATUSES).optional(),
  overdueOnly: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListPromisesQuery = z.infer<typeof listPromisesQuerySchema>;

export const createPromiseSchema = z
  .object({
    caseId: z.string().uuid("Invalid collection case UUID"),
    promisedAmountPaise: positivePaiseSchema,
    promisedDate: z
      .string()
      .trim()
      .refine(
        isValidCalendarDate,
        "Promised date must be a valid YYYY-MM-DD date"
      ),
    followUpAction: z.string().trim().max(250).nullable().optional(),
  })
  .strict();

export type CreatePromiseInput = z.infer<typeof createPromiseSchema>;

/**
 * Direct fulfilment statuses (`kept`, `partially_kept`) and `fulfilledAmountPaise`
 * are strictly disallowed here; allocations require POST .../allocate RPC.
 */
export const updatePromiseSchema = z
  .object({
    status: z.enum(["pending", "broken", "cancelled"]).optional(),
    promisedDate: z
      .string()
      .trim()
      .refine(
        isValidCalendarDate,
        "Promised date must be a valid YYYY-MM-DD date"
      )
      .optional(),
    followUpAction: z.string().trim().max(250).nullable().optional(),
    reason: z.string().trim().min(3).max(250).optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.status !== undefined ||
      data.promisedDate !== undefined ||
      data.followUpAction !== undefined,
    { message: "Provide status, promisedDate, or followUpAction to update" }
  );

export type UpdatePromiseInput = z.infer<typeof updatePromiseSchema>;

export const allocatePromisePaymentSchema = z
  .object({
    paymentId: z.string().uuid("Invalid payment UUID"),
    amountPaise: positivePaiseSchema,
    idempotencyKey: z
      .string()
      .trim()
      .min(8, "Idempotency key must be at least 8 characters")
      .max(128, "Idempotency key cannot exceed 128 characters")
      .regex(
        /^[A-Za-z0-9_.:-]+$/,
        "Idempotency key may only contain letters, numbers, dots, colons, underscores, or hyphens"
      ),
  })
  .strict();

export type AllocatePromisePaymentInput = z.infer<
  typeof allocatePromisePaymentSchema
>;

export const prioritizeCasesSchema = z
  .object({
    caseId: z.string().uuid("Invalid collection case UUID").optional(),
    asOfDate: z
      .string()
      .trim()
      .refine(isValidCalendarDate, "asOfDate must be a valid YYYY-MM-DD date")
      .optional(),
  })
  .strict();

export type PrioritizeCasesInput = z.infer<typeof prioritizeCasesSchema>;

export const assignCollectionCaseSchema = z
  .object({
    toAgentId: z.string().uuid("Invalid target agent UUID").nullable(),
    reason: z
      .string()
      .trim()
      .min(3, "Assignment reason must be at least 3 characters")
      .max(250, "Assignment reason cannot exceed 250 characters"),
  })
  .strict();

export type AssignCollectionCaseInput = z.infer<
  typeof assignCollectionCaseSchema
>;

export const agentWorkloadQuerySchema = z.object({
  caseId: z.string().uuid("Invalid collection case UUID").optional(),
  excludeCurrentAgent: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v !== "false"),
});

export type AgentWorkloadQuery = z.infer<typeof agentWorkloadQuerySchema>;

export const listAssignmentHistoryQuerySchema = z.object({
  caseId: z.string().uuid("Invalid collection case UUID").optional(),
  agentId: z.string().uuid("Invalid agent UUID").optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListAssignmentHistoryQuery = z.infer<
  typeof listAssignmentHistoryQuerySchema
>;
