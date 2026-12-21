import { describe, expect, it } from "vitest";

import { buildVsReportView } from "./report-view.shared";
import type { VsMemberRow } from "./member-performance.shared";
import type { VsWeekPayload } from "./weekly-view.shared";

function row(
  id: string,
  name: string,
  scores: Array<number | null>,
): VsMemberRow {
  const dates = [
    "2026-09-21",
    "2026-09-22",
    "2026-09-23",
    "2026-09-24",
    "2026-09-25",
    "2026-09-26",
  ];
  return {
    memberId: id,
    name,
    currentRank: 3,
    rosterStatus: "active",
    days: dates.map((date, i) => ({
      date,
      score: scores[i] == null ? null : String(scores[i]),
      state: scores[i] == null ? "missing" : "recorded",
      source: "hq",
    })),
    dailySubtotal: null,
    knownDays: scores.filter((s) => s != null).length,
    reportedTotal: null,
    counts: { required: 6, met: 0, missed: 0, excused: 0, unknown: 0 },
    status: "in_progress",
    excusal: "none",
    signal: { kind: "none", targetRank: null },
    actionNeeded: false,
    provisional: false,
  };
}

function payload(): VsWeekPayload {
  const dates = [
    "2026-09-21",
    "2026-09-22",
    "2026-09-23",
    "2026-09-24",
    "2026-09-25",
    "2026-09-26",
  ];
  return {
    weekStart: "2026-09-21",
    today: "2026-09-27",
    scope: "s",
    contextScope: "c",
    canEdit: true,
    leadDays: 1,
    plan: null,
    preferences: {
      version: 1,
      defaults: { mon: 1, tue: 10, wed: 10, thu: 1, fri: 10, sat: 10 },
    },
    days: dates.map((scoreDate, index) => ({
      scoreDate,
      trainDate: scoreDate,
      strategy: index < 4 ? "hard_save" : index === 4 ? "unrestricted" : "push",
      pushTopN: 10,
      heavyHitterReward: false,
      currentRule:
        index < 4
          ? { kind: "price_is_freight" as const, board: "weekday" as const }
          : index === 5
            ? { kind: "vs_top_n" as const, topN: 10 as const }
            : null,
      vipRule: null,
      locked: false,
      editable: true,
      override: false,
      conductorName: null,
    })),
    matchup: {
      id: "m1",
      version: 1,
      opponentName: "Foe",
      opponentTag: "FOE",
      opponentServer: 1,
      opponentDailyScores: [
        "100000000",
        "100000000",
        "100000000",
        "100000000",
        "100000000",
        "100000000",
      ],
      weekOutcome: "pending",
      reportedOurPoints: null,
      reportedOpponentPoints: null,
      reportedPointsAt: null,
      days: [],
      conflicts: [],
      sync: {
        status: "idle",
        errorCode: null,
        lastSyncedAt: null,
        conflicts: [],
        conflictToken: null,
      },
    },
    points: {
      alliancePoints: 0,
      opponentPoints: 0,
      remainingPoints: 13,
      victory: null,
      saturdayWinSecuresWeek: false,
      weekEnd: "2026-09-27",
    },
    pif: null,
    pifError: null,
    canImportAshed: false,
    ashedLinked: false,
    memberScoreChecks: {},
    allianceIdentity: { tag: "HQ", name: "HQ", server: 1 },
  };
}

describe("buildVsReportView", () => {
  it("builds a target-day scatter for Price Is Freight", () => {
    const report = buildVsReportView({
      payload: payload(),
      rows: [
        row("a", "Ada", [7_200_000, null, null, null, null, null]),
        row("b", "Bea", [8_000_000, null, null, null, null, null]),
        row("c", "Cid", [0, null, null, null, null, null]),
      ],
      scope: "2026-09-21",
    });
    expect(report.chartMode).toBe("scatter");
    expect(report.target).toBe(7_200_000);
    expect(report.scatter.length).toBe(3);
    expect(report.hasScores).toBe(true);
    expect(
      report.scatter.some((p) => p.name === "Cid" && p.callout === "no_show"),
    ).toBe(true);
  });

  it("uses distribution for hard-push days", () => {
    const report = buildVsReportView({
      payload: payload(),
      rows: [row("a", "Ada", [null, null, null, null, null, 12_000_000])],
      scope: "2026-09-26",
    });
    expect(report.chartMode).toBe("distribution");
    expect(report.target).toBeNull();
    expect(report.distribution).toEqual([12_000_000]);
  });

  it("keeps final paired totals when the saved outcome is a tie", () => {
    const week = payload();
    week.matchup!.days = [
      {
        recordedDate: "2026-09-21",
        outcome: "pending",
        finality: "final",
        totals: {
          ourScore: "9007199254740993",
          opponentScore: "9007199254740993",
        },
        id: "d1",
        version: 1,
        source: "hq_manual",
        hqConfirmed: true,
      },
    ];
    const report = buildVsReportView({
      payload: week,
      rows: [row("a", "Ada", [1, null, null, null, null, null])],
      scope: "2026-09-21",
    });
    expect(report.outcome).toBe("pending");
    expect(report.ourTotal).toBe("9007199254740993");
    expect(report.opponentTotal).toBe("9007199254740993");
  });

  it("sums member scores exactly when no confirmed total exists", () => {
    const ada = row("a", "Ada", [1, null, null, null, null, null]);
    const bea = row("b", "Bea", [2, null, null, null, null, null]);
    ada.days[0]!.score = "9007199254740993";
    const report = buildVsReportView({
      payload: payload(),
      rows: [ada, bea],
      scope: "2026-09-21",
    });
    expect(report.ourTotal).toBe("9007199254740995");
  });

  it("limits daily attention to the selected date", () => {
    const ada = row("a", "Ada", [1, 1, null, null, null, null]);
    ada.days[0]!.policyFloor = 10;
    ada.days[1]!.policyFloor = 10;
    const report = buildVsReportView({
      payload: payload(),
      rows: [ada],
      scope: "2026-09-21",
    });
    expect(report.attention).toEqual([]);
  });

  it("does not let future missing days clear a current-week streak", () => {
    const week = payload();
    week.today = "2026-09-22";
    const ada = row("a", "Ada", [1, 1, null, null, null, null]);
    ada.days[0]!.policyFloor = 10;
    ada.days[1]!.policyFloor = 10;
    const report = buildVsReportView({
      payload: week,
      rows: [ada],
      scope: "week",
    });
    expect(report.attention.some((item) => item.kind === "below_streak")).toBe(
      true,
    );
  });

  it("uses per-day policy floors from member rows", () => {
    const week = payload();
    week.days[0]!.currentRule = { kind: "economic_victory" };
    const ada = row("a", "Ada", [100, null, null, null, null, null]);
    ada.days[0]!.policyFloor = 8_500_000;
    const report = buildVsReportView({
      payload: week,
      rows: [ada],
      scope: "2026-09-21",
    });
    expect(report.floor).toBe(8_500_000);
  });

  it("plots weekly economic-victory scores against each day's target", () => {
    const week = payload();
    week.days = week.days.map((day) => ({
      ...day,
      currentRule: { kind: "economic_victory" as const },
    }));
    week.matchup!.days = [
      {
        recordedDate: "2026-09-21",
        outcome: "won",
        finality: "final",
        totals: { ourScore: "10000000", opponentScore: "10000000" },
        id: "d1",
        version: 1,
        source: "hq_manual",
        hqConfirmed: true,
      },
      {
        recordedDate: "2026-09-22",
        outcome: "won",
        finality: "final",
        totals: { ourScore: "20000000", opponentScore: "20000000" },
        id: "d2",
        version: 1,
        source: "hq_manual",
        hqConfirmed: true,
      },
    ];
    const report = buildVsReportView({
      payload: week,
      rows: [row("a", "Ada", [10_000_000, 20_000_000, null, null, null, null])],
      scope: "week",
    });
    expect(report.chartMode).toBe("scatter");
    expect(report.scatter[0]?.effectiveness).toBe(0);
  });

  it("aggregates weekly contribution from member sums and opponent totals", () => {
    const report = buildVsReportView({
      payload: payload(),
      rows: [
        row("a", "Ada", [10, 20, 0, 0, 0, 0]),
        row("b", "Bea", [5, 5, 0, 0, 0, 0]),
      ],
      scope: "week",
    });
    expect(report.contribution[0]?.running).toBe(30);
    expect(report.contribution[0]?.opponentTotal).toBe(600_000_000);
  });
});
