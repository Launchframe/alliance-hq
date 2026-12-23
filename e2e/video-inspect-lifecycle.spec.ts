import { expect, test } from "@playwright/test";

import {
  attachAshedConnectionToSession,
  getE2eSql,
  playwrightAuthCookies,
} from "./fixtures/db";
import {
  createVideoProcessorScenario,
  insertPendingVideoJob,
  loadVideoJobStatus,
  seedLinkedRosterOfficer,
} from "./fixtures/video-processor";

function e2eBaseUrl(): string {
  return process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:5176";
}

test.describe("Video job inspect lifecycle actions", () => {
  test.beforeEach(async ({ page }) => {
    await page.addLocatorHandler(page.getByTestId("hq-release-notes-drawer"), async () => {
      await page.getByTestId("hq-release-notes-dismiss").click();
    });
  });

  test("processor can approve a pending_approval job from inspect", async ({
    page,
  }) => {
    const sql = getE2eSql();
    const scenario = await createVideoProcessorScenario(sql, e2eBaseUrl());
    await attachAshedConnectionToSession(sql, scenario.processor.sessionId);

    const jobId = await insertPendingVideoJob(sql, {
      allianceId: scenario.allianceId,
      sessionId: scenario.officer.sessionId,
      enqueuedByHqUserId: scenario.officer.hqUserId,
      scoreTarget: "vs-performance",
      recordedDate: "2026-12-22",
    });

    await page.context().addCookies(playwrightAuthCookies(scenario.processor));
    await page.goto(
      `/tools/video-jobs/${jobId}?returnTo=${encodeURIComponent("/trains?date=2026-12-23&scoresReady=1")}`,
    );

    const actions = page.getByTestId("video-job-inspect-lifecycle");
    await expect(actions).toBeVisible();
    await expect(page.getByText(/no frames stored/i)).toBeVisible();

    const approve = actions.getByRole("button", { name: /^Approve$/i });
    await expect(approve).toBeVisible();
    await approve.click();

    await expect
      .poll(async () => loadVideoJobStatus(sql, jobId), { timeout: 15_000 })
      .not.toBe("pending_approval");
  });

  test("officer without a processor slot is sent from inspect to the queue", async ({
    page,
  }) => {
    const sql = getE2eSql();
    const scenario = await createVideoProcessorScenario(sql, e2eBaseUrl());
    const jobId = await insertPendingVideoJob(sql, {
      allianceId: scenario.allianceId,
      sessionId: scenario.officer.sessionId,
      enqueuedByHqUserId: scenario.officer.hqUserId,
      scoreTarget: "vs-performance",
      recordedDate: "2026-12-22",
    });
    await seedLinkedRosterOfficer(sql, {
      allianceId: scenario.allianceId,
      hqUserId: scenario.officer.hqUserId,
      allianceRank: 4,
    });

    await page.context().addCookies(playwrightAuthCookies(scenario.officer));
    await page.goto(`/tools/video-jobs/${jobId}`);
    await expect(page).toHaveURL(/\/tools\/video-upload\/queue/);
    await expect(
      page.locator(`[data-testid="video-queue-job-${jobId}"]:visible`),
    ).toBeVisible();
  });
});
