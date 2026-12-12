import { z } from "zod";
import { BORROWER_STATUSES } from "@/types/phase2";

const optionalTrimmedString = (maxLength: number) =>
  z
    .string()
    .trim()
    .max(maxLength)
    .optional()
    .nullable()
    .transform((val) => {
      if (val === undefined) return undefined;
      if (val === null || val.length === 0) return null;
      return val;
    });

export const listBorrowersQuerySchema = z.object({
  search: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  status: z.enum(BORROWER_STATUSES).optional(),
  assignedAgentId: z.string().uuid("Invalid agent filter UUID").optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListBorrowersQuery = z.infer<typeof listBorrowersQuerySchema>;

export const createBorrowerSchema = z.object({
  customerRefNo: z
    .string()
    .trim()
    .min(2, "Customer reference number must be at least 2 characters")
    .max(64, "Customer reference number cannot exceed 64 characters")
    .regex(
      /^[A-Za-z0-9_.-]+$/,
      "Customer reference may only contain letters, numbers, dots, underscores, or hyphens"
    ),
  fullName: z
    .string()
    .trim()
    .min(2, "Full name must be at least 2 characters")
    .max(120, "Full name cannot exceed 120 characters"),
  phone: z
    .string()
    .trim()
    .min(7, "Phone number must be at least 7 characters")
    .max(20, "Phone number cannot exceed 20 characters")
    .regex(/^[+0-9()\-\s]+$/, "Enter a valid phone number"),
  email: z
    .union([
      z.string().trim().toLowerCase().email("Enter a valid email address"),
      z.literal(""),
      z.null(),
    ])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === "" ? null : v)),
  address: optionalTrimmedString(400),
  portalUserId: z.string().uuid("Invalid portal user UUID").nullable().optional(),
  assignedAgentId: z
    .string()
    .uuid("Invalid assigned agent UUID")
    .nullable()
    .optional(),
  status: z.enum(BORROWER_STATUSES).default("active"),
});

export type CreateBorrowerInput = z.infer<typeof createBorrowerSchema>;

export const updateBorrowerSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Full name must be at least 2 characters")
      .max(120, "Full name cannot exceed 120 characters")
      .optional(),
    phone: z
      .string()
      .trim()
      .min(7, "Phone number must be at least 7 characters")
      .max(20, "Phone number cannot exceed 20 characters")
      .regex(/^[+0-9()\-\s]+$/, "Enter a valid phone number")
      .optional(),
    email: z
      .union([
        z.string().trim().toLowerCase().email("Enter a valid email address"),
        z.literal(""),
        z.null(),
      ])
      .optional()
      .transform((v) => (v === undefined ? undefined : v === "" ? null : v)),
    address: optionalTrimmedString(400),
    portalUserId: z
      .string()
      .uuid("Invalid portal user UUID")
      .nullable()
      .optional(),
    assignedAgentId: z
      .string()
      .uuid("Invalid assigned agent UUID")
      .nullable()
      .optional(),
    status: z.enum(BORROWER_STATUSES).optional(),
  })
  .refine(
    (data) =>
      data.fullName !== undefined ||
      data.phone !== undefined ||
      data.email !== undefined ||
      data.address !== undefined ||
      data.portalUserId !== undefined ||
      data.assignedAgentId !== undefined ||
      data.status !== undefined,
    { message: "Provide at least one field to update" }
  );

export type UpdateBorrowerInput = z.infer<typeof updateBorrowerSchema>;

/**
 * Escapes characters with special meaning in PostgREST ILIKE / OR filter expressions.
 */
export function escapePostgrestSearchTerm(raw: string): string {
  return raw.replace(/[%_\\,()]/g, (ch) =>
    ch === "%" || ch === "_" || ch === "\\" ? `\\${ch}` : " "
  );
}
