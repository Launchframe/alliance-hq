import { beforeEach, describe, expect, it, vi } from "vitest";

import type { TrainSeasonPhase, TrainWeekRole } from "@/lib/trains/rules/resolve.shared";

const mocks = vi.hoisted(() => ({
  loadTimeOffAvailability: vi.fn(),
  getEffectiveSeasonForAlliance: vi.fn(),
  getConductorRecord: vi.fn(),
  upsertConductorDraft: vi.fn(),
  assignVipOnLockedConductor: vi.fn(),
  resolveRollDayConfig: vi.fn(),
  loadAllianceTrainLeadTimeDays: vi.fn(),
  getMemberRankAsOf: vi.fn(),
  resolveConductorQualificationGateApplies: vi.fn(),
  listDaySpinExcludedMemberIds: vi.fn(),
  recordDaySpinExclusion: vi.fn(),
  loadDonationBoardForTrainDate: vi.fn(),
  loadThpWeekGainBoardForTrainDate: vi.fn(),
  loadThpWeekPctGainBoardForTrainDate: vi.fn(),
  loadStormCategoryBoard: vi.fn(),
  previousWeekRole: { value: null as TrainWeekRole | null },
  seasonPhase: { value: "season" as TrainSeasonPhase },
}));

vi.mock("@/lib/time-off/availability.server", () => ({
  loadTimeOffAvailability: mocks.loadTimeOffAvailability,
}));

vi.mock("@/lib/game-season/sync", () => ({
  getEffectiveSeasonForAlliance: mocks.getEffectiveSeasonForAlliance,
}));

vi.mock("@/lib/trains/alliance-train-lead-time.server", () => ({
  loadAllianceTrainLeadTimeDays: mocks.loadAllianceTrainLeadTimeDays,
}));

vi.mock("@/lib/trains/repository", () => ({
  getConductorRecord: mocks.getConductorRecord,
  upsertConductorDraft: mocks.upsertConductorDraft,
  assignVipOnLockedConductor: mocks.assignVipOnLockedConductor,
}));

vi.mock("@/lib/trains/day-config-resolve.server", () => ({
  resolveRollDayConfig: mocks.resolveRollDayConfig,
}));

vi.mock("@/lib/trains/rank-history", () => ({
  getAllianceRanksAsOf: vi.fn(),
  getMemberRankAsOf: mocks.getMemberRankAsOf,
  resolveMemberPoolAllianceRank: vi.fn(),
  memberIdsEligibleForPoolType: vi.fn(),
}));

vi.mock("@/lib/trains/train-conductor-minimums.server", () => ({
  evaluateConductorQualification: vi.fn(),
  filterMemberIdsByConductorMinimums: vi.fn(),
  loadTrainConductorMinimums: vi.fn(),
  resolveConductorQualificationGateApplies:
    mocks.resolveConductorQualificationGateApplies,
  resolvePoolRespectsConductorMinimums: vi.fn(),
}));

vi.mock("@/lib/trains/day-spin-exclusions.server", () => ({
  listDaySpinExcludedMemberIds: mocks.listDaySpinExcludedMemberIds,
  recordDaySpinExclusion: mocks.recordDaySpinExclusion,
}));

vi.mock("@/lib/trains/donation-board.server", () => ({
  loadDonationBoardForTrainDate: mocks.loadDonationBoardForTrainDate,
}));

vi.mock("@/lib/trains/thp-week-gain.server", () => ({
  loadThpWeekGainBoardForTrainDate: mocks.loadThpWeekGainBoardForTrainDate,
  loadThpWeekPctGainBoardForTrainDate: mocks.loadThpWeekPctGainBoardForTrainDate,
}));

vi.mock("@/lib/trains/storm-boards.server", () => ({
  loadStormCategoryBoard: mocks.loadStormCategoryBoard,
}));

// Same unwrapping as the real module, with the DB-backed context controlled
// by the test (the real loaders are covered in resolve-context.server.test).
vi.mock("@/lib/trains/rules/resolve-context.server", async () => {
  const shared = await import("@/lib/trains/rules/resolve.shared");
  return {
    resolveRuleBranchesForDate: async (input: {
      conductorRule: Parameters<typeof shared.resolveConductorRule>[0];
      vipRule: Parameters<typeof shared.resolveVipRule>[0];
    }) => {
      const context = {
        previousWeekRole: mocks.previousWeekRole.value,
        seasonPhase: mocks.seasonPhase.value,
      };
      const conductorRule = shared.resolveConductorRule(
        input.conductorRule,
        context,
      );
      return {
        conductorRule,
        vipRule: shared.resolveVipRule(input.vipRule, context),
        conductorBranchUnresolved:
          input.conductorRule != null && conductorRule == null,
      };
    },
  };
});

vi.mock("@/lib/trains/game-time", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/trains/game-time")>();
  return { ...actual, getServerCalendarDate: () => "2099-06-15" };
});

import { rollForConductor, rollForVip } from "@/lib/trains/service";

const DATE = "2099-06-20";

const board = [
  { memberId: "a", memberName: "Alpha", donationScore: 9_000 },
  { memberId: "b", memberName: "Beta", donationScore: 7_000 },
  { memberId: "c", memberName: "Gamma", donationScore: 5_000 },
  { memberId: "d", memberName: "Delta", donationScore: 1_000 },
];

function paint(conductorRule: unknown, vipRule: unknown = { kind: "none" }) {
  mocks.resolveRollDayConfig.mockResolvedValue({
    conductorRule,
    vipRule,
    dayConfigId: "dc1",
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.previousWeekRole.value = null;
  mocks.seasonPhase.value = "season";
  mocks.getEffectiveSeasonForAlliance.mockResolvedValue({ seasonKey: "3" });
  mocks.loadAllianceTrainLeadTimeDays.mockResolvedValue(1);
  mocks.loadTimeOffAvailability.mockResolvedValue({
    awayMemberIds: new Set<string>(),
  });
  mocks.getConductorRecord.mockResolvedValue(null);
  mocks.getMemberRankAsOf.mockResolvedValue({ id: "rank-1" });
  mocks.resolveConductorQualificationGateApplies.mockResolvedValue(false);
  mocks.listDaySpinExcludedMemberIds.mockResolvedValue([]);
  mocks.recordDaySpinExclusion.mockResolvedValue(undefined);
  mocks.upsertConductorDraft.mockResolvedValue({});
  mocks.assignVipOnLockedConductor.mockResolvedValue({});
  mocks.loadDonationBoardForTrainDate.mockResolvedValue({
    range: { startDate: "2099-06-08", endDate: "2099-06-14" },
    board,
  });
});

describe("rollForConductor donations", () => {
  it("assigns the top donor automatically for donations_top (score day)", async () => {
    paint({ kind: "donations_top" });

    const result = await rollForConductor({ allianceId: "a1", date: DATE });

    expect(mocks.loadDonationBoardForTrainDate).toHaveBeenCalledWith({
      allianceId: "a1",
      trainDate: DATE,
      window: "score_day",
      leadDays: 1,
    });
    expect(result).toMatchObject({
      memberId: "a",
      isAutomatic: true,
      mechanism: "donations_top",
    });
    expect(mocks.upsertConductorDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        conductorMemberId: "a",
        conductorRule: { kind: "donations_top" },
      }),
    );
    expect(mocks.recordDaySpinExclusion).not.toHaveBeenCalled();
  });

  it("treats donations_top_n with topN 1 as automatic over its own window", async () => {
    paint({ kind: "donations_top_n", topN: 1, window: "previous_week" });

    const result = await rollForConductor({ allianceId: "a1", date: DATE });

    expect(mocks.loadDonationBoardForTrainDate).toHaveBeenCalledWith(
      expect.objectContaining({ window: "previous_week" }),
    );
    expect(result).toMatchObject({ memberId: "a", isAutomatic: true });
  });

  it("raffles among the Top N donors who are not on time off", async () => {
    paint({ kind: "donations_top_n", topN: 3, window: "previous_week" });
    mocks.loadTimeOffAvailability.mockResolvedValue({
      awayMemberIds: new Set(["a"]),
    });

    const result = await rollForConductor({ allianceId: "a1", date: DATE });

    expect(result.isAutomatic).toBe(false);
    expect(result.wheelCandidates?.map((row) => row.memberId)).toEqual([
      "b",
      "c",
    ]);
    expect(["b", "c"]).toContain(result.memberId);
    expect(mocks.recordDaySpinExclusion).toHaveBeenCalledWith(
      expect.objectContaining({ memberId: result.memberId }),
    );
  });

  it("skips members already drawn today when raffling", async () => {
    paint({ kind: "donations_top_n", topN: 2, window: "previous_week" });
    mocks.listDaySpinExcludedMemberIds.mockResolvedValue(["a"]);

    const result = await rollForConductor({ allianceId: "a1", date: DATE });

    expect(result.wheelCandidates?.map((row) => row.memberId)).toEqual(["b"]);
    expect(result.memberId).toBe("b");
  });

  it("fails when the only top donor is on time off", async () => {
    paint({ kind: "donations_top" });
    mocks.loadTimeOffAvailability.mockResolvedValue({
      awayMemberIds: new Set(["a"]),
    });

    await expect(
      rollForConductor({ allianceId: "a1", date: DATE }),
    ).rejects.toMatchObject({ details: { code: "POOL_UNAVAILABLE" } });
    expect(mocks.upsertConductorDraft).not.toHaveBeenCalled();
  });

  it("propagates a missing-donation-data error without persisting", async () => {
    paint({ kind: "donations_top" });
    mocks.loadDonationBoardForTrainDate.mockRejectedValue(
      Object.assign(new Error("No donation scores found."), {
        details: { code: "NO_WHEEL_CANDIDATES", candidateKind: "donation" },
      }),
    );

    await expect(
      rollForConductor({ allianceId: "a1", date: DATE }),
    ).rejects.toMatchObject({
      details: { code: "NO_WHEEL_CANDIDATES", candidateKind: "donation" },
    });
    expect(mocks.upsertConductorDraft).not.toHaveBeenCalled();
  });
});

describe("rollForConductor THP week gain", () => {
  const thpBoard = (gains: Array<[string, number]>) => ({
    range: { startDate: "2099-06-08", endDate: "2099-06-14" },
    board: gains.map(([memberId, thpWeekGain]) => ({
      memberId,
      memberName: memberId.toUpperCase(),
      thpWeekGain,
    })),
  });

  it("assigns the single highest gainer automatically", async () => {
    paint({ kind: "thp_week_gain" });
    mocks.loadThpWeekGainBoardForTrainDate.mockResolvedValue(
      thpBoard([
        ["a", 900],
        ["b", 400],
      ]),
    );

    const result = await rollForConductor({ allianceId: "a1", date: DATE });

    expect(mocks.loadThpWeekGainBoardForTrainDate).toHaveBeenCalledWith({
      allianceId: "a1",
      trainDate: DATE,
    });
    expect(result).toMatchObject({ memberId: "a", isAutomatic: true });
    expect(mocks.upsertConductorDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        conductorMemberId: "a",
        conductorRule: { kind: "thp_week_gain" },
      }),
    );
  });

  it("sends a tie at the top to the wheel, minus anyone on time off", async () => {
    paint({ kind: "thp_week_gain" });
    mocks.loadThpWeekGainBoardForTrainDate.mockResolvedValue(
      thpBoard([
        ["a", 900],
        ["b", 900],
        ["c", 900],
        ["d", 100],
      ]),
    );
    mocks.loadTimeOffAvailability.mockResolvedValue({
      awayMemberIds: new Set(["a"]),
    });

    const result = await rollForConductor({ allianceId: "a1", date: DATE });

    expect(result.isAutomatic).toBe(false);
    expect(result.wheelCandidates?.map((row) => row.memberId)).toEqual([
      "b",
      "c",
    ]);
  });

  it("reports no data when nobody gained", async () => {
    paint({ kind: "thp_week_gain" });
    mocks.loadThpWeekGainBoardForTrainDate.mockResolvedValue(
      thpBoard([["a", 0]]),
    );

    await expect(
      rollForConductor({ allianceId: "a1", date: DATE }),
    ).rejects.toMatchObject({
      details: { code: "NO_WHEEL_CANDIDATES", candidateKind: "thp" },
    });
    expect(mocks.upsertConductorDraft).not.toHaveBeenCalled();
  });

  it("reports no data when no member has both snapshots", async () => {
    paint({ kind: "thp_week_gain" });
    mocks.loadThpWeekGainBoardForTrainDate.mockResolvedValue(thpBoard([]));

    await expect(
      rollForConductor({ allianceId: "a1", date: DATE }),
    ).rejects.toMatchObject({
      details: { code: "NO_WHEEL_CANDIDATES", candidateKind: "thp" },
    });
  });
});

describe("rollForConductor THP percentage gain", () => {
  it("assigns the highest percentage gainer when the scope is 1", async () => {
    paint({ kind: "thp_week_pct_gain", topN: 1 });
    mocks.loadThpWeekPctGainBoardForTrainDate.mockResolvedValue({
      range: { startDate: "2099-06-08", endDate: "2099-06-14" },
      board: [
        { memberId: "fast", memberName: "Fast", thpWeekPctGain: 2 },
        { memberId: "slow", memberName: "Slow", thpWeekPctGain: 0.2 },
      ],
    });

    const result = await rollForConductor({ allianceId: "a1", date: DATE });

    expect(result).toMatchObject({ memberId: "fast", isAutomatic: true });
    expect(mocks.loadThpWeekGainBoardForTrainDate).not.toHaveBeenCalled();
  });

  it("raffles a wider percentage scope", async () => {
    paint({ kind: "thp_week_pct_gain", topN: 3 });
    mocks.loadThpWeekPctGainBoardForTrainDate.mockResolvedValue({
      range: { startDate: "2099-06-08", endDate: "2099-06-14" },
      board: [
        { memberId: "a", memberName: "A", thpWeekPctGain: 3 },
        { memberId: "b", memberName: "B", thpWeekPctGain: 2 },
        { memberId: "c", memberName: "C", thpWeekPctGain: 1 },
      ],
    });

    const result = await rollForConductor({ allianceId: "a1", date: DATE });

    expect(result.isAutomatic).toBe(false);
    expect(result.wheelCandidates?.map((row) => row.memberId)).toEqual([
      "a",
      "b",
      "c",
    ]);
  });
});

describe("rollForConductor storm top board", () => {
  it("assigns the top category score for the team", async () => {
    paint({
      kind: "storm_top",
      event: "desert_storm",
      team: "A",
      category: "capture",
      topN: 1,
    });
    mocks.loadStormCategoryBoard.mockResolvedValue([
      { memberId: "cap", memberName: "Cap", eventScore: "50" },
      { memberId: "other", memberName: "Other", eventScore: "10" },
    ]);

    const result = await rollForConductor({ allianceId: "a1", date: DATE });

    expect(mocks.loadStormCategoryBoard).toHaveBeenCalledWith({
      allianceId: "a1",
      event: "desert_storm",
      team: "A",
      category: "capture",
    });
    expect(result).toMatchObject({ memberId: "cap", isAutomatic: true });
  });

  it("asks for a manual vouch when the category board is empty", async () => {
    paint({
      kind: "storm_top",
      event: "canyon_storm",
      team: "B",
      category: "kills",
      topN: 1,
    });
    mocks.loadStormCategoryBoard.mockResolvedValue([]);

    await expect(
      rollForConductor({ allianceId: "a1", date: DATE }),
    ).rejects.toMatchObject({
      details: { code: "NO_WHEEL_CANDIDATES", candidateKind: "event" },
    });
  });
});

describe("rollForConductor manual awards", () => {
  it.each([
    [{ kind: "recognition" }, /Recognition/],
    [{ kind: "alliance_star_mvp" }, /Alliance Star/],
    [
      { kind: "storm_award", event: "canyon_storm", team: "A", role: "mvp" },
      /Storm award/,
    ],
  ])("never spins %j — an officer picks", async (rule, message) => {
    paint(rule);

    await expect(
      rollForConductor({ allianceId: "a1", date: DATE }),
    ).rejects.toThrow(message);
    expect(mocks.upsertConductorDraft).not.toHaveBeenCalled();
  });
});

describe("rollForConductor branch resolution", () => {
  const constructionBranch = {
    kind: "week_role_branch",
    push: { kind: "thp_week_gain" },
    economy: { kind: "recognition" },
  };

  it("rolls the push leaf and snapshots the painted branch", async () => {
    paint(constructionBranch);
    mocks.previousWeekRole.value = "push";
    mocks.loadThpWeekGainBoardForTrainDate.mockResolvedValue({
      range: { startDate: "2099-06-08", endDate: "2099-06-14" },
      board: [{ memberId: "a", memberName: "Alpha", thpWeekGain: 10 }],
    });

    const result = await rollForConductor({ allianceId: "a1", date: DATE });

    expect(result).toMatchObject({
      memberId: "a",
      rule: { kind: "thp_week_gain" },
    });
    expect(mocks.upsertConductorDraft).toHaveBeenCalledWith(
      expect.objectContaining({ conductorRule: constructionBranch }),
    );
  });

  it("resolves the economy leaf to a manual award", async () => {
    paint(constructionBranch);
    mocks.previousWeekRole.value = "economy";

    await expect(
      rollForConductor({ allianceId: "a1", date: DATE }),
    ).rejects.toThrow(/Recognition/);
  });

  it("asks for a manual pick when last week's role is not marked", async () => {
    paint(constructionBranch);
    mocks.previousWeekRole.value = null;

    await expect(
      rollForConductor({ allianceId: "a1", date: DATE }),
    ).rejects.toThrow(/pick the conductor manually/);
    expect(mocks.loadThpWeekGainBoardForTrainDate).not.toHaveBeenCalled();
    expect(mocks.upsertConductorDraft).not.toHaveBeenCalled();
  });

  it("follows the alliance season phase for season_phase_branch", async () => {
    paint({
      kind: "season_phase_branch",
      season: { kind: "donations_top" },
      offSeason: { kind: "recognition" },
    });

    mocks.seasonPhase.value = "season";
    await expect(
      rollForConductor({ allianceId: "a1", date: DATE }),
    ).resolves.toMatchObject({ memberId: "a", rule: { kind: "donations_top" } });

    mocks.seasonPhase.value = "off_season";
    await expect(
      rollForConductor({ allianceId: "a1", date: DATE }),
    ).rejects.toThrow(/Recognition/);
  });
});

describe("rollForVip donations and manual awards", () => {
  beforeEach(() => {
    mocks.getConductorRecord.mockResolvedValue({
      lockedAt: new Date("2099-06-19T00:00:00Z"),
      conductorMemberId: "a",
    });
  });

  it("assigns the board's #2 donor for donations_second", async () => {
    paint({ kind: "donations_top" }, { kind: "donations_second" });

    const result = await rollForVip({ allianceId: "a1", date: DATE });

    expect(mocks.loadDonationBoardForTrainDate).toHaveBeenCalledWith(
      expect.objectContaining({ window: "score_day" }),
    );
    expect(result).toMatchObject({ memberId: "b", isAutomatic: true });
    expect(mocks.assignVipOnLockedConductor).toHaveBeenCalledWith(
      expect.objectContaining({
        vipMemberId: "b",
        vipRule: { kind: "donations_second" },
      }),
    );
  });

  it("asks for a manual VIP when the conductor holds the #2 spot", async () => {
    paint({ kind: "donations_top" }, { kind: "donations_second" });
    mocks.getConductorRecord.mockResolvedValue({
      lockedAt: new Date("2099-06-19T00:00:00Z"),
      conductorMemberId: "b",
    });

    await expect(
      rollForVip({ allianceId: "a1", date: DATE }),
    ).rejects.toMatchObject({
      details: { code: "NO_WHEEL_CANDIDATES", candidateKind: "donation" },
    });
    expect(mocks.assignVipOnLockedConductor).not.toHaveBeenCalled();
  });

  it("leaves the conductor out of donations_top_n and takes the next donor", async () => {
    paint(
      { kind: "recognition" },
      { kind: "donations_top_n", topN: 1, window: "previous_week" },
    );

    const result = await rollForVip({ allianceId: "a1", date: DATE });

    expect(mocks.loadDonationBoardForTrainDate).toHaveBeenCalledWith(
      expect.objectContaining({ window: "previous_week" }),
    );
    // Conductor "a" is the board's #1; Top 1 therefore becomes "b".
    expect(result).toMatchObject({ memberId: "b", isAutomatic: true });
  });

  it("raffles donations_top_n over non-conductors who are not on time off", async () => {
    paint(
      { kind: "recognition" },
      { kind: "donations_top_n", topN: 3, window: "previous_week" },
    );
    mocks.loadTimeOffAvailability.mockResolvedValue({
      awayMemberIds: new Set(["b"]),
    });

    const result = await rollForVip({ allianceId: "a1", date: DATE });

    expect(result.isAutomatic).toBe(false);
    expect(result.wheelCandidates?.map((row) => row.memberId)).toEqual([
      "c",
      "d",
    ]);
  });

  it("drafts the VIP when the conductor is not locked yet", async () => {
    mocks.getConductorRecord.mockResolvedValue({
      lockedAt: null,
      conductorMemberId: "a",
    });
    paint({ kind: "donations_top" }, { kind: "donations_second" });

    await rollForVip({ allianceId: "a1", date: DATE });

    expect(mocks.upsertConductorDraft).toHaveBeenCalledWith(
      expect.objectContaining({ vipMemberId: "b" }),
    );
    expect(mocks.assignVipOnLockedConductor).not.toHaveBeenCalled();
  });

  it.each([
    [{ kind: "recognition" }, /Recognition/],
    [
      { kind: "storm_award", event: "canyon_storm", team: "B", role: "mvp" },
      /Storm award/,
    ],
  ])("never spins %j for the VIP", async (vipRule, message) => {
    paint({ kind: "donations_top" }, vipRule);

    await expect(rollForVip({ allianceId: "a1", date: DATE })).rejects.toThrow(
      message,
    );
  });

  it("resolves a season_phase_branch VIP and treats a null leaf as the conductor's pick", async () => {
    paint(
      { kind: "recognition" },
      {
        kind: "season_phase_branch",
        season: null,
        offSeason: { kind: "donations_second" },
      },
    );

    mocks.seasonPhase.value = "season";
    await expect(rollForVip({ allianceId: "a1", date: DATE })).rejects.toThrow(
      /chosen by the conductor/,
    );

    mocks.seasonPhase.value = "off_season";
    const result = await rollForVip({ allianceId: "a1", date: DATE });
    expect(result.memberId).toBe("b");
    expect(mocks.assignVipOnLockedConductor).toHaveBeenCalledWith(
      expect.objectContaining({
        vipRule: expect.objectContaining({ kind: "season_phase_branch" }),
      }),
    );
  });
});
