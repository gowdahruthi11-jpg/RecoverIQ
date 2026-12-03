import { expect, test } from "@playwright/test";

test.describe("Phase 1 Authentication UI & Protected Routes", () => {
  test("login form validates inputs and toggles password visibility", async ({
    page,
  }) => {
    await page.goto("/login", { waitUntil: "networkidle" });

    const emailInput = page.getByLabel("Work Email");
    const passwordInput = page.getByLabel("Password", { exact: true });
    const toggleBtn = page.getByRole("button", { name: "Show password" });

    await expect(emailInput).toBeVisible();
    await expect(passwordInput).toHaveAttribute("type", "password");

    await toggleBtn.click();
    await expect(passwordInput).toHaveAttribute("type", "text");

    await expect(
      page.getByRole("checkbox", { name: "Remember session" })
    ).toBeChecked();

    await page
      .getByRole("button", { name: "Sign In to Control Plane" })
      .click();
    await expect(page.getByText("Work email is required")).toBeVisible();
  });

  test("navigates to forgot-password flow and validates email", async ({
    page,
  }) => {
    await page.goto("/login", { waitUntil: "networkidle" });
    await page.getByRole("link", { name: "Forgot password?" }).click();
    await expect(page).toHaveURL(/\/forgot-password/);
    await page.waitForLoadState("networkidle");

    await page.getByRole("button", { name: "Send Recovery Link" }).click();
    await expect(page.getByText("Work email is required")).toBeVisible();
  });

  test("protected API routes reject unauthenticated requests with 401", async ({
    request,
  }) => {
    const res = await request.get("/api/admin/users");
    expect(res.status()).toBe(401);
  });
});
