export const COLLECTION_CASE_STATUSES = [
  "open",
  "in_progress",
  "ptp_active",
  "escalated",
  "resolved",
  "closed",
] as const;

export type CollectionCaseStatus = (typeof COLLECTION_CASE_STATUSES)[number];

export const COLLECTION_PRIORITY_CATEGORIES = [
  "low",
  "medium",
  "high",
  "critical",
] as const;

export type CollectionPriorityCategory =
  (typeof COLLECTION_PRIORITY_CATEGORIES)[number];

export const COLLECTION_ACTIVITY_TYPES = [
  "call",
  "sms",
  "whatsapp",
  "email",
  "field_visit",
  "payment_discussion",
  "escalation_review",
  "note",
] as const;

export type CollectionActivityType = (typeof COLLECTION_ACTIVITY_TYPES)[number];

export const COLLECTION_ACTIVITY_OUTCOMES = [
  "contacted",
  "no_answer",
  "callback_requested",
  "promise_made",
  "payment_discussed",
  "dispute_raised",
  "hardship_indicated",
  "broken_promise",
  "refused",
  "other",
] as const;

export type CollectionActivityOutcome =
  (typeof COLLECTION_ACTIVITY_OUTCOMES)[number];

export const COLLECTION_PROMISE_STATUSES = [
  "pending",
  "kept",
  "partially_kept",
  "broken",
  "cancelled",
] as const;

export type CollectionPromiseStatus =
  (typeof COLLECTION_PROMISE_STATUSES)[number];

export interface PriorityFactor {
  code: string;
  label: string;
  points: number;
  detail: string;
}
