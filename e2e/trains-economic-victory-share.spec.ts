import { mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";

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
import { getServerCalendarDate } from "../src/lib/trains/game-time";
import { priorDayVsAppliesForTrainDate } from "../src/lib/trains/vs-data-status.shared";
import { vsScoreReferenceDate } from "../src/lib/trains/vs-week-days.shared";

const QA_DIR = path.join(process.cwd(), ".qa", "pr861");

function uniqueEmail(prefix: string): string {
  return `${prefix}-${randomBytes(4).toString("hex")}@e2e.test`;
}

async function seedEconomicVictoryDay() {
  const today = getServerCalendarDate();
  test.skip(
    !priorDayVsAppliesForTrainDate(today, 0),
    "Today's train does not use prior-day VS scores (e.g. Monday break).",
  );

  const sql = getE2eSql();
  const alliance = await createNativeAlliance(sql, {
    tag: `EV${nanoid(4)}`,
    name: "Economic Victory Share Alliance",
  });
  const auth = await createAuthenticatedHqSession(
    sql,
    uniqueEmail("ev-share-officer"),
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

  const members = [
    { name: "EV Floor", score: 9_000_000 },
    { name: "EV Mid", score: 10_000_000 },
    { name: "EV High", score: 12_000_000 },
    { name: "EV Peak", score: 13_000_000 },
  ];
  const scoreDate = vsScoreReferenceDate(today, 0);
  for (const member of members) {
    const roster = await createAllianceRosterMember(sql, {
      allianceId: alliance.allianceId,
      currentName: member.name,
    });
    await sql`
      INSERT INTO vs_score_heads (
        id, alliance_id, member_id, member_name, recorded_date, period,
        score, origin, version, basis, updated_at
      ) VALUES (
        ${nanoid(16)}, ${alliance.allianceId}, ${roster.ashedMemberId},
        ${member.name}, ${scoreDate}, 'daily', ${member.score}, 'hq', 1,
        ${sql.json([])}, ${new Date()}
      )
    `;
  }

  await sql`
    UPDATE sessions
    SET current_alliance_id = ${alliance.allianceId},
        alliance_id = ${alliance.allianceId},
        alliance_tag = ${alliance.tag}
    WHERE id = ${auth.sessionId}
  `;

  const cookies = playwrightAuthCookies({
    sessionId: auth.sessionId,
    nextAuthToken: auth.nextAuthToken,
  });
  const cookieHeader = cookies
    .map((cookie) => `${cookie.name}=${cookie.value}`)
    .join("; ");

  return { cookies, cookieHeader, today, scoreDate, allianceId: alliance.allianceId };
}

test.describe("Economic Victory share-line spin", () => {
  test("prompts when opponent totals are missing, then median continue works", async ({
    page,
    request,
  }) => {
    const fixture = await seedEconomicVictoryDay();
    const scheduleRes = await request.get("/api/trains/schedule", {
      headers: { Cookie: fixture.cookieHeader },
    });
    expect(scheduleRes.ok(), await scheduleRes.text()).toBeTruthy();
    const schedule = (await scheduleRes.json()) as { weekStart: string };
    const weekRes = await request.post("/api/trains/schedule", {
      headers: {
        Cookie: fixture.cookieHeader,
        "Content-Type": "application/json",
      },
      data: {
        weekStart: schedule.weekStart,
        templateId: "tmpl_preset_vs_push_week",
      },
    });
    expect(weekRes.ok(), await weekRes.text()).toBeTruthy();

    const paint = await request.patch("/api/trains/schedule/days", {
      headers: {
        Cookie: fixture.cookieHeader,
        "Content-Type": "application/json",
      },
      data: {
        dates: [fixture.today],
        conductorRule: { kind: "economic_victory" },
        vipRule: { kind: "none" },
      },
    });
    expect(paint.ok(), await paint.text()).toBeTruthy();

    await page.context().addCookies(fixture.cookies);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/trains");
    await expect(page.getByTestId("trains-guided-primary-cta")).toBeVisible({
      timeout: 20_000,
    });
    await page.getByTestId("trains-guided-primary-cta").click();
    await expect(page.getByTestId("trains-ev-missing-opponent")).toBeVisible();
    mkdirSync(QA_DIR, { recursive: true });
    await page.screenshot({
      path: path.join(QA_DIR, "missing-opponent-dialog.png"),
      fullPage: true,
    });

    await page.getByTestId("trains-ev-continue-median").click();
    await expect(page.getByTestId("trains-ev-missing-opponent")).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: /all aboard/i }),
    ).toBeVisible({ timeout: 20_000 });
    await page.screenshot({
      path: path.join(QA_DIR, "median-continue-wheel.png"),
      fullPage: true,
    });
  });

  test("saving day totals uses the fair-share pool", async ({
    page,
    request,
  }) => {
    const fixture = await seedEconomicVictoryDay();
    const scheduleRes = await request.get("/api/trains/schedule", {
      headers: { Cookie: fixture.cookieHeader },
    });
    expect(scheduleRes.ok(), await scheduleRes.text()).toBeTruthy();
    const schedule = (await scheduleRes.json()) as { weekStart: string };
    const weekRes = await request.post("/api/trains/schedule", {
      headers: {
        Cookie: fixture.cookieHeader,
        "Content-Type": "application/json",
      },
      data: {
        weekStart: schedule.weekStart,
        templateId: "tmpl_preset_vs_push_week",
      },
    });
    expect(weekRes.ok(), await weekRes.text()).toBeTruthy();

    const paint = await request.patch("/api/trains/schedule/days", {
      headers: {
        Cookie: fixture.cookieHeader,
        "Content-Type": "application/json",
      },
      data: {
        dates: [fixture.today],
        conductorRule: { kind: "economic_victory" },
        vipRule: { kind: "none" },
      },
    });
    expect(paint.ok(), await paint.text()).toBeTruthy();

    await page.context().addCookies(fixture.cookies);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/trains");
    await expect(page.getByTestId("trains-guided-primary-cta")).toBeVisible({
      timeout: 20_000,
    });
    await page.getByTestId("trains-guided-primary-cta").click();
    await expect(page.getByTestId("trains-ev-missing-opponent")).toBeVisible();
    await page.getByTestId("trains-ev-enter-totals").click();
    await page.getByTestId("trains-ev-our-score").fill("44000000");
    await page.getByTestId("trains-ev-opponent-score").fill("40000000");
    mkdirSync(QA_DIR, { recursive: true });
    await page.screenshot({
      path: path.join(QA_DIR, "enter-day-totals.png"),
      fullPage: true,
    });
    await page.getByTestId("trains-ev-save-and-spin").click();
    await expect(page.getByTestId("trains-ev-missing-opponent")).toHaveCount(0);
    // N=4, opponent 40M → share 10M; 10M/12M/13M qualify, 9M does not.
    await expect(
      page.getByRole("heading", { name: /all aboard/i }),
    ).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("EV Floor")).toHaveCount(0);
    await page.screenshot({
      path: path.join(QA_DIR, "share-line-wheel.png"),
      fullPage: true,
    });
  });
});
