import { describe, expect, it } from "vitest";
import {
  forgotPasswordSchema,
  inviteUserSchema,
  loginSchema,
  resetPasswordSchema,
  sanitizeRedirectPath,
  updateMembershipSchema,
} from "./auth";

describe("auth validation schemas", () => {
  it("validates login credentials with rememberMe default", () => {
    const result = loginSchema.safeParse({
      email: "officer@nbfc.in",
      password: "strong-password-123",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.rememberMe).toBe(true);
    }
  });

  it("rejects invalid email and short passwords on login", () => {
    const result = loginSchema.safeParse({
      email: "not-an-email",
      password: "short",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = result.error.flatten().fieldErrors;
      expect(errors.email?.[0]).toBeDefined();
      expect(errors.password?.[0]).toBeDefined();
    }
  });

  it("validates forgot password email", () => {
    expect(
      forgotPasswordSchema.safeParse({ email: "admin@nbfc.in" }).success
    ).toBe(true);
    expect(
      forgotPasswordSchema.safeParse({ email: "bad" }).success
    ).toBe(false);
  });

  it("validates matching reset passwords", () => {
    expect(
      resetPasswordSchema.safeParse({
        password: "NewStrongPassword!2026",
        confirmPassword: "NewStrongPassword!2026",
      }).success
    ).toBe(true);
    expect(
      resetPasswordSchema.safeParse({
        password: "NewStrongPassword!2026",
        confirmPassword: "MismatchPassword!2026",
      }).success
    ).toBe(false);
  });

  it("validates user invite and membership updates", () => {
    expect(
      inviteUserSchema.safeParse({
        email: "agent@nbfc.in",
        fullName: "Rohan Verma",
        role: "agent",
      }).success
    ).toBe(true);

    expect(
      inviteUserSchema.safeParse({
        email: "agent@nbfc.in",
        fullName: "Rohan Verma",
        role: "superadmin",
      }).success
    ).toBe(false);

    expect(updateMembershipSchema.safeParse({}).success).toBe(false);
    expect(updateMembershipSchema.safeParse({ status: "inactive" }).success).toBe(
      true
    );
  });

  it("sanitizes redirect paths to prevent open redirects", () => {
    expect(sanitizeRedirectPath("/accounts")).toBe("/accounts");
    expect(sanitizeRedirectPath("//evil.example.com")).toBe("/dashboard");
    expect(sanitizeRedirectPath("https://evil.example.com")).toBe("/dashboard");
    expect(sanitizeRedirectPath("/\\evil")).toBe("/dashboard");
  });
});
