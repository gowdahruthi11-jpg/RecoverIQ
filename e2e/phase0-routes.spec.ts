import { expect, test } from "@playwright/test";

const PUBLIC_ROUTES = ["/login", "/forgot-password", "/reset-password"];
const PROTECTED_ROUTES = [
  "/dashboard",
  "/accounts",
  "/agents",
  "/policies",
  "/payments",
  "/disputes",
  "/assistance",
  "/audit",
  "/analytics",
  "/admin/users",
];

for (const route of PUBLIC_ROUTES) {
  test(`renders public route ${route} cleanly`, async ({ page }) => {
    const response = await page.goto(route);
    expect(response?.status()).toBeLessThan(400);
    await expect(page.locator("body")).toBeVisible();
  });
}

for (const route of PROTECTED_ROUTES) {
  test(`redirects unauthenticated visitor on ${route} to /login`, async ({
    page,
  }) => {
    await page.goto(route);
    await expect(page).toHaveURL(/\/login/);
  });
}
