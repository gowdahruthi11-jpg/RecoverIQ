export const BORROWER_STATUSES = [
  "active",
  "inactive",
  "closed",
  "suspended",
] as const;

export type BorrowerStatus = (typeof BORROWER_STATUSES)[number];

export const LOAN_STATUSES = [
  "draft",
  "active",
  "closed",
  "settled",
  "written_off",
  "defaulted",
] as const;

export type LoanStatus = (typeof LOAN_STATUSES)[number];

export const REPAYMENT_STATUSES = [
  "upcoming",
  "due",
  "partially_paid",
  "paid",
  "overdue",
  "cancelled",
] as const;

export type RepaymentStatus = (typeof REPAYMENT_STATUSES)[number];

export const PAYMENT_STATUSES = [
  "pending",
  "confirmed",
  "failed",
  "reversed",
  "under_review",
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_METHODS = [
  "upi",
  "neft",
  "rtgs",
  "imps",
  "nach",
  "cheque",
  "cash",
  "bank_transfer",
  "other",
] as const;

export type PaymentMethodType = (typeof PAYMENT_METHODS)[number];

export const DELINQUENCY_STATUSES = [
  "active",
  "resolved",
  "escalated",
  "closed",
] as const;

export type DelinquencyStatus = (typeof DELINQUENCY_STATUSES)[number];

export const STATE_HISTORY_ENTITY_TYPES = [
  "borrower_account",
  "loan_account",
  "loan_repayment_schedule",
  "loan_payment",
  "delinquency_episode",
  "collection_case",
  "collection_promise",
] as const;

export type StateHistoryEntityType =
  (typeof STATE_HISTORY_ENTITY_TYPES)[number];

/**
 * Integer minor-unit (paise) representation.
 * Supports bigint or integer string/safe-integer number to avoid JS IEEE-754 precision loss.
 */
export type PaiseInput = bigint | number | string;

/**
 * Converts a paise input (bigint, decimal integer string, or safe integer number)
 * into an exact BigInt without floating-point rounding.
 */
export function toBigIntPaise(value: PaiseInput): bigint {
  if (typeof value === "bigint") {
    return value;
  }

  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) {
      throw new Error(
        `Unsafe integer paise value (${value}); pass bigint or decimal string instead.`
      );
    }
    return BigInt(value);
  }

  const trimmed = value.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    throw new Error(`Invalid integer paise string: "${value}"`);
  }
  return BigInt(trimmed);
}
