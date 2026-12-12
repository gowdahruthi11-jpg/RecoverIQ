import { z } from "zod";
import { APP_ROLES, MEMBERSHIP_STATUSES } from "@/types/auth";

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "Work email is required")
    .email("Enter a valid corporate email address"),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters"),
  rememberMe: z.boolean().default(true),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const forgotPasswordSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "Work email is required")
    .email("Enter a valid email address"),
});

export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    password: z
      .string()
      .min(10, "New password must be at least 10 characters")
      .max(128, "Password cannot exceed 128 characters"),
    confirmPassword: z.string().min(1, "Confirm your new password"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const inviteUserSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Email is required")
    .email("Enter a valid email address"),
  fullName: z
    .string()
    .trim()
    .min(2, "Full name must be at least 2 characters")
    .max(120, "Full name is too long"),
  role: z.enum(APP_ROLES),
});

export type InviteUserInput = z.infer<typeof inviteUserSchema>;

export const updateMembershipSchema = z
  .object({
    role: z.enum(APP_ROLES).optional(),
    status: z.enum(MEMBERSHIP_STATUSES).optional(),
  })
  .refine((data) => data.role !== undefined || data.status !== undefined, {
    message: "Provide a role or membership status update",
  });

export type UpdateMembershipInput = z.infer<typeof updateMembershipSchema>;

export const uuidParamSchema = z.string().uuid("Invalid identifier format");

export const auditEventSchema = z.object({
  institutionId: z.string().uuid().nullable().optional(),
  actorUserId: z.string().uuid().nullable().optional(),
  actorRole: z.enum(APP_ROLES).nullable().optional(),
  eventType: z.string().trim().min(2).max(100),
  targetTable: z.string().trim().max(100).nullable().optional(),
  targetId: z.string().uuid().nullable().optional(),
  summary: z.string().trim().min(1).max(500),
  metadata: z.record(z.string(), z.unknown()).optional(),
  ipAddress: z.string().trim().max(64).nullable().optional(),
  userAgent: z.string().trim().max(512).nullable().optional(),
});

export type ValidatedAuditEventInput = z.infer<typeof auditEventSchema>;

/**
 * Ensures post-login or callback redirects stay within the same origin.
 */
export function sanitizeRedirectPath(
  candidate: string | null | undefined,
  fallback = "/dashboard"
): string {
  if (!candidate) return fallback;
  const trimmed = candidate.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) {
    return fallback;
  }
  if (trimmed.includes("\\") || trimmed.startsWith("/\\")) {
    return fallback;
  }
  return trimmed;
}
