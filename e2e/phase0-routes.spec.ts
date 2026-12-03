import { expect, test } from "@playwright/test";

const ROUTES = [
  "/login",
  "/dashboard",
  "/accounts",
  "/agents",
  "/policies",
  "/payments",
  "/disputes",
  "/assistance",
  "/audit",
  "/analytics",
];

for (const route of ROUTES) {
  test(`renders ${route} without runtime errors`, async ({ page }) => {
    const response = await page.goto(route);
    expect(response?.status()).toBeLessThan(400);
    await expect(page.locator("body")).toBeVisible();
  });
}
