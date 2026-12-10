import { describe, expect, it } from "vitest";

import {
  effectiveBaseVr,
  vrBreakdownTerms,
  WAR_RANK_VR_BONUS_MAX,
  WEEKLY_PASS_BOOST,
} from "@/lib/vr/effective-vr.shared";
import {
  buildLeaderboardRows,
  buildTakedownTeams,
  formatDailyDiscordReport,
  formatTakedownReport,
  formatVrLeaderboard,
  memberTotalHeroPower,
} from "@/lib/vr/leaderboard";

function sampleRow(
  id: string,
  vr: number,
  thp: number,
  name?: string,
  weeklyPassActive = false,
  warRankVrBonus = 0,
) {
  return {
    ashedMemberId: id,
    memberName: name ?? id,
    highestBaseVr: vr,
    instituteLevel: 1,
    totalHeroPower: thp,
    kills: null,
    weeklyPassActive,
    warRankVrBonus,
    flagged: false,
    flagReason: null,
  };
}

describe("leaderboard", () => {
  it("sorts by VR desc then THP desc", () => {
    const rows = buildLeaderboardRows(
      [
        {
          id: "1",
          allianceId: "a",
          ashedMemberId: "m1",
          seasonKey: "1",
          highestBaseVr: 5000,
          instituteLevel: 20,
          flaggedAt: null,
          flagReason: null,
          updatedByDiscordUserId: null,
          updatedByHqUserId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        {
          id: "2",
          allianceId: "a",
          ashedMemberId: "m2",
          seasonKey: "1",
          highestBaseVr: 5000,
          instituteLevel: 20,
          flaggedAt: null,
          flagReason: null,
          updatedByDiscordUserId: null,
          updatedByHqUserId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
      [
        { id: "m1", current_name: "Alpha", total_hero_power: 100 },
        { id: "m2", current_name: "Beta", total_hero_power: 200 },
      ] as never[],
      [],
      "1",
    );
    expect(rows[0]?.ashedMemberId).toBe("m2");
  });

  it("sorts standings by base VR even when weekly pass is active", () => {
    const rows = buildLeaderboardRows(
      [
        {
          id: "1",
          allianceId: "a",
          ashedMemberId: "pass-holder",
          seasonKey: "5",
          highestBaseVr: 12000,
          instituteLevel: 54,
          flaggedAt: null,
          flagReason: null,
          updatedByDiscordUserId: null,
          updatedByHqUserId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        {
          id: "2",
          allianceId: "a",
          ashedMemberId: "base-leader",
          seasonKey: "5",
          highestBaseVr: 12200,
          instituteLevel: 55,
          flaggedAt: null,
          flagReason: null,
          updatedByDiscordUserId: null,
          updatedByHqUserId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
      [
        { id: "pass-holder", current_name: "Pass Holder", total_hero_power: 100 },
        { id: "base-leader", current_name: "Base Leader", total_hero_power: 100 },
      ] as never[],
      [],
      "5",
      new Map([["pass-holder", true]]),
    );

    expect(rows.map((row) => row.ashedMemberId)).toEqual([
      "base-leader",
      "pass-holder",
    ]);
    expect(rows.find((row) => row.ashedMemberId === "pass-holder"))
      .toMatchObject({ weeklyPassActive: true, highestBaseVr: 12000 });
  });

  it("prefers commander THP stats map values", () => {
    const rows = buildLeaderboardRows(
      [
        {
          id: "1",
          allianceId: "a",
          ashedMemberId: "m1",
          seasonKey: "1",
          highestBaseVr: 1000,
          instituteLevel: 10,
          flaggedAt: null,
          flagReason: null,
          updatedByDiscordUserId: null,
          updatedByHqUserId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
      [{ id: "m1", current_name: "Alpha", total_hero_power: 4_200_000 } as never],
      [],
      "1",
      undefined,
      new Map([["m1", { currentTotalHeroPower: 9_999_999 }]]),
    );
    expect(rows[0]?.totalHeroPower).toBe(9_999_999);
    expect(rows[0]?.kills).toBeNull();
  });

  it("carries commander kills from the stats map", () => {
    const rows = buildLeaderboardRows(
      [
        {
          id: "1",
          allianceId: "a",
          ashedMemberId: "m1",
          seasonKey: "1",
          highestBaseVr: 1000,
          instituteLevel: 10,
          flaggedAt: null,
          flagReason: null,
          updatedByDiscordUserId: null,
          updatedByHqUserId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
      [{ id: "m1", current_name: "Alpha", total_hero_power: 100 } as never],
      [],
      "1",
      undefined,
      new Map([["m1", { currentTotalHeroPower: 100, currentKills: 1_234_567.4 }]]),
    );
    expect(rows[0]?.kills).toBe(1_234_567);
  });

  it("formats daily report via formatVrLeaderboard", () => {
    expect(
      formatDailyDiscordReport(
        [sampleRow("m1", 7500, 1000, "Alpha")],
        "42",
      ),
    ).toMatch(/7500 VR/);
  });

  it("limits formatVrLeaderboard to top 25", () => {
    const rows = Array.from({ length: 30 }, (_, index) =>
      sampleRow(`m${index}`, 5000 - index, index, `P${index}`),
    );
    const formatted = formatVrLeaderboard(rows, "1", { limit: 25 });
    expect(formatted.match(/^\d+\./gm)).toHaveLength(25);
  });

  it("builds a 2-team takedown plan with snake THP assignment", () => {
    const rows = [
      sampleRow("lead1", 7500, 900, "Lead1"),
      sampleRow("lead2", 7000, 850, "Lead2"),
      sampleRow("f1", 6500, 800, "F1"),
      sampleRow("f2", 6400, 790, "F2"),
      sampleRow("f3", 6300, 780, "F3"),
      sampleRow("f4", 6200, 770, "F4"),
      sampleRow("f5", 6100, 760, "F5"),
      sampleRow("f6", 6000, 750, "F6"),
      sampleRow("f7", 5900, 740, "F7"),
      sampleRow("f8", 5800, 730, "F8"),
    ];

    const result = buildTakedownTeams(rows, 2);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.teams).toHaveLength(2);
    expect(result.teams[0]?.rallyLead.memberName).toBe("Lead1");
    expect(result.teams[1]?.rallyLead.memberName).toBe("Lead2");
    expect(result.teams[0]?.fillers.map((f) => f.memberName)).toEqual([
      "F1",
      "F4",
      "F5",
      "F8",
    ]);
    expect(result.teams[1]?.fillers.map((f) => f.memberName)).toEqual([
      "F2",
      "F3",
      "F6",
      "F7",
    ]);

    const formatted = formatTakedownReport(result.teams, "3", "LFgo");
    expect(formatted).toMatch(/2 takedown teams \(LFgo\)/);
    expect(formatted).toMatch(/inherits 7500 VR/);
  });

  it("returns insufficient players when roster is too small", () => {
    const result = buildTakedownTeams([sampleRow("m1", 7500, 100)], 2);
    expect(result).toEqual({
      ok: false,
      error: "insufficient_players",
      needed: 10,
      have: 1,
    });
  });

  it("rejects non-positive team counts", () => {
    const result = buildTakedownTeams([sampleRow("m1", 7500, 100)], 0);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.needed).toBe(5);
  });

  it("effectiveBaseVr adds weekly pass boost when active", () => {
    expect(effectiveBaseVr(7500, false)).toBe(7500);
    expect(effectiveBaseVr(7500, true)).toBe(7500 + WEEKLY_PASS_BOOST);
  });

  it("ignores the Faction War Rank bonus before season 6", () => {
    expect(effectiveBaseVr(8000, true, 500, "5")).toBe(8000 + WEEKLY_PASS_BOOST);
    expect(vrBreakdownTerms(8000, true, 500, "5")).toEqual([
      8000,
      WEEKLY_PASS_BOOST,
    ]);
  });

  it("effectiveBaseVr adds the Faction War Rank bonus with or without the pass", () => {
    expect(effectiveBaseVr(8000, false, 500, "6")).toBe(8500);
    expect(effectiveBaseVr(8000, true, 500, "6")).toBe(8000 + WEEKLY_PASS_BOOST + 500);
    expect(effectiveBaseVr(8000, true, -50)).toBe(8000 + WEEKLY_PASS_BOOST);
    expect(effectiveBaseVr(8000, false, WAR_RANK_VR_BONUS_MAX + 1)).toBe(
      8000 + WAR_RANK_VR_BONUS_MAX,
    );
  });

  it("vrBreakdownTerms lists only the boosts that apply", () => {
    expect(vrBreakdownTerms(8000, false)).toEqual([8000]);
    expect(vrBreakdownTerms(8000, true)).toEqual([8000, WEEKLY_PASS_BOOST]);
    expect(vrBreakdownTerms(8000, true, 500, "6")).toEqual([
      8000,
      WEEKLY_PASS_BOOST,
      500,
    ]);
    expect(vrBreakdownTerms(8000, false, 500, "6")).toEqual([8000, 500]);
  });

  it("defaults the weekly pass on and the war rank bonus to zero for unmapped members", () => {
    const rows = buildLeaderboardRows(
      [
        {
          id: "1",
          allianceId: "a",
          ashedMemberId: "m1",
          seasonKey: "6",
          highestBaseVr: 8000,
          instituteLevel: 18,
          flaggedAt: null,
          flagReason: null,
          updatedByDiscordUserId: null,
          updatedByHqUserId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
      [{ id: "m1", current_name: "One", total_hero_power: 1 }] as never[],
      [],
      "6",
    );
    expect(rows[0]).toMatchObject({ weeklyPassActive: true, warRankVrBonus: 0 });

    const withBonus = buildLeaderboardRows(
      [
        {
          id: "1",
          allianceId: "a",
          ashedMemberId: "m1",
          seasonKey: "6",
          highestBaseVr: 8000,
          instituteLevel: 18,
          flaggedAt: null,
          flagReason: null,
          updatedByDiscordUserId: null,
          updatedByHqUserId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
      [{ id: "m1", current_name: "One", total_hero_power: 1 }] as never[],
      [],
      "6",
      new Map([["m1", false]]),
      undefined,
      new Map([["m1", 500]]),
    );
    expect(withBonus[0]).toMatchObject({
      weeklyPassActive: false,
      warRankVrBonus: 500,
    });
  });

  it("selects takedown leads using the Faction War Rank bonus", () => {
    const rows = [
      sampleRow("base-leader", 8000, 900, "Base Leader", true),
      sampleRow("war-rank", 7600, 850, "War Rank", true, 500),
      ...Array.from({ length: 8 }, (_, index) =>
        sampleRow(`m${index + 1}`, 7000 - index * 100, 800 - index * 10, `P${index}`),
      ),
    ];

    const result = buildTakedownTeams(rows, 1);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.teams[0]?.rallyLead.ashedMemberId).toBe("war-rank");
    expect(result.teams[0]?.effectiveVr).toBe(7600 + WEEKLY_PASS_BOOST + 500);
  });

  it("buildTakedownTeams uses effective VR when weekly pass is active", () => {
    const rows = [
      sampleRow("lead1", 7500, 900, "Lead1", true),
      ...Array.from({ length: 9 }, (_, index) =>
        sampleRow(`m${index + 2}`, 7000 - index * 100, 800 - index * 10, `P${index}`),
      ),
    ];

    const result = buildTakedownTeams(rows, 2);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.teams[0]?.effectiveVr).toBe(7750);
    const formatted = formatTakedownReport(result.teams, "3", "LFgo");
    expect(formatted).toMatch(/inherits 7750 VR/);
  });

  it("selects takedown leads by effective VR without changing standings rank", () => {
    const rows = [
      sampleRow("base-leader", 7600, 900, "Base Leader"),
      sampleRow("pass-holder", 7500, 850, "Pass Holder", true),
      ...Array.from({ length: 8 }, (_, index) =>
        sampleRow(`m${index + 1}`, 7000 - index * 100, 800 - index * 10, `P${index}`),
      ),
    ];

    const result = buildTakedownTeams(rows, 1);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.teams[0]?.rallyLead.ashedMemberId).toBe("pass-holder");
    expect(result.teams[0]?.effectiveVr).toBe(7750);
    expect(rows.map((row) => row.ashedMemberId).slice(0, 2)).toEqual([
      "base-leader",
      "pass-holder",
    ]);
  });
});
