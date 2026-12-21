import { expect, test } from "@playwright/test";

test("missing-score digest and inbound sync crons reject missing credentials", async ({
  request,
}) => {
  expect((await request.get("/api/internal/ops/missing-score-digest")).status()).toBe(403);
  expect(
    (
      await request.get("/api/internal/ops/missing-score-digest", {
        headers: { Authorization: "Bearer wrong" },
      })
    ).status(),
  ).toBe(403);
  expect((await request.get("/api/internal/scores/inbound-sync")).status()).toBe(403);
  expect(
    (
      await request.get("/api/internal/scores/inbound-sync", {
        headers: { Authorization: "Bearer e2e-notes-cron-secret" },
      })
    ).status(),
  ).toBe(200);
  expect(
    (
      await request.get("/api/internal/ops/missing-score-digest", {
        headers: { Authorization: "Bearer e2e-notes-cron-secret" },
      })
    ).status(),
  ).toBe(200);
});
