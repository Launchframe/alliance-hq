import { mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";

import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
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

async function seedEconomicVictoryDay(options?: { rank?: number }) {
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
      allianceRank: options?.rank ?? 3,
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

  return {
    cookies,
    cookieHeader,
    today,
    scoreDate,
    allianceId: alliance.allianceId,
  };
}

async function paintEconomicVictoryToday(
  request: APIRequestContext,
  fixture: Awaited<ReturnType<typeof seedEconomicVictoryDay>>,
) {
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
}

async function dismissTrainsTour(page: Page) {
  const skip = page.getByRole("button", { name: /skip tour/i });
  try {
    await skip.waitFor({ state: "visible", timeout: 3_000 });
    await skip.click();
  } catch {
    // Tour does not auto-open for every fixture session.
  }
}

async function openTrains(page: Page, cookies: Awaited<
  ReturnType<typeof seedEconomicVictoryDay>
>["cookies"]) {
  await page.context().addCookies(cookies);
  await page.addInitScript(() => {
    window.localStorage.setItem("trains_walkthrough_seen", "1");
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/trains");
  await expect(visiblePrimaryCta(page)).toBeVisible({
    timeout: 20_000,
  });
  await dismissTrainsTour(page);
}

function visiblePrimaryCta(page: Page) {
  return page.getByTestId("trains-guided-primary-cta").filter({ visible: true });
}

async function openTrainsAndSpinDay(page: Page, cookies: Awaited<
  ReturnType<typeof seedEconomicVictoryDay>
>["cookies"]) {
  await openTrains(page, cookies);
  await visiblePrimaryCta(page).click();
}

async function expectWheelHas(page: Page, name: string) {
  await expect(
    page.getByTestId("trains-wheel-modal").getByText(name).first(),
  ).toBeVisible();
}

async function expectWheelLacks(page: Page, name: string) {
  await expect(
    page.getByTestId("trains-wheel-modal").getByText(name),
  ).toHaveCount(0);
}

function qaShot(page: Page, name: string) {
  mkdirSync(QA_DIR, { recursive: true });
  return page.screenshot({
    path: path.join(QA_DIR, name),
    fullPage: true,
  });
}

test.describe("Economic Victory share-line spin", () => {
  test("prompts when opponent totals are missing, then median continue works", async ({
    page,
    request,
  }) => {
    const fixture = await seedEconomicVictoryDay();
    await paintEconomicVictoryToday(request, fixture);
    await openTrainsAndSpinDay(page, fixture.cookies);
    await expect(page.getByTestId("trains-ev-missing-opponent")).toBeVisible();
    await qaShot(page, "missing-opponent-dialog.png");

    await page.getByTestId("trains-ev-continue-median").click();
    await expect(page.getByTestId("trains-ev-missing-opponent")).toHaveCount(0);
    const wheel = page.getByTestId("trains-wheel-modal");
    await expect(wheel).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("heading", { name: /all aboard/i })).toBeVisible();
    // Median of 9/10/12/13 is 11; only 12M and 13M are strictly above it.
    await expectWheelHas(page, "EV High");
    await expectWheelHas(page, "EV Peak");
    await expectWheelLacks(page, "EV Mid");
    await expectWheelLacks(page, "EV Floor");
    await qaShot(page, "median-continue-wheel.png");
  });

  test("saving day totals uses the fair-share pool", async ({
    page,
    request,
  }) => {
    const fixture = await seedEconomicVictoryDay();
    await paintEconomicVictoryToday(request, fixture);
    await openTrainsAndSpinDay(page, fixture.cookies);
    await expect(page.getByTestId("trains-ev-missing-opponent")).toBeVisible();
    await page.getByTestId("trains-ev-enter-totals").click();
    await page.getByTestId("trains-ev-our-score").fill("44000000");
    await page.getByTestId("trains-ev-opponent-score").fill("40000000");
    await qaShot(page, "enter-day-totals.png");
    await page.getByTestId("trains-ev-save-and-spin").click();
    await expect(page.getByTestId("trains-ev-missing-opponent")).toHaveCount(0);
    const wheel = page.getByTestId("trains-wheel-modal");
    await expect(wheel).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("heading", { name: /all aboard/i })).toBeVisible();
    // N=4, opponent 40M → share 10M; 10M/12M/13M qualify, 9M does not.
    await expectWheelHas(page, "EV Mid");
    await expectWheelHas(page, "EV High");
    await expectWheelHas(page, "EV Peak");
    await expectWheelLacks(page, "EV Floor");
    await expect(page.getByTestId("trains-wheel-share")).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText("Around the fair share")).toBeVisible();
    await expect(page.getByText("Fair share · 10M")).toBeVisible();
    await expect(page.getByText("EV Floor")).toBeVisible();
    await qaShot(page, "share-line-wheel.png");

    await page.getByTestId("trains-wheel-share").click();
    await expect(page.getByTestId("trains-wheel-share-preview")).toBeVisible({
      timeout: 20_000,
    });
    await expect(
      page.getByTestId("trains-wheel-share-download-report"),
    ).toBeVisible();
    await expect(
      page.getByTestId("trains-wheel-share-preview").locator("img"),
    ).toHaveCount(2);
    await qaShot(page, "share-export-preview.png");
  });

  test("empty fair-share pool offers switching the day to R3 lottery", async ({
    page,
    request,
  }) => {
    const fixture = await seedEconomicVictoryDay({ rank: 3 });
    await paintEconomicVictoryToday(request, fixture);
    await openTrainsAndSpinDay(page, fixture.cookies);
    await expect(page.getByTestId("trains-ev-missing-opponent")).toBeVisible();
    await page.getByTestId("trains-ev-enter-totals").click();
    await page.getByTestId("trains-ev-our-score").fill("44000000");
    await page.getByTestId("trains-ev-opponent-score").fill("60000000");
    await page.getByTestId("trains-ev-save-and-spin").click();
    await expect(page.getByTestId("trains-wheel-blocked-body")).toBeVisible({
      timeout: 20_000,
    });
    await expect(
      page.getByText("Nobody reached their fair share of the opponent’s day total."),
    ).toBeVisible();
    await expect(page.getByTestId("trains-wheel-blocked-ev-save-day")).toBeVisible();
    await qaShot(page, "empty-share-pool-blocked.png");

    await page.getByTestId("trains-wheel-blocked-ev-save-day").click();
    await expect(page.getByTestId("trains-wheel-blocked-body")).toHaveCount(0);
    // Save-day closes the dialog before the schedule repaint finishes.
    await expect(
      page.getByText("R3 lottery").filter({ visible: true }).first(),
    ).toBeVisible({ timeout: 20_000 });
    await expect(visiblePrimaryCta(page)).toBeVisible({
      timeout: 20_000,
    });
    await visiblePrimaryCta(page).click();
    await expect(page.getByTestId("trains-ev-missing-opponent")).toHaveCount(0);
    const wheel = page.getByTestId("trains-wheel-modal");
    await expect(wheel).toBeVisible({ timeout: 20_000 });
    await expectWheelHas(page, "EV Floor");
    await qaShot(page, "save-day-r3-wheel.png");
  });

  test("week spin prompts for missing opponent totals", async ({
    page,
    request,
  }) => {
    const fixture = await seedEconomicVictoryDay();
    await paintEconomicVictoryToday(request, fixture);
    await openTrains(page, fixture.cookies);
    await page.getByTestId("trains-guided-advanced-toggle").click();
    const weekSpin = page
      .getByTestId("trains-spin-week-btn")
      .filter({ visible: true });
    await expect(weekSpin).toBeVisible({ timeout: 20_000 });
    await weekSpin.click();
    await expect(page.getByTestId("trains-ev-missing-opponent")).toBeVisible({
      timeout: 20_000,
    });
    await qaShot(page, "week-spin-missing-opponent.png");
    await page
      .getByTestId("trains-ev-missing-opponent")
      .getByRole("button", { name: "Close" })
      .click();
    await expect(page.getByTestId("trains-ev-missing-opponent")).toHaveCount(0);
  });
});
