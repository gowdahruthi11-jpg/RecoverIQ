import { expect, test } from "@playwright/test";

test.describe("Phase 3 Collections Protected Routes & API Security", () => {
  const protectedPages = [
    "/collections",
    "/collections/11111111-1111-4111-8111-111111111111",
  ];

  for (const route of protectedPages) {
    test(`redirects unauthenticated visitor on ${route} to /login`, async ({
      page,
    }) => {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await expect(page).toHaveURL(/\/login/);
    });
  }

  test("rejects unauthenticated requests to all Phase 3 API endpoints with 401", async ({
    request,
  }) => {
    const sampleId = "11111111-1111-4111-8111-111111111111";
    const endpoints = [
      { method: "GET", url: "/api/collections/cases" },
      { method: "POST", url: "/api/collections/cases" },
      { method: "POST", url: "/api/collections/cases/prioritize" },
      { method: "GET", url: `/api/collections/cases/${sampleId}` },
      { method: "POST", url: `/api/collections/cases/${sampleId}/assign` },
      { method: "GET", url: `/api/collections/cases/${sampleId}/activities` },
      { method: "GET", url: "/api/collections/promises" },
      { method: "GET", url: "/api/collections/agents/workload" },
      { method: "GET", url: "/api/collections/assignments" },
      { method: "GET", url: "/api/collections/executive-summary" },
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
