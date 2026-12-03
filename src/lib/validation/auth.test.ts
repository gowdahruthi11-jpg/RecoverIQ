import { describe, expect, it } from "vitest";
import { loginSchema } from "./auth";

describe("loginSchema", () => {
  it("accepts valid corporate credentials", () => {
    const result = loginSchema.safeParse({
      email: "officer@nbfc.in",
      password: "strong-password-123",
    });
    expect(result.success).toBe(true);
  });

  it("rejects invalid email and short passwords", () => {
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
});
