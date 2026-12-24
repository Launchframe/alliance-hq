import { randomBytes } from "node:crypto";

import { expect, test } from "@playwright/test";
import { nanoid } from "nanoid";

import {
  createAllianceMembership,
  createAllianceRosterMember,
  createAuthenticatedHqSession,
  createHqMemberLink,
  createNativeAlliance,
  getE2eSql,
  playwrightAuthCookies,
} from "./fixtures/db";
import { insertAllianceVideoJob } from "./fixtures/video-processor";
import { getServerCalendarDate } from "../src/lib/trains/game-time";
import { priorDayVsAppliesForTrainDate } from "../src/lib/trains/vs-data-status.shared";
import { vsScoreReferenceDate } from "../src/lib/trains/vs-week-days.shared";

function uniqueEmail(prefix: string): string {
  return `${prefix}-${randomBytes(4).toString("hex")}@e2e.test`;
}

test.describe("Trains pending VS review funnel", () => {
  test("missing-scores prefers Finalize scores with scoresReady returnTo", async ({
    page,
  }) => {
    const today = getServerCalendarDate();
    test.skip(
      !priorDayVsAppliesForTrainDate(today, 0),
      "Today's train does not use prior-day VS scores (e.g. Monday break).",
    );

    const sql = getE2eSql();
    const alliance = await createNativeAlliance(sql, {
      tag: `PV${nanoid(4)}`,
      name: "Pending VS Review Alliance",
    });
    const auth = await createAuthenticatedHqSession(
      sql,
      uniqueEmail("pending-vs-officer"),
    );
    await createAllianceMembership(sql, {
      hqUserId: auth.hqUserId,
      allianceId: alliance.allianceId,
      roleName: "officer",
      source: "manual",
    });
    await createHqMemberLink(sql, {
      allianceId: alliance.allianceId,
      hqUserId: auth.hqUserId,
    });
    await createAllianceRosterMember(sql, {
      allianceId: alliance.allianceId,
      currentName: "Pending VS Roster",
      allianceRank: 3,
    });
    await sql`
      UPDATE sessions
      SET current_alliance_id = ${alliance.allianceId},
          alliance_id = ${alliance.allianceId}
      WHERE id = ${auth.sessionId}
    `;

    const scoreDate = vsScoreReferenceDate(today, 0);
    await sql`
      INSERT INTO train_day_configs (
        id, alliance_id, date, conductor_rule, vip_rule, is_override
      ) VALUES (
        ${nanoid(16)},
        ${alliance.allianceId},
        ${today},
        ${sql.json({ kind: "vs_top_n", topN: 10 })},
        ${sql.json({ kind: "none" })},
        1
      )
      ON CONFLICT (alliance_id, date, track)
      DO UPDATE SET conductor_rule = EXCLUDED.conductor_rule
    `;

    const jobId = await insertAllianceVideoJob(sql, {
      allianceId: alliance.allianceId,
      sessionId: auth.sessionId,
      enqueuedByHqUserId: auth.hqUserId,
      scoreTarget: "vs-performance",
      status: "review",
      recordedDate: scoreDate,
    });

    await page.context().addCookies(
      playwrightAuthCookies({
        sessionId: auth.sessionId,
        nextAuthToken: auth.nextAuthToken,
      }),
    );
    await page.addInitScript(() => {
      window.localStorage.setItem("trains_walkthrough_seen", "1");
    });

    await page.goto("/trains");

    const trainsRoot = page.locator("#hq-app-shell");
    const reviewLink = trainsRoot.getByTestId(
      "trains-guided-missing-scores-review",
    );
    await expect(reviewLink).toBeVisible();
    await expect(
      trainsRoot.getByTestId("trains-guided-missing-scores-upload"),
    ).toHaveCount(0);

    const href = await reviewLink.getAttribute("href");
    expect(href).toContain(`/tools/video-upload/${jobId}/review`);
    expect(href).toContain("returnTo=");
    expect(decodeURIComponent(href ?? "")).toContain(
      `/trains?date=${today}&scoresReady=1`,
    );
  });

  test("pending_approval job CTA opens the video queue with that job in context", async ({
    page,
  }) => {
    const today = getServerCalendarDate();
    test.skip(
      !priorDayVsAppliesForTrainDate(today, 0),
      "Today's train does not use prior-day VS scores (e.g. Monday break).",
    );

    const sql = getE2eSql();
    const alliance = await createNativeAlliance(sql, {
      tag: `PA${nanoid(4)}`,
      name: "Pending Approval Queue Alliance",
    });
    const auth = await createAuthenticatedHqSession(
      sql,
      uniqueEmail("pending-approval-officer"),
    );
    await createAllianceMembership(sql, {
      hqUserId: auth.hqUserId,
      allianceId: alliance.allianceId,
      roleName: "officer",
      source: "manual",
    });
    await createHqMemberLink(sql, {
      allianceId: alliance.allianceId,
      hqUserId: auth.hqUserId,
    });
    await createAllianceRosterMember(sql, {
      allianceId: alliance.allianceId,
      currentName: "Pending Approval Roster",
      allianceRank: 3,
    });
    await sql`
      UPDATE sessions
      SET current_alliance_id = ${alliance.allianceId},
          alliance_id = ${alliance.allianceId}
      WHERE id = ${auth.sessionId}
    `;

    const scoreDate = vsScoreReferenceDate(today, 0);
    await sql`
      INSERT INTO train_day_configs (
        id, alliance_id, date, conductor_rule, vip_rule, is_override
      ) VALUES (
        ${nanoid(16)},
        ${alliance.allianceId},
        ${today},
        ${sql.json({ kind: "vs_top_n", topN: 10 })},
        ${sql.json({ kind: "none" })},
        1
      )
      ON CONFLICT (alliance_id, date, track)
      DO UPDATE SET conductor_rule = EXCLUDED.conductor_rule
    `;

    const jobId = await insertAllianceVideoJob(sql, {
      allianceId: alliance.allianceId,
      sessionId: auth.sessionId,
      enqueuedByHqUserId: auth.hqUserId,
      scoreTarget: "vs-performance",
      status: "pending_approval",
      recordedDate: scoreDate,
    });

    await page.context().addCookies(
      playwrightAuthCookies({
        sessionId: auth.sessionId,
        nextAuthToken: auth.nextAuthToken,
      }),
    );
    await page.addInitScript(() => {
      window.localStorage.setItem("trains_walkthrough_seen", "1");
    });

    await page.goto("/trains");

    const trainsRoot = page.locator("#hq-app-shell");
    const processingLink = trainsRoot.getByTestId(
      "trains-guided-missing-scores-processing",
    );
    await expect(processingLink).toBeVisible();
    const href = await processingLink.getAttribute("href");
    expect(href).toContain("/tools/video-upload/queue");
    expect(href).toContain(`job=${jobId}`);
    expect(href).not.toContain("/tools/video-jobs/");
    expect(decodeURIComponent(href ?? "")).toContain(
      `/trains?date=${today}&scoresReady=1`,
    );

    await processingLink.click();
    await expect(page).toHaveURL(/\/tools\/video-upload\/queue/);
    expect(page.url()).toContain(`job=${jobId}`);
    await expect(
      page.locator(`[data-testid="video-queue-job-${jobId}"]:visible`),
    ).toBeVisible();
  });

});
