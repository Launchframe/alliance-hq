import { randomBytes } from "node:crypto";

import { nanoid } from "nanoid";
import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from "@playwright/test";

import {
  addCalendarDays,
  isCalendarDateOnOrAfter,
} from "../src/lib/trains/game-time";
import {
  createAllianceMembership,
  createAllianceRosterMember,
  createAuthenticatedHqSession,
  createHqMemberLink,
  createNativeAlliance,
  createPlatformMaintainerSession,
  getE2eSql,
  playwrightAuthCookies,
  type SessionFixture,
} from "./fixtures/db";

function uniqueEmail(prefix: string): string {
  return `${prefix}-${randomBytes(4).toString("hex")}@e2e.test`;
}

type TrainsScheduleFixture = {
  auth: SessionFixture;
  cookies: ReturnType<typeof playwrightAuthCookies>;
  cookieHeader: string;
  weekStart: string;
  weekEnd: string;
  today: string;
};

async function setupPersistedTrainsWeek(
  request: APIRequestContext,
  options?: {
    maintainer?: boolean;
  },
): Promise<TrainsScheduleFixture> {
  const sql = getE2eSql();
  const tag = `TR${nanoid(4)}`;
  const alliance = await createNativeAlliance(sql, {
    tag,
    name: "Week Strip Template Alliance",
  });
  const auth = options?.maintainer
    ? await createPlatformMaintainerSession(sql)
    : await createAuthenticatedHqSession(sql, uniqueEmail("week-strip-officer"));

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
    currentName: "Week Strip Roster Member",
  });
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
  const cookieHeader = cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join("; ");

  const dashboardRes = await request.get("/api/trains/schedule", {
    headers: { Cookie: cookieHeader },
  });
  expect(dashboardRes.ok(), await dashboardRes.text()).toBeTruthy();
  const dashboard = (await dashboardRes.json()) as {
    weekStart: string;
    weekEnd: string;
    today: string;
  };

  const createRes = await request.post("/api/trains/schedule", {
    headers: {
      Cookie: cookieHeader,
      "Content-Type": "application/json",
    },
    data: {
      weekStart: dashboard.weekStart,
      templateId: "tmpl_preset_vs_push_week",
    },
  });
  expect(createRes.ok(), await createRes.text()).toBeTruthy();

  return {
    auth,
    cookies,
    cookieHeader,
    weekStart: dashboard.weekStart,
    weekEnd: dashboard.weekEnd,
    today: dashboard.today,
  };
}

/**
 * Prefer tomorrow when it still falls inside the current train week strip.
 * Train weeks start Tuesday by default, so on Monday tomorrow is outside the
 * strip and painting must use today instead.
 */
function paintDateInCurrentWeek(today: string, weekStart: string): string {
  const tomorrow = addCalendarDays(today, 1);
  const weekEnd = addCalendarDays(weekStart, 6);
  return isCalendarDateOnOrAfter(tomorrow, weekStart) &&
    isCalendarDateOnOrAfter(weekEnd, tomorrow)
    ? tomorrow
    : today;
}

/**
 * Prefer the visible week layout only (desktop grid vs mobile carousel).
 * Both mount the same testids; Soft Nav can also leave duplicates briefly.
 */
function weekDayLocator(page: Page, date: string): Locator {
  return page
    .locator("#hq-app-shell")
    .getByTestId(`trains-week-day-${date}`)
    .filter({ visible: true })
    .first();
}

/** Month tab clicks can land before hydration and get discarded. */
async function openMonthSchedule(page: Page) {
  await expect(page.getByTestId("trains-schedule-section")).toBeVisible({
    timeout: 15_000,
  });
  await expect(async () => {
    if (!(await page.getByTestId("trains-month-toolbar").isVisible())) {
      await page.getByRole("tab", { name: /^month$/i }).click();
    }
    await expect(page.getByTestId("trains-month-toolbar")).toBeVisible({
      timeout: 2_000,
    });
  }).toPass({ timeout: 20_000 });
}

/** Prefer tomorrow when it stays in the visible train week; else use today. */
function pickPaintDateInWeek(fixture: TrainsScheduleFixture): string {
  const tomorrow = addCalendarDays(fixture.today, 1);
  if (
    isCalendarDateOnOrAfter(tomorrow, fixture.weekStart) &&
    isCalendarDateOnOrAfter(fixture.weekEnd, tomorrow)
  ) {
    return tomorrow;
  }
  return fixture.today;
}

/** Week strip is interactive once the target day is a paintable menu button. */
async function waitForWeekScheduleInteractive(page: Page, date: string) {
  const shell = page.locator("#hq-app-shell");
  await expect(shell.getByTestId("trains-schedule-section")).toBeVisible({
    timeout: 15_000,
  });

  const carousel = shell.getByTestId("trains-week-carousel");
  if (await carousel.isVisible()) {
    await waitForWeekCarouselReady(page);
  }

  const day = weekDayLocator(page, date);
  await expect
    .poll(async () => {
      if (!(await day.isVisible())) return false;
      const popup = await day.getAttribute("aria-haspopup");
      return popup === "menu";
    })
    .toBe(true);
}

/**
 * Open via a real right-click at viewport coords so clientX/Y are trustworthy.
 * page.mouse bypasses locator hit-testing overlays on short viewports.
 */
async function openDayTemplateMenu(
  page: Page,
  date: string,
  position?: { x: number; y: number },
) {
  await waitForWeekScheduleInteractive(page, date);
  // The week grid replaces day buttons while the schedule settles, so a single
  // scroll can land on a detached node. Retry the coordinate click. Locator
  // clicks fail at the cell corner, where the grid paints over the button.
  await expect(async () => {
    const menu = page.getByTestId("trains-day-template-menu");
    if (await menu.isVisible()) return;
    const day = weekDayLocator(page, date);
    await day.scrollIntoViewIfNeeded({ timeout: 2_000 });
    const box = await day.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.click(
      box!.x + (position?.x ?? Math.min(12, box!.width / 2)),
      box!.y + (position?.y ?? Math.min(12, box!.height / 2)),
      { button: "right" },
    );
    await expect(menu).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
}

/**
 * Stationary long-press via Playwright's click delay (real pointer events).
 * `force` bypasses carousel hit-testing while the day button still receives
 * the events — needed when snap briefly applies pointer-events-none.
 */
async function longPressDay(page: Page, day: Locator) {
  await expect(day).toBeVisible();
  await expect(day).toHaveAttribute("aria-haspopup", "menu");
  const box = await day.boundingBox();
  expect(box).not.toBeNull();
  await day.click({
    delay: 650,
    force: true,
    position: {
      x: Math.min(24, Math.max(8, box!.width / 2)),
      y: Math.min(24, Math.max(8, box!.height / 2)),
    },
  });
}

/** Infinite-day carousel finishes neighbor-week fetch before interactions. */
async function waitForWeekCarouselReady(page: Page) {
  await expect(page.getByTestId("trains-week-carousel")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 20_000 },
  );
}

/** Activate a rule without Playwright viewport hit-testing on overflow items. */
async function selectDayRule(page: Page, paletteId: string) {
  const item = page.getByTestId(`trains-day-rule-${paletteId}`);
  await expect(item).toBeAttached();
  await item.evaluate((el: HTMLElement) => {
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
    el.click();
  });
}

/** Finish the long-press VIP step with Free choice (Cancel). */
async function finishVipStepFreeChoice(page: Page) {
  const menu = page.getByTestId("trains-day-template-menu");
  await expect(menu).toHaveAttribute("data-step", "vip");
  await page.getByTestId("trains-day-vip-cancel-free-choice").click();
  await expect(menu).toHaveCount(0);
}

/** Finish the long-press VIP step by picking a concrete VIP rule. */
async function finishVipStepWithRule(page: Page, vipIdentity: string) {
  const menu = page.getByTestId("trains-day-template-menu");
  await expect(menu).toHaveAttribute("data-step", "vip");
  await page.getByTestId(`trains-day-vip-${vipIdentity}`).click();
  await expect(menu).toHaveCount(0);
}

type WeekDayConfigPayload = {
  dayConfigs: Array<{
    date: string;
    conductorRule: Record<string, unknown> | null;
    vipRule: Record<string, unknown> | null;
  }>;
};

/** Stable string for a day's conductor rule, for assertions. */
function ruleKey(rule: Record<string, unknown> | null | undefined): string {
  if (!rule) return "free_choice";
  const kind = String(rule.kind);
  if (kind === "vs_top_n" || kind === "vr_top_n") return `${kind}:${rule.topN}`;
  if (kind === "rank_pool") return `rank_pool:${rule.pool}:${rule.draw}`;
  if (kind === "price_is_freight") return `price_is_freight:${rule.board}`;
  if (kind === "event_top_x") return `event_top_x:${rule.eventKey}:${rule.topN}`;
  return kind;
}

async function readWeekDayConfigs(
  request: APIRequestContext,
  cookieHeader: string,
  weekStart: string,
): Promise<Map<string, { conductor: string; vip: string }>> {
  const res = await request.get(
    `/api/trains/schedule/week?weekStart=${encodeURIComponent(weekStart)}`,
    { headers: { Cookie: cookieHeader } },
  );
  expect(res.ok(), await res.text()).toBeTruthy();
  const payload = (await res.json()) as WeekDayConfigPayload;
  return new Map(
    payload.dayConfigs.map((day) => [
      day.date,
      { conductor: ruleKey(day.conductorRule), vip: ruleKey(day.vipRule) },
    ]),
  );
}

async function readWeekRules(
  request: APIRequestContext,
  cookieHeader: string,
  weekStart: string,
): Promise<Map<string, string>> {
  const configs = await readWeekDayConfigs(request, cookieHeader, weekStart);
  return new Map(
    [...configs.entries()].map(([date, rules]) => [date, rules.conductor]),
  );
}

async function readDayRule(
  request: APIRequestContext,
  cookieHeader: string,
  weekStart: string,
  date: string,
): Promise<string | null> {
  return (await readWeekRules(request, cookieHeader, weekStart)).get(date) ?? null;
}

test.describe("Week strip day template menu", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("trains_walkthrough_seen", "1");
    });
  });

  test("right-click opens menu, arrow keys move focus, Escape dismisses", async ({
    page,
    request,
  }) => {
    const fixture = await setupPersistedTrainsWeek(request);
    await page.context().addCookies(fixture.cookies);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/trains");
    await openDayTemplateMenu(page, fixture.today);

    const menu = page.getByTestId("trains-day-template-menu");
    await expect(menu).toBeVisible();
    // Week presets are not day rules — the day menu only offers rules.
    await expect(page.getByTestId("trains-day-rule-vs_push_week")).toHaveCount(0);
    await expect(page.getByTestId("trains-day-rule-price_is_right")).toHaveCount(0);
    // Rules are grouped in the officer-approved order; hotkeys stay positional.
    await expect
      .poll(async () =>
        menu.evaluateAll((roots) =>
          Array.from(
            roots[0]?.querySelectorAll<HTMLElement>(
              '[data-testid^="trains-day-rule-group-"], [data-testid^="trains-day-rule-"][role="menuitemradio"]',
            ) ?? [],
          ).map((el) =>
            (el.getAttribute("data-testid") ?? "").replace("trains-day-rule-", ""),
          ),
        ),
      )
      .toEqual([
        "free_choice",
        "group-vsSaveDays",
        "vs_top_n",
        "pif_weekday",
        "economic_victory",
        "group-power",
        "thp_week_gain",
        "thp_week_pct_gain",
        "pif_heavy_hitter",
        "vr_top_n",
        "group-rankPools",
        "r4_rotation",
        "heavy_hitter_pool",
        "r3_lottery",
        "r3_award",
        "group-donations",
        "donations_top",
        "donations_top_n",
        "group-awards",
        "alliance_star_mvp",
        "recognition",
        "group-storm",
        "storm_award",
        "storm_top",
        "group-events",
        "event_scores",
      ]);
    // Initial focus lands on the checked template, else the first item.
    await expect
      .poll(async () =>
        menu.locator('[role="menuitemradio"]').evaluateAll((items) => {
          const active = document.activeElement;
          return items.findIndex((item) => item === active);
        }),
      )
      .toBeGreaterThanOrEqual(0);

    await page.keyboard.press("ArrowDown");
    await expect
      .poll(async () =>
        menu.locator('[role="menuitemradio"]').evaluateAll((items) => {
          const active = document.activeElement;
          return items.findIndex((item) => item === active);
        }),
      )
      .toBeGreaterThan(0);

    await page.keyboard.press("Escape");
    await expect(page.getByTestId("trains-day-template-menu")).toHaveCount(0);
    await expect(weekDayLocator(page, fixture.today)).toBeFocused();
  });

  test("selecting a template paints the day", async ({ page, request }) => {
    const fixture = await setupPersistedTrainsWeek(request);
    await page.context().addCookies(fixture.cookies);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/trains");

    const paintDate = pickPaintDateInWeek(fixture);

    await openDayTemplateMenu(page, paintDate);
    await selectDayRule(page, "r3_lottery");
    await finishVipStepFreeChoice(page);

    await expect
      .poll(async () =>
        readDayRule(request, fixture.cookieHeader, fixture.weekStart, paintDate),
      )
      .toBe("rank_pool:r3:wheel");
  });

  test("painting one day does not change sibling days in the same week", async ({
    page,
    request,
  }) => {
    const fixture = await setupPersistedTrainsWeek(request);
    const economyRes = await request.post("/api/trains/schedule", {
      headers: {
        Cookie: fixture.cookieHeader,
        "Content-Type": "application/json",
      },
      data: {
        weekStart: fixture.weekStart,
        templateId: "tmpl_preset_economy_week",
      },
    });
    expect(economyRes.ok(), await economyRes.text()).toBeTruthy();

    const before = await readWeekRules(
      request,
      fixture.cookieHeader,
      fixture.weekStart,
    );
    const paintDate = pickPaintDateInWeek(fixture);
    const siblingDate = [...before.keys()].find((date) => date !== paintDate);
    expect(siblingDate).toBeTruthy();
    expect(before.get(paintDate)).toBe("rank_pool:r3:wheel");
    expect(before.get(siblingDate!)).toBe("rank_pool:r3:wheel");

    await page.context().addCookies(fixture.cookies);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/trains");

    await openDayTemplateMenu(page, paintDate);
    await selectDayRule(page, "r4_rotation");
    await finishVipStepFreeChoice(page);

    await expect
      .poll(async () =>
        readDayRule(request, fixture.cookieHeader, fixture.weekStart, paintDate),
      )
      .toBe("rank_pool:r4_plus:wheel");

    const after = await readWeekRules(
      request,
      fixture.cookieHeader,
      fixture.weekStart,
    );
    for (const [date, rule] of after) {
      expect(rule).toBe(
        date === paintDate ? "rank_pool:r4_plus:wheel" : "rank_pool:r3:wheel",
      );
    }
  });

  test("Top VS paint opens scope picker then paints with topN", async ({
    page,
    request,
  }) => {
    const fixture = await setupPersistedTrainsWeek(request);
    await page.context().addCookies(fixture.cookies);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/trains");

    const paintDate = pickPaintDateInWeek(fixture);

    await openDayTemplateMenu(page, paintDate);
    await selectDayRule(page, "vs_top_n");
    await expect(page.getByTestId("trains-topn-scope-picker")).toBeVisible();
    await page.getByTestId("trains-topn-scope-vs-5").click();
    await finishVipStepFreeChoice(page);

    // The scope is part of the painted rule — Top VS can never land without one.
    await expect
      .poll(async () =>
        readDayRule(request, fixture.cookieHeader, fixture.weekStart, paintDate),
      )
      .toBe("vs_top_n:5");
  });

  test("long-press VIP cancel paints Free choice VIP", async ({
    page,
    request,
  }) => {
    const fixture = await setupPersistedTrainsWeek(request);
    const paintDate = pickPaintDateInWeek(fixture);

    const seedVip = await request.patch("/api/trains/schedule/days", {
      headers: {
        Cookie: fixture.cookieHeader,
        "Content-Type": "application/json",
      },
      data: {
        dates: [paintDate],
        vipRule: { kind: "donations_second" },
      },
    });
    expect(seedVip.ok(), await seedVip.text()).toBeTruthy();

    await page.context().addCookies(fixture.cookies);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/trains");

    await openDayTemplateMenu(page, paintDate);
    await selectDayRule(page, "r3_lottery");
    await finishVipStepFreeChoice(page);

    await expect
      .poll(async () =>
        (
          await readWeekDayConfigs(
            request,
            fixture.cookieHeader,
            fixture.weekStart,
          )
        ).get(paintDate),
      )
      .toEqual({
        conductor: "rank_pool:r3:wheel",
        vip: "free_choice",
      });
  });

  test("long-press advances to VIP and can paint both rules", async ({
    page,
    request,
  }) => {
    const fixture = await setupPersistedTrainsWeek(request);
    const paintDate = pickPaintDateInWeek(fixture);

    await page.context().addCookies(fixture.cookies);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/trains");

    await openDayTemplateMenu(page, paintDate);
    await selectDayRule(page, "r3_lottery");
    await finishVipStepWithRule(page, "donations_second");

    await expect
      .poll(async () =>
        (
          await readWeekDayConfigs(
            request,
            fixture.cookieHeader,
            fixture.weekStart,
          )
        ).get(paintDate),
      )
      .toEqual({
        conductor: "rank_pool:r3:wheel",
        vip: "donations_second",
      });
  });

  test("day mechanism dialog can apply a VIP-only paint", async ({
    page,
    request,
  }) => {
    const fixture = await setupPersistedTrainsWeek(request);
    const paintDate = pickPaintDateInWeek(fixture);
    const before = (
      await readWeekDayConfigs(
        request,
        fixture.cookieHeader,
        fixture.weekStart,
      )
    ).get(paintDate);
    expect(before).toBeTruthy();

    await page.context().addCookies(fixture.cookies);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/trains");
    await waitForWeekScheduleInteractive(page, paintDate);

    const day = weekDayLocator(page, paintDate);
    await day.click();
    await page
      .getByRole("button", { name: "Change rule" })
      .first()
      .click();
    await page.getByTestId("trains-day-mechanism-target-vip").click();
    await page.getByTestId("trains-day-vip-row-donations_second").click();
    await page.getByTestId("trains-day-mechanism-picker-apply").click();

    await expect
      .poll(async () =>
        (
          await readWeekDayConfigs(
            request,
            fixture.cookieHeader,
            fixture.weekStart,
          )
        ).get(paintDate),
      )
      .toEqual({
        conductor: before!.conductor,
        vip: "donations_second",
      });
  });

  test("Top VS on a VS-break source day shows the advisory warning", async ({
    page,
    request,
  }) => {
    const fixture = await setupPersistedTrainsWeek(request);
    const monday = fixture.weekEnd;

    await page.context().addCookies(fixture.cookies);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/trains");
    await waitForWeekScheduleInteractive(page, monday);

    await weekDayLocator(page, monday).click();
    await page
      .getByRole("button", { name: "Change rule" })
      .first()
      .click();
    await page.getByTestId("trains-day-rule-row-vs_top_n").click();
    await page.getByTestId("trains-topn-scope-vs-5").click();

    await expect(
      page.getByTestId("trains-day-mechanism-source-day-warning"),
    ).toBeVisible();
    await expect(
      page.getByTestId("trains-day-mechanism-picker-apply"),
    ).toBeEnabled();
  });

  test("menu stays within the viewport when opened near the bottom-right edge", async ({
    page,
    request,
  }) => {
    const fixture = await setupPersistedTrainsWeek(request);
    await page.context().addCookies(fixture.cookies);
    // Tall enough for the week grid to be hittable; short enough that a
    // bottom-right open still requires clamp (menu max-height ≈ 20rem).
    await page.setViewportSize({ width: 1280, height: 640 });
    await page.goto("/trains");
    await waitForWeekScheduleInteractive(page, fixture.today);

    let corner = { x: 16, y: 16 };
    await expect(async () => {
      const day = weekDayLocator(page, fixture.today);
      await expect(day).toBeVisible();
      const box = await day.boundingBox();
      expect(box).not.toBeNull();
      // Stay inside the hit target: a 4px corner miss is easy on a short
      // viewport once the day-rule palette grows. Bottom-right of the cell
      // is still enough to require clamp.
      corner = {
        x: Math.max(16, box!.width - 16),
        y: Math.max(16, box!.height - 16),
      };
    }).toPass({ timeout: 15_000 });
    await openDayTemplateMenu(page, fixture.today, corner);

    const menu = page.getByTestId("trains-day-template-menu");
    const pad = 8;
    // Wait for layout clamp (pos set after measure) before asserting edges.
    await expect
      .poll(async () => {
        const menuBox = await menu.boundingBox();
        if (!menuBox) return null;
        return {
          leftOk: menuBox.x >= pad,
          topOk: menuBox.y >= pad,
          rightOk: menuBox.x + menuBox.width <= 1280 - pad,
          bottomOk: menuBox.y + menuBox.height <= 640 - pad,
          box: menuBox,
        };
      })
      .toMatchObject({
        leftOk: true,
        topOk: true,
        rightOk: true,
        bottomOk: true,
      });
  });

  test("mobile carousel long-press opens the template menu", async ({ page, request }) => {
    const fixture = await setupPersistedTrainsWeek(request);
    await page.context().addCookies(fixture.cookies);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/trains");
    await waitForWeekScheduleInteractive(page, fixture.today);

    const day = weekDayLocator(page, fixture.today);
    await longPressDay(page, day);

    await expect(page.getByTestId("trains-day-template-menu")).toBeVisible({
      timeout: 10_000,
    });
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("trains-day-template-menu")).toHaveCount(0);
  });

  test("maintainer painting a past day shows confirm dialog", async ({
    page,
    request,
  }) => {
    const fixture = await setupPersistedTrainsWeek(request, { maintainer: true });
    const pastDate = addCalendarDays(fixture.today, -1);
    test.skip(
      !isCalendarDateOnOrAfter(pastDate, fixture.weekStart),
      "No past day in the current train week to paint.",
    );

    await page.context().addCookies(fixture.cookies);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/trains");

    await openDayTemplateMenu(page, pastDate);
    await selectDayRule(page, "r3_lottery");
    await finishVipStepFreeChoice(page);
    await expect(page.getByRole("dialog", { name: /paint past train days/i })).toBeVisible();
    await page.getByTestId("trains-past-paint-confirm").click();
    await expect(page.getByRole("dialog", { name: /paint past train days/i })).toHaveCount(0);

    await expect
      .poll(async () =>
        readDayRule(request, fixture.cookieHeader, fixture.weekStart, pastDate),
      )
      .toBe("rank_pool:r3:wheel");
  });

  test("month view drafts a palette paint until save", async ({
    page,
    request,
  }) => {
    const fixture = await setupPersistedTrainsWeek(request);
    const paintDate = pickPaintDateInWeek(fixture);
    const before = await readDayRule(
      request,
      fixture.cookieHeader,
      fixture.weekStart,
      paintDate,
    );

    await page.context().addCookies(fixture.cookies);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/trains");
    await openMonthSchedule(page);

    await page.getByTestId("trains-month-toolbar-palette").click();
    await page.getByTestId("trains-month-paint-r3_lottery").click();
    await page
      .locator(`#hq-app-shell button[data-paint-date="${paintDate}"]`)
      .first()
      .click();

    await expect(page.getByTestId("trains-month-toolbar-save")).toBeVisible();
    expect(
      await readDayRule(
        request,
        fixture.cookieHeader,
        fixture.weekStart,
        paintDate,
      ),
    ).toBe(before);

    await page.getByTestId("trains-month-toolbar-save").click();
    await expect
      .poll(async () =>
        readDayRule(request, fixture.cookieHeader, fixture.weekStart, paintDate),
      )
      .toBe("rank_pool:r3:wheel");
  });

  test("month view shows save and discard fabs on a phone viewport", async ({
    page,
    request,
  }) => {
    const fixture = await setupPersistedTrainsWeek(request);
    const paintDate = pickPaintDateInWeek(fixture);
    const before = await readDayRule(
      request,
      fixture.cookieHeader,
      fixture.weekStart,
      paintDate,
    );

    await page.context().addCookies(fixture.cookies);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/trains");
    await openMonthSchedule(page);

    await page.getByTestId("trains-month-toolbar-palette").click();
    await page.getByTestId("trains-month-paint-r3_lottery").click();
    await page
      .locator(`#hq-app-shell button[data-paint-date="${paintDate}"]`)
      .first()
      .click();

    await expect(page.getByTestId("trains-month-paint-fabs")).toBeVisible();
    await expect(page.getByTestId("trains-month-paint-save-fab")).toBeVisible();
    await expect(page.getByTestId("trains-month-toolbar-save")).toBeHidden();
    expect(
      await readDayRule(
        request,
        fixture.cookieHeader,
        fixture.weekStart,
        paintDate,
      ),
    ).toBe(before);

    await page.getByTestId("trains-month-paint-save-fab").click();
    await expect
      .poll(async () =>
        readDayRule(request, fixture.cookieHeader, fixture.weekStart, paintDate),
      )
      .toBe("rank_pool:r3:wheel");
    await expect(page.getByTestId("trains-month-paint-fabs")).toHaveCount(0);
  });

  test("switching to week view with unsaved month paints asks to save or discard", async ({
    page,
    request,
  }) => {
    const fixture = await setupPersistedTrainsWeek(request);
    const paintDate = pickPaintDateInWeek(fixture);
    const before = await readDayRule(
      request,
      fixture.cookieHeader,
      fixture.weekStart,
      paintDate,
    );

    await page.context().addCookies(fixture.cookies);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/trains");
    await openMonthSchedule(page);

    await page.getByTestId("trains-month-toolbar-palette").click();
    await page.getByTestId("trains-month-paint-r3_lottery").click();
    await page
      .locator(`#hq-app-shell button[data-paint-date="${paintDate}"]`)
      .first()
      .click();
    await expect(page.getByTestId("trains-month-toolbar-save")).toBeVisible();

    await page.getByRole("tab", { name: /^week$/i }).click();
    await expect(page.getByTestId("dirty-navigation-dialog")).toBeVisible();
    await page.getByTestId("dirty-navigation-stay").click();
    await expect(page.getByTestId("dirty-navigation-dialog")).not.toBeVisible();
    await expect(page.getByTestId("trains-month-toolbar")).toBeVisible();
    expect(
      await readDayRule(
        request,
        fixture.cookieHeader,
        fixture.weekStart,
        paintDate,
      ),
    ).toBe(before);

    await page.getByRole("tab", { name: /^week$/i }).click();
    await expect(page.getByTestId("dirty-navigation-dialog")).toBeVisible();
    await page.getByTestId("dirty-navigation-save").click();
    await expect(page.getByTestId("dirty-navigation-dialog")).not.toBeVisible();
    await expect(page.getByRole("tab", { name: /^week$/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(weekDayLocator(page, paintDate)).toBeVisible();
    await expect
      .poll(async () =>
        readDayRule(request, fixture.cookieHeader, fixture.weekStart, paintDate),
      )
      .toBe("rank_pool:r3:wheel");
  });

  test("week chart stacks both tracks and the switcher changes the ritual", async ({
    page,
    request,
  }) => {
    const fixture = await setupPersistedTrainsWeek(request);
    await page.context().addCookies(fixture.cookies);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/trains?track=1");

    const shell = page.locator("#hq-app-shell");
    await expect(shell.getByTestId("trains-track-switch")).toHaveValue("1");
    await expect(shell.getByTestId("trains-week-track-1")).toBeVisible();
    await expect(shell.getByTestId("trains-week-track-2")).toBeVisible();

    const trackSwitch = shell.getByTestId("trains-track-switch");
    // The select is in the server HTML before hydration. A change made in
    // that window is discarded when React takes over, so retry until the
    // track navigation sticks.
    await expect(async () => {
      if ((await trackSwitch.inputValue()) !== "2") {
        await trackSwitch.selectOption("2");
      }
      await expect(page).toHaveURL(/track=2/, { timeout: 3_000 });
    }).toPass({ timeout: 20_000 });
    await expect(trackSwitch).toHaveValue("2");
  });
});
