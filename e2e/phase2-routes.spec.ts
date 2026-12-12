import { expect, test } from "@playwright/test";

test.describe("Phase 2 Protected Routes & API Security", () => {
  const protectedPages = [
    "/borrowers",
    "/borrowers/11111111-1111-4111-8111-111111111111",
    "/loans",
    "/loans/11111111-1111-4111-8111-111111111111",
    "/delinquency",
  ];

  for (const route of protectedPages) {
    test(`redirects unauthenticated visitor on ${route} to /login`, async ({
      page,
    }) => {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await expect(page).toHaveURL(/\/login/);
    });
  }

  test("rejects unauthenticated requests to all Phase 2 API endpoints with 401", async ({
    request,
  }) => {
    const endpoints = [
      { method: "GET", url: "/api/borrowers" },
      { method: "GET", url: "/api/loans" },
      {
        method: "GET",
        url: "/api/loans/11111111-1111-4111-8111-111111111111/schedule",
      },
      { method: "GET", url: "/api/payments" },
      { method: "GET", url: "/api/delinquency" },
      { method: "POST", url: "/api/delinquency/recalculate" },
    ];

    for (const ep of endpoints) {
      const response =
        ep.method === "POST"
          ? await request.post(ep.url, { data: {} })
          : await request.get(ep.url);
      expect(response.status()).toBe(401);
    }
  });
});
