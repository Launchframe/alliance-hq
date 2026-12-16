import { expect, test, type Page, type Route } from "@playwright/test";

test.describe.configure({ timeout: 120_000 });

import { playwrightAuthCookies, getE2eSql } from "./fixtures/db";
import { createNativeVsScenario } from "./fixtures/vs-evidence";

async function fulfillUpload(route: Route, jobId: string) {
  await route.fulfill({
    json: { ok: true, jobId, status: "pending_approval", message: "Uploaded." },
  });
}

async function installBatchRoutes(page: Page) {
  let uploads = 0;
  await page.route("**/api/tools/video-upload", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== "POST" || !url.pathname.endsWith("/api/tools/video-upload")) {
      await route.continue();
      return;
    }
    uploads += 1;
    await fulfillUpload(route, `vs-week-batch-${uploads}`);
  });
  await page.route("**/api/tools/video-upload/init", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    uploads += 1;
    await route.fulfill({
      json: {
        mode: "r2_put",
        jobId: `vs-week-batch-${uploads}`,
        putUrl: "http://127.0.0.1/vs-week-batch-put",
        contentType: "video/mp4",
      },
    });
  });
  await page.route("**/vs-week-batch-put", async (route) => {
    await route.fulfill({ status: 200, body: "" });
  });
  await page.route("**/api/tools/video-upload/complete", async (route) => {
    const body = route.request().postDataJSON() as { jobId?: string };
    await fulfillUpload(route, body.jobId ?? "vs-week-batch-complete");
  });
  const probes = [
    { status: "detected", dayNumber: 1, frameIndex: 4, timestampSeconds: 1 },
    { status: "undetected", dayNumber: null, frameIndex: 4, timestampSeconds: 1 },
    { status: "detected", dayNumber: 1, frameIndex: 4, timestampSeconds: 1 },
  ];
  let detects = 0;
  await page.route("**/detect-vs-day", async (route) => {
    const probe = probes[Math.min(detects, probes.length - 1)];
    detects += 1;
    await route.fulfill({ json: { probe } });
  });
  await page.route("**/api/vs-performance/capture/daily-batch", async (route) => {
    const day = route.request().headers()["x-test-shot"] === "miss" ? null : 5;
    if (day == null) {
      await route.fulfill({ status: 422, json: { code: "not_duel_themes" } });
      return;
    }
    await route.fulfill({
      json: {
        candidate: {
          kind: "daily_totals",
          day: 5,
          left: { server: null, tag: "LFgo", name: null },
          right: { server: null, tag: "UniD", name: null },
          leftScore: "10",
          rightScore: "20",
          leftPoints: null,
          rightPoints: null,
          dayResults: [],
          ongoing: false,
          partial: false,
        },
        leftLabel: "defeat",
        rightLabel: "victory",
      },
    });
  });
  await page.route("**/api/tools/video-upload/day-coverage**", async (route) => {
    await route.fulfill({ json: { days: {} } });
  });
  await page.route("**/api/tools/video-upload/batch", async (route) => {
    if (route.request().method() === "GET") {
      await route.continue();
      return;
    }
    await route.fulfill({ json: { ok: true } });
  });
}

test("week batch stays blocked until detected days are unique", async ({ page }) => {
  const sql = getE2eSql();
  const scenario = await createNativeVsScenario(sql);
  await page.context().addCookies(playwrightAuthCookies(scenario.owner));
  await installBatchRoutes(page);
  await page.goto("/en-US/tools/video-upload?scoreTarget=vs-performance");
  await page.getByRole("button", { name: "Upload the week" }).click();
  await expect(page.getByText("Tap to add, or drag images here")).toBeVisible();
  await page.getByTestId("vs-week-batch-files").setInputFiles([
    { name: "monday.mp4", mimeType: "video/mp4", buffer: Buffer.from("monday-clip") },
    { name: "unknown.mp4", mimeType: "video/mp4", buffer: Buffer.from("unknown-clip") },
    { name: "also-monday.mp4", mimeType: "video/mp4", buffer: Buffer.from("dup-clip") },
  ]);

  const continueButton = page.getByTestId("vs-week-batch-continue");
  await expect(continueButton).toBeEnabled();
  await continueButton.click();
  const batch = page.getByTestId("vs-week-batch");
  await expect(batch.getByRole("alert")).toContainText("Choose a day for every video.");
  await expect(continueButton).toBeDisabled();

  await batch.getByRole("button", { name: "Choose a day" }).click();
  await page.getByRole("option", { name: "Day 2 - Tuesday", exact: true }).click();
  await expect(batch.getByRole("alert")).toContainText("Two videos are set to the same day.");
  await expect(continueButton).toBeDisabled();
  await batch.getByRole("button", { name: "Day 1 - Monday" }).first().click();
  await page.getByRole("option", { name: "Day 3 - Wednesday", exact: true }).click();
  await expect(continueButton).toBeEnabled();
});

test("week batch screenshot days stay blocked until every shot has a day", async ({ page }) => {
  const sql = getE2eSql();
  const scenario = await createNativeVsScenario(sql);
  await sql`UPDATE alliances SET tag = 'LFgo' WHERE id = ${scenario.allianceId}`;
  await page.context().addCookies(playwrightAuthCookies(scenario.owner));
  await installBatchRoutes(page);
  let shot = 0;
  await page.route("**/api/vs-performance/capture/daily-batch", async (route) => {
    shot += 1;
    if (shot === 1) {
      await route.fulfill({
        json: {
          candidate: {
            kind: "daily_totals",
            day: 5,
            left: { server: null, tag: "LFgo", name: null },
            right: { server: null, tag: "UniD", name: null },
            leftScore: "10",
            rightScore: "20",
            leftPoints: null,
            rightPoints: null,
            dayResults: [],
            ongoing: false,
            partial: false,
          },
          leftLabel: "defeat",
          rightLabel: "victory",
        },
      });
      return;
    }
    await route.fulfill({ status: 422, json: { code: "not_duel_themes" } });
  });

  await page.goto("/en-US/tools/video-upload?scoreTarget=vs-performance");
  await page.getByRole("button", { name: "Upload the week" }).click();
  await page.getByTestId("vs-week-batch-screenshots").setInputFiles([
    { name: "day5.png", mimeType: "image/png", buffer: Buffer.from("day5") },
    { name: "other.png", mimeType: "image/png", buffer: Buffer.from("other") },
  ]);
  const continueButton = page.getByTestId("vs-week-batch-continue");
  await expect(page.getByText("This screenshot is not a daily Duel Themes result.")).toBeVisible();
  await expect(continueButton).toBeDisabled();
  await page.getByTestId("vs-week-batch").getByRole("button", { name: "Choose a day" }).click();
  await page.getByRole("option", { name: "Day 1 - Monday", exact: true }).click();
  await expect(continueButton).toBeEnabled();
});
