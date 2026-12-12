import { z } from "zod";
import {
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  toBigIntPaise,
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
          message: "Payment amount in paise must be greater than zero",
        });
        return z.NEVER;
      }
      return parsed;
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Payment amount must be a valid integer in paise",
      });
      return z.NEVER;
    }
  });

export const listPaymentsQuerySchema = z.object({
  loanId: z.string().uuid("Invalid loan UUID").optional(),
  borrowerId: z.string().uuid("Invalid borrower UUID").optional(),
  status: z.enum(PAYMENT_STATUSES).optional(),
  paymentMethod: z.enum(PAYMENT_METHODS).optional(),
  search: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListPaymentsQuery = z.infer<typeof listPaymentsQuerySchema>;

/**
 * Only pending or under_review records can be created directly; confirmed
 * payments require server-verified transactional confirmation.
 */
export const createPaymentSchema = z
  .object({
    loanId: z.string().uuid("Invalid loan UUID"),
    borrowerId: z.string().uuid("Invalid borrower UUID").optional(),
    amountPaise: positivePaiseSchema,
    paymentDate: z
      .string()
      .trim()
      .refine(
        isValidCalendarDate,
        "Payment date must be a valid YYYY-MM-DD date"
      ),
    paymentMethod: z.enum(PAYMENT_METHODS),
    externalTxRef: z
      .string()
      .trim()
      .max(120, "External transaction reference cannot exceed 120 characters")
      .optional()
      .transform((v) => (v && v.length > 0 ? v : undefined)),
    status: z.enum(["pending", "under_review"]).default("pending"),
  })
  .strict();

export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;

/**
 * Non-final pre-verification updates only. Confirmed and reversed states
 * are strictly disallowed here and require /confirm or /reverse RPCs.
 */
export const updatePaymentStatusSchema = z
  .object({
    status: z.enum(["pending", "under_review", "failed"]).optional(),
    externalTxRef: z
      .string()
      .trim()
      .max(120, "External transaction reference cannot exceed 120 characters")
      .nullable()
      .optional(),
    reason: z.string().trim().min(2).max(250).optional(),
  })
  .strict()
  .refine(
    (data) => data.status !== undefined || data.externalTxRef !== undefined,
    { message: "Provide status or externalTxRef to update" }
  );

export type UpdatePaymentStatusInput = z.infer<typeof updatePaymentStatusSchema>;

const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8, "Idempotency key must be at least 8 characters")
  .max(128, "Idempotency key cannot exceed 128 characters")
  .regex(
    /^[A-Za-z0-9_.:-]+$/,
    "Idempotency key may only contain letters, numbers, dots, colons, underscores, or hyphens"
  );

export const confirmPaymentSchema = z
  .object({
    idempotencyKey: idempotencyKeySchema,
  })
  .strict();

export type ConfirmPaymentInput = z.infer<typeof confirmPaymentSchema>;

export const reversePaymentSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(3, "Reversal reason must be at least 3 characters")
      .max(250, "Reversal reason cannot exceed 250 characters"),
    idempotencyKey: idempotencyKeySchema,
  })
  .strict();

export type ReversePaymentInput = z.infer<typeof reversePaymentSchema>;
