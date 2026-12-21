import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  loadTimeOffAvailability: vi.fn(async () => ({ awayMemberIds: new Set<string>() })),
  seedPool: vi.fn(),
  startNewPoolGeneration: vi.fn(),
  getEffectiveSeasonForAlliance: vi.fn(),
  getConductorRecord: vi.fn(),
  resolveRollDayConfig: vi.fn(),
  getPoolSummary: vi.fn(),
  listUnselectedPoolEntries: vi.fn(),
  listPoolEntries: vi.fn(),
  markPoolEntrySelected: vi.fn(),
  releasePoolSelectionForDate: vi.fn(),
  pickUniformPoolEntry: vi.fn(),
  resolveConductorQualificationGateApplies: vi.fn(),
  evaluateConductorQualification: vi.fn(),
  resolvePoolRespectsConductorMinimums: vi.fn(),
  filterMemberIdsByConductorMinimums: vi.fn(),
  upsertConductorDraft: vi.fn(),
  assignVipOnLockedConductor: vi.fn(),
  getMemberRankAsOf: vi.fn(),
  refreshExhaustedPoolIfNeeded: vi.fn(),
  skipPoolMembers: vi.fn(),
  loadAllianceTrainLeadTimeDays: vi.fn(),
  listDaySpinExcludedMemberIds: vi.fn(async () => [] as string[]),
  recordDaySpinExclusion: vi.fn(async () => undefined),
  withConductorPoolClaimLock: vi.fn(
    async (_key: unknown, run: () => Promise<unknown>) => run(),
  ),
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

vi.mock("@/lib/trains/pool", () => ({
  getPoolSummary: mocks.getPoolSummary,
  listUnselectedPoolEntries: mocks.listUnselectedPoolEntries,
  listPoolEntries: mocks.listPoolEntries,
  markPoolEntrySelected: mocks.markPoolEntrySelected,
  markPoolMemberSelectedForDate: vi.fn(),
  pickUniformPoolEntry: mocks.pickUniformPoolEntry,
  pickWeightedPoolEntryFromRows: vi.fn(),
  releasePoolSelectionForDate: mocks.releasePoolSelectionForDate,
  seedPool: mocks.seedPool,
  skipPoolMembers: mocks.skipPoolMembers,
  startNewPoolGeneration: mocks.startNewPoolGeneration,
}));

vi.mock("@/lib/trains/train-conductor-minimums.server", () => ({
  evaluateConductorQualification: mocks.evaluateConductorQualification,
  filterMemberIdsByConductorMinimums: mocks.filterMemberIdsByConductorMinimums,
  loadTrainConductorMinimums: vi.fn(),
  resolveConductorQualificationGateApplies:
    mocks.resolveConductorQualificationGateApplies,
  resolvePoolRespectsConductorMinimums: mocks.resolvePoolRespectsConductorMinimums,
}));

vi.mock("@/lib/trains/rank-history", () => ({
  getAllianceRanksAsOf: vi.fn(async () => []),
  getMemberRankAsOf: mocks.getMemberRankAsOf,
  resolveMemberPoolAllianceRank: vi.fn(
    (_member: { allianceRank?: number | null }, _event: unknown) =>
      _member.allianceRank ?? 4,
  ),
  isMemberEligibleForPool: vi.fn(() => true),
  memberIdsEligibleForPoolType: vi.fn(
    async (_allianceId: string, _poolType: string, _date: string, memberIds: string[]) =>
      new Set(memberIds),
  ),
}));

vi.mock("@/lib/trains/heavy-hitter-pool.server", () => ({
  buildHeavyHitterPoolCandidates: vi.fn(async () => []),
}));

vi.mock("@/lib/trains/conductor-pool-claim-lock.server", () => ({
  withConductorPoolClaimLock: mocks.withConductorPoolClaimLock,
}));

vi.mock("@/lib/trains/native-scores.server", () => ({
  fetchNativeVrTopScorers: vi.fn(async () => []),
}));

vi.mock("@/lib/trains/train-economy-threshold.server", () => ({
  buildPriceIsRightWeightedCandidates: vi.fn(),
  loadPriceIsRightTicketSettings: vi.fn(),
}));

vi.mock("@/lib/trains/price-is-freight-roll.server", () => ({
  rollPriceIsFreightConductor: vi.fn(),
}));

vi.mock("@/lib/trains/day-spin-exclusions.server", () => ({
  listDaySpinExcludedMemberIds: mocks.listDaySpinExcludedMemberIds,
  recordDaySpinExclusion: mocks.recordDaySpinExclusion,
}));

vi.mock("@/lib/trains/vs-scores.server", () => ({
  fetchAllianceVsTopScorersForTrainDate: vi.fn(),
}));

vi.mock("@/lib/trains/vr-reporter-count.server", () => ({
  countAllianceVrReporters: vi.fn(),
}));

vi.mock("@/lib/members/game-roster", () => ({
  loadActiveAlliancePoolMembers: vi.fn(async () => []),
  loadAllianceRow: vi.fn(),
}));

vi.mock("@/lib/trains/game-time", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/trains/game-time")>();
  return {
    ...actual,
    getServerCalendarDate: () => "2099-06-15",
  };
});

vi.mock("@/lib/trains/service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/trains/service")>();
  return {
    ...actual,
    refreshExhaustedPoolIfNeeded: mocks.refreshExhaustedPoolIfNeeded,
  };
});

import { rollForConductor, rollForVip } from "@/lib/trains/service";

describe("rollForConductor depleting pool release ordering", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.loadTimeOffAvailability.mockReset().mockResolvedValue({ awayMemberIds: new Set() });
    mocks.getEffectiveSeasonForAlliance.mockResolvedValue({ seasonKey: "1" });
    mocks.loadAllianceTrainLeadTimeDays.mockResolvedValue(0);
    mocks.resolveRollDayConfig.mockResolvedValue({
      conductorRule: { kind: "rank_pool", pool: "r3", draw: "wheel" },
      vipRule: { kind: "none" },
      dayConfigId: "dc1",
    });
    mocks.getPoolSummary.mockResolvedValue({
      total: 3,
      selected: 1,
      remaining: 2,
      exhausted: false,
    });
    mocks.listUnselectedPoolEntries.mockResolvedValue([
      { id: "e-bob", memberId: "m-bob", memberName: "Bob", allianceRank: 3 },
    ]);
    mocks.listPoolEntries.mockResolvedValue([
      { id: "e-alice", memberId: "m-alice", memberName: "Alice", allianceRank: 3 },
      { id: "e-bob", memberId: "m-bob", memberName: "Bob", allianceRank: 3 },
    ]);
    mocks.pickUniformPoolEntry.mockReturnValue({
      id: "e-bob",
      memberId: "m-bob",
      memberName: "Bob",
      allianceRank: 3,
    });
    mocks.markPoolEntrySelected.mockResolvedValue(true);
    mocks.resolvePoolRespectsConductorMinimums.mockResolvedValue(false);
    mocks.filterMemberIdsByConductorMinimums.mockResolvedValue(null);
    mocks.resolveConductorQualificationGateApplies.mockResolvedValue(false);
    mocks.getMemberRankAsOf.mockResolvedValue({ id: "rank-1" });
    mocks.upsertConductorDraft.mockResolvedValue({
      conductorMemberId: "m-bob",
      lockedAt: null,
    });
    mocks.refreshExhaustedPoolIfNeeded.mockResolvedValue(false);
    mocks.listDaySpinExcludedMemberIds.mockResolvedValue([]);
    mocks.recordDaySpinExclusion.mockResolvedValue(undefined);
  });

  it.each([
    ["r3", { kind: "rank_pool", pool: "r3", draw: "wheel" }],
    ["r4_plus", { kind: "rank_pool", pool: "r4_plus", draw: "wheel" }],
    ["heavy_hitter", { kind: "rank_pool", pool: "heavy_hitter", draw: "wheel" }],
  ] as const)("preserves an all-away %s rotation and its existing draft", async (_pool, rule) => {
    mocks.getConductorRecord.mockResolvedValue({ conductorMemberId: "m-alice", lockedAt: null });
    mocks.resolveRollDayConfig.mockResolvedValue({ conductorRule: rule });
    mocks.loadTimeOffAvailability.mockResolvedValue({ awayMemberIds: new Set(["m-bob"]) });

    await expect(rollForConductor({ allianceId: "a1", date: "2099-06-20" })).rejects.toMatchObject({ details: { code: "POOL_UNAVAILABLE" } });

    expect(mocks.loadTimeOffAvailability).toHaveBeenCalledWith("a1", "2099-06-20");
    expect(mocks.markPoolEntrySelected).not.toHaveBeenCalled();
    expect(mocks.seedPool).not.toHaveBeenCalled();
    expect(mocks.startNewPoolGeneration).not.toHaveBeenCalled();
    expect(mocks.releasePoolSelectionForDate).not.toHaveBeenCalled();
    expect(mocks.upsertConductorDraft).not.toHaveBeenCalled();
  });

  it("releases only the new claim if leave arrives before draft persistence", async () => {
    mocks.getConductorRecord.mockResolvedValue({ conductorMemberId: "m-alice", lockedAt: null });
    mocks.getMemberRankAsOf.mockImplementationOnce(async () => {
      mocks.loadTimeOffAvailability.mockResolvedValue({ awayMemberIds: new Set(["m-bob"]) });
      return null;
    });

    await expect(rollForConductor({ allianceId: "a1", date: "2099-06-20" })).rejects.toMatchObject({ details: { code: "POOL_UNAVAILABLE" } });

    expect(mocks.upsertConductorDraft).not.toHaveBeenCalled();
    expect(mocks.releasePoolSelectionForDate).toHaveBeenCalledWith(
      "a1",
      "2099-06-20",
      "m-bob",
      undefined,
      1,
    );
    expect(mocks.releasePoolSelectionForDate).not.toHaveBeenCalledWith(
      "a1",
      "2099-06-20",
      "m-alice",
      undefined,
      1,
    );
    expect(mocks.startNewPoolGeneration).not.toHaveBeenCalled();
  });

  it("passes the day rule when resolving conductor minimums", async () => {
    mocks.getConductorRecord.mockResolvedValue({
      conductorMemberId: null,
      lockedAt: null,
    });

    await rollForConductor({ allianceId: "a1", date: "2099-06-20" });

    expect(mocks.resolvePoolRespectsConductorMinimums).toHaveBeenCalledWith({
      allianceId: "a1",
      poolType: "r3",
      rule: { kind: "rank_pool", pool: "r3", draw: "wheel" },
    });
    expect(mocks.filterMemberIdsByConductorMinimums).not.toHaveBeenCalled();
    expect(mocks.resolveConductorQualificationGateApplies).toHaveBeenCalledWith(
      expect.objectContaining({
        allianceId: "a1",
        poolType: "r3",
      }),
    );
  });

  it("releases the prior conductor only after a successful depleting roll", async () => {
    mocks.getConductorRecord.mockResolvedValue({
      conductorMemberId: "m-alice",
      lockedAt: null,
    });

    await rollForConductor({ allianceId: "a1", date: "2099-06-20" });

    expect(mocks.markPoolEntrySelected).toHaveBeenCalledWith("e-bob", "2099-06-20");
    expect(mocks.upsertConductorDraft).toHaveBeenCalled();
    expect(mocks.releasePoolSelectionForDate).toHaveBeenCalledWith(
      "a1",
      "2099-06-20",
      "m-alice",
      undefined,
      1,
    );
    expect(
      mocks.markPoolEntrySelected.mock.invocationCallOrder[0],
    ).toBeLessThan(mocks.upsertConductorDraft.mock.invocationCallOrder[0]!);
    expect(
      mocks.upsertConductorDraft.mock.invocationCallOrder[0],
    ).toBeLessThan(mocks.releasePoolSelectionForDate.mock.invocationCallOrder[0]!);
  });

  it("does not release the prior conductor when qualification rejects the winner", async () => {
    mocks.getConductorRecord.mockResolvedValue({
      conductorMemberId: "m-alice",
      lockedAt: null,
    });
    mocks.resolveConductorQualificationGateApplies.mockResolvedValue(true);
    mocks.evaluateConductorQualification.mockResolvedValue({
      qualified: false,
      reasons: ["below_minimum"],
    });

    const result = await rollForConductor({
      allianceId: "a1",
      date: "2099-06-20",
    });

    expect(result.draftPersisted).toBe(false);
    expect(mocks.upsertConductorDraft).not.toHaveBeenCalled();
    expect(mocks.releasePoolSelectionForDate).toHaveBeenCalledWith(
      "a1",
      "2099-06-20",
      "m-bob",
      undefined,
      1,
    );
    expect(mocks.releasePoolSelectionForDate).not.toHaveBeenCalledWith(
      "a1",
      "2099-06-20",
      "m-alice",
      undefined,
      1,
    );
  });

  it("filters conductor minimums once outside the claim loop and skips post-roll Ashed DQ", async () => {
    mocks.getConductorRecord.mockResolvedValue({
      conductorMemberId: null,
      lockedAt: null,
    });
    mocks.resolvePoolRespectsConductorMinimums.mockResolvedValue(true);
    mocks.filterMemberIdsByConductorMinimums.mockResolvedValue(["m-bob"]);
    mocks.resolveConductorQualificationGateApplies.mockResolvedValue(true);
    mocks.markPoolEntrySelected
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);

    await rollForConductor({ allianceId: "a1", date: "2099-06-20" });

    expect(mocks.filterMemberIdsByConductorMinimums).toHaveBeenCalledTimes(1);
    expect(mocks.evaluateConductorQualification).not.toHaveBeenCalled();
    expect(mocks.markPoolEntrySelected).toHaveBeenCalledTimes(2);
    expect(mocks.upsertConductorDraft).toHaveBeenCalled();
  });

  it("keeps first R4 spin sequence-ordered even if confirmSkipLastAndReseed is set", async () => {
    mocks.resolveRollDayConfig.mockResolvedValue({
      conductorRule: { kind: "rank_pool", pool: "r4_plus", draw: "wheel" },
      vipRule: { kind: "none" },
      dayConfigId: "dc1",
    });
    mocks.getConductorRecord.mockResolvedValue({
      conductorMemberId: null,
      lockedAt: null,
    });
    mocks.listUnselectedPoolEntries.mockResolvedValue([
      {
        id: "e-redd",
        memberId: "m-redd",
        memberName: "Redd",
        allianceRank: 4,
        sequencePosition: 8,
      },
      {
        id: "e-caipira",
        memberId: "m-caipira",
        memberName: "CAIPIRA",
        allianceRank: 4,
        sequencePosition: 5,
      },
    ]);
    mocks.listPoolEntries.mockResolvedValue([
      {
        id: "e-redd",
        memberId: "m-redd",
        memberName: "Redd",
        allianceRank: 4,
        sequencePosition: 8,
      },
      {
        id: "e-caipira",
        memberId: "m-caipira",
        memberName: "CAIPIRA",
        allianceRank: 4,
        sequencePosition: 5,
      },
    ]);
    mocks.upsertConductorDraft.mockResolvedValue({
      conductorMemberId: "m-caipira",
      lockedAt: null,
    });

    const result = await rollForConductor({
      allianceId: "a1",
      date: "2099-06-20",
      confirmSkipLastAndReseed: true,
    });

    expect(result.memberId).toBe("m-caipira");
    expect(mocks.pickUniformPoolEntry).not.toHaveBeenCalled();
    expect(mocks.markPoolEntrySelected).toHaveBeenCalledWith(
      "e-caipira",
      "2099-06-20",
    );
  });

  it("draws R4 Spin Again at random among remaining non-excluded members", async () => {
    // First R4 spin stays sequence-ordered; Spin Again must be random so
    // release-on-replace cannot flip-flop the two earliest sequence slots.
    mocks.resolveRollDayConfig.mockResolvedValue({
      conductorRule: { kind: "rank_pool", pool: "r4_plus", draw: "wheel" },
      vipRule: { kind: "none" },
      dayConfigId: "dc1",
    });
    mocks.getConductorRecord.mockResolvedValue({
      conductorMemberId: "m-boggle",
      lockedAt: null,
    });
    mocks.listDaySpinExcludedMemberIds.mockResolvedValue([
      "m-caipira",
      "m-boggle",
    ]);
    const redd = {
      id: "e-redd",
      memberId: "m-redd",
      memberName: "Redd",
      allianceRank: 4,
      sequencePosition: 8,
    };
    mocks.listUnselectedPoolEntries.mockResolvedValue([
      {
        id: "e-caipira",
        memberId: "m-caipira",
        memberName: "CAIPIRA",
        allianceRank: 4,
        sequencePosition: 5,
      },
      {
        id: "e-boggle",
        memberId: "m-boggle",
        memberName: "BOGGLE",
        allianceRank: 4,
        sequencePosition: 7,
      },
      redd,
    ]);
    mocks.listPoolEntries.mockResolvedValue([
      {
        id: "e-caipira",
        memberId: "m-caipira",
        memberName: "CAIPIRA",
        allianceRank: 4,
        sequencePosition: 5,
      },
      {
        id: "e-boggle",
        memberId: "m-boggle",
        memberName: "BOGGLE",
        allianceRank: 4,
        sequencePosition: 7,
      },
      redd,
    ]);
    mocks.getPoolSummary.mockResolvedValue({
      total: 3,
      selected: 0,
      remaining: 3,
      exhausted: false,
    });
    mocks.pickUniformPoolEntry.mockReturnValue(redd);
    mocks.upsertConductorDraft.mockResolvedValue({
      conductorMemberId: "m-redd",
      lockedAt: null,
    });

    const result = await rollForConductor({
      allianceId: "a1",
      date: "2099-06-20",
    });

    expect(result.memberId).toBe("m-redd");
    expect(mocks.pickUniformPoolEntry).toHaveBeenCalled();
    expect(mocks.markPoolEntrySelected).toHaveBeenCalledWith(
      "e-redd",
      "2099-06-20",
    );
    expect(mocks.recordDaySpinExclusion).toHaveBeenCalledWith({
      allianceId: "a1",
      date: "2099-06-20",
      memberId: "m-redd",
      memberName: "Redd",
      track: undefined,
    });
    expect(mocks.releasePoolSelectionForDate).toHaveBeenCalledWith(
      "a1",
      "2099-06-20",
      "m-boggle",
      undefined,
      1,
    );
  });

  it("asks to skip the last remaining member before reseeding on Spin Again", async () => {
    mocks.resolveRollDayConfig.mockResolvedValue({
      conductorRule: { kind: "rank_pool", pool: "r4_plus", draw: "wheel" },
      vipRule: { kind: "none" },
      dayConfigId: "dc1",
    });
    mocks.getConductorRecord.mockResolvedValue({
      conductorMemberId: "m-boggle",
      lockedAt: null,
    });
    mocks.listDaySpinExcludedMemberIds.mockResolvedValue([
      "m-caipira",
      "m-boggle",
    ]);
    mocks.listUnselectedPoolEntries.mockResolvedValue([
      {
        id: "e-caipira",
        memberId: "m-caipira",
        memberName: "CAIPIRA",
        allianceRank: 4,
        sequencePosition: 5,
      },
      {
        id: "e-boggle",
        memberId: "m-boggle",
        memberName: "BOGGLE",
        allianceRank: 4,
        sequencePosition: 7,
      },
    ]);
    mocks.getPoolSummary.mockResolvedValue({
      total: 2,
      selected: 0,
      remaining: 2,
      exhausted: false,
    });

    await expect(
      rollForConductor({ allianceId: "a1", date: "2099-06-20" }),
    ).rejects.toMatchObject({
      details: {
        code: "POOL_EXHAUSTED",
        poolType: "r4_plus",
        spinBlockReason: "spin_again_last_remaining",
      },
    });
    expect(mocks.skipPoolMembers).not.toHaveBeenCalled();
    expect(mocks.startNewPoolGeneration).not.toHaveBeenCalled();
    expect(mocks.markPoolEntrySelected).not.toHaveBeenCalled();
  });

  it("skips the last remaining member, reseeds, and draws randomly when confirmed", async () => {
    mocks.resolveRollDayConfig.mockResolvedValue({
      conductorRule: { kind: "rank_pool", pool: "r4_plus", draw: "wheel" },
      vipRule: { kind: "none" },
      dayConfigId: "dc1",
    });
    mocks.getConductorRecord.mockResolvedValue({
      conductorMemberId: "m-boggle",
      lockedAt: null,
    });
    mocks.listDaySpinExcludedMemberIds.mockResolvedValue([
      "m-caipira",
      "m-boggle",
    ]);
    const beforeReseed = [
      {
        id: "e-caipira",
        memberId: "m-caipira",
        memberName: "CAIPIRA",
        allianceRank: 4,
        sequencePosition: 5,
      },
      {
        id: "e-boggle",
        memberId: "m-boggle",
        memberName: "BOGGLE",
        allianceRank: 4,
        sequencePosition: 7,
      },
    ];
    const afterReseed = [
      {
        id: "e-freddy",
        memberId: "m-freddy",
        memberName: "Freddy",
        allianceRank: 4,
        sequencePosition: 1,
      },
      {
        id: "e-redd",
        memberId: "m-redd",
        memberName: "Redd",
        allianceRank: 4,
        sequencePosition: 2,
      },
    ];
    mocks.listUnselectedPoolEntries
      .mockResolvedValueOnce(beforeReseed) // eligibility snapshot
      .mockResolvedValueOnce(beforeReseed) // ensureConductorPoolSeeded probe
      .mockResolvedValueOnce(beforeReseed) // spin-again remaining check
      .mockResolvedValue(afterReseed); // post-reseed + claim loop
    mocks.listPoolEntries.mockResolvedValue(afterReseed);
    mocks.getPoolSummary.mockResolvedValue({
      total: 2,
      selected: 0,
      remaining: 2,
      exhausted: false,
    });
    mocks.skipPoolMembers.mockResolvedValue({ skipped: ["m-boggle"] });
    mocks.startNewPoolGeneration.mockResolvedValue({
      generation: 5,
      count: 2,
    });
    mocks.pickUniformPoolEntry.mockReturnValue(afterReseed[1]);
    mocks.upsertConductorDraft.mockResolvedValue({
      conductorMemberId: "m-redd",
      lockedAt: null,
    });
    const { loadActiveAlliancePoolMembers } = await import(
      "@/lib/members/game-roster"
    );
    vi.mocked(loadActiveAlliancePoolMembers).mockResolvedValue([
      {
        ashedMemberId: "m-freddy",
        currentName: "Freddy",
        allianceRank: 4,
      },
      {
        ashedMemberId: "m-redd",
        currentName: "Redd",
        allianceRank: 4,
      },
    ] as never);

    const result = await rollForConductor({
      allianceId: "a1",
      date: "2099-06-20",
      confirmSkipLastAndReseed: true,
    });

    expect(mocks.skipPoolMembers).toHaveBeenCalledWith({
      allianceId: "a1",
      poolType: "r4_plus",
      memberIds: ["m-boggle"],
      selectedForDate: "2099-06-20",
      track: 1,
    });
    expect(mocks.startNewPoolGeneration).toHaveBeenCalled();
    expect(mocks.pickUniformPoolEntry).toHaveBeenCalled();
    expect(result.memberId).toBe("m-redd");
  });
});

describe("rollForVip depleting pool release ordering", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.loadTimeOffAvailability.mockReset().mockResolvedValue({ awayMemberIds: new Set() });
    mocks.getEffectiveSeasonForAlliance.mockResolvedValue({ seasonKey: "1" });
    mocks.getConductorRecord.mockResolvedValue({
      lockedAt: new Date("2099-06-20T12:00:00Z"),
      conductorMemberId: "m-conductor",
      vipMemberId: "m-alice",
    });
    mocks.resolveRollDayConfig.mockResolvedValue({
      vipRule: { kind: "event_top_x", eventKey: "capitol_war", topN: 10 },
      dayConfigId: "dc1",
    });
  });

  it("blocks legacy event_top_x VIP spins without touching pool state", async () => {
    await expect(
      rollForVip({ allianceId: "a1", date: "2099-06-20" }),
    ).rejects.toMatchObject({ details: { code: "EVENT_NOT_SELECTED" } });

    expect(mocks.markPoolEntrySelected).not.toHaveBeenCalled();
    expect(mocks.startNewPoolGeneration).not.toHaveBeenCalled();
    expect(mocks.releasePoolSelectionForDate).not.toHaveBeenCalled();
    expect(mocks.assignVipOnLockedConductor).not.toHaveBeenCalled();
  });
});
