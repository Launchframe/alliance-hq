import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  loadActiveAlliancePoolMembers: vi.fn(),
  getAllianceRanksAsOf: vi.fn(),
  filterMemberIdsByConductorMinimums: vi.fn(),
  loadTimeOffAvailability: vi.fn(),
  buildHeavyHitterPoolCandidates: vi.fn(),
  loadPriceIsRightTicketSettings: vi.fn(),
  buildPriceIsRightWeightedCandidates: vi.fn(),
  fetchAlliancePriorDayVsScoresByMember: vi.fn(),
  loadTrainTopScoreEligibility: vi.fn(),
}));

vi.mock("@/lib/members/game-roster", () => ({
  loadActiveAlliancePoolMembers: mocks.loadActiveAlliancePoolMembers,
}));

// Price Is Freight reads the alliance's minimum-rank slider (and ignores the
// R4+ checkbox); the DB-backed loader is replaced here.
vi.mock("@/lib/trains/train-top-score-eligibility.server", () => ({
  loadTrainTopScoreEligibility: mocks.loadTrainTopScoreEligibility,
}));

vi.mock("@/lib/trains/rank-history", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/trains/rank-history")>();
  return {
    ...actual,
    getAllianceRanksAsOf: mocks.getAllianceRanksAsOf,
  };
});

vi.mock("@/lib/trains/train-conductor-minimums.server", () => ({
  filterMemberIdsByConductorMinimums: mocks.filterMemberIdsByConductorMinimums,
}));

vi.mock("@/lib/time-off/availability.server", () => ({ loadTimeOffAvailability: mocks.loadTimeOffAvailability }));
vi.mock("@/lib/trains/heavy-hitter-pool.server", () => ({ buildHeavyHitterPoolCandidates: mocks.buildHeavyHitterPoolCandidates }));
vi.mock("@/lib/trains/alliance-train-lead-time.server", () => ({ loadAllianceTrainLeadTimeDays: vi.fn(async () => 2) }));
vi.mock("@/lib/trains/train-economy-threshold.server", () => ({
  loadPriceIsRightTicketSettings: mocks.loadPriceIsRightTicketSettings,
  buildPriceIsRightWeightedCandidates: mocks.buildPriceIsRightWeightedCandidates,
  loadTrainEconomyThreshold: vi.fn(async () => ({ thresholdPoints: null, fudgePercent: 0 })),
}));
vi.mock("@/lib/trains/vs-scores.server", () => ({ fetchAlliancePriorDayVsScoresByMember: mocks.fetchAlliancePriorDayVsScoresByMember }));

import { loadPriceIsFreightR3Candidates, rollPriceIsFreightConductor } from "@/lib/trains/price-is-freight-roll.server";

describe("loadPriceIsFreightR3Candidates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.loadTimeOffAvailability.mockResolvedValue({ awayMemberIds: new Set() });
    mocks.loadActiveAlliancePoolMembers.mockResolvedValue([
      { ashedMemberId: "m1", currentName: "Alpha", allianceRank: 3 },
      { ashedMemberId: "m2", currentName: "Beta", allianceRank: 3 },
    ]);
    mocks.getAllianceRanksAsOf.mockResolvedValue([
      { ashedMemberId: "m1", allianceRank: 3 },
      { ashedMemberId: "m2", allianceRank: 3 },
    ]);
    mocks.filterMemberIdsByConductorMinimums.mockResolvedValue(["m1"]);
    mocks.loadTrainTopScoreEligibility.mockResolvedValue({
      trainTopScoreMinRank: 3,
      trainTopScoreIncludesR4Plus: true,
      canManage: false,
    });
  });

  it("keeps R4+ out of the weekday pool even when Top VS includes R4+, and follows the minimum-rank slider", async () => {
    mocks.filterMemberIdsByConductorMinimums.mockResolvedValue(null);
    mocks.loadActiveAlliancePoolMembers.mockResolvedValue([
      { ashedMemberId: "r2", currentName: "Two", allianceRank: 2 },
      { ashedMemberId: "r3", currentName: "Three", allianceRank: 3 },
      { ashedMemberId: "r4", currentName: "Four", allianceRank: 4 },
      { ashedMemberId: "r5", currentName: "Five", allianceRank: 5 },
    ]);
    mocks.getAllianceRanksAsOf.mockResolvedValue([
      { ashedMemberId: "r2", allianceRank: 2 },
      { ashedMemberId: "r3", allianceRank: 3 },
      { ashedMemberId: "r4", allianceRank: 4 },
      { ashedMemberId: "r5", allianceRank: 5 },
    ]);
    const input = {
      allianceId: "ally-1",
      date: "2026-06-10",
      rule: { kind: "price_is_freight", board: "weekday" },
    } as const;

    const atR3 = await loadPriceIsFreightR3Candidates(input);
    expect(atR3.map((candidate) => candidate.memberId)).toEqual(["r3"]);

    mocks.loadTrainTopScoreEligibility.mockResolvedValue({
      trainTopScoreMinRank: 2,
      trainTopScoreIncludesR4Plus: true,
      canManage: false,
    });
    const atR2 = await loadPriceIsFreightR3Candidates(input);
    expect(atR2.map((candidate) => candidate.memberId)).toEqual(["r2", "r3"]);
  });

  it.each([false, true])("filters away R3s from PIF with weighting=%s without changing minimums", async (weighted) => {
    mocks.loadTimeOffAvailability.mockResolvedValue({ awayMemberIds: new Set(["m1"]) });
    mocks.filterMemberIdsByConductorMinimums.mockResolvedValue(null);
    mocks.loadPriceIsRightTicketSettings.mockResolvedValue({ weightingEnabled: weighted, maxTicketMemberIds: [] });
    mocks.buildPriceIsRightWeightedCandidates.mockImplementation(async ({ candidates }: { candidates: Array<{ memberId: string; memberName: string }> }) => ({ candidates: candidates.map((candidate) => ({ ...candidate, ticketCount: 1 })) }));
    mocks.fetchAlliancePriorDayVsScoresByMember.mockResolvedValue(new Map([["m1", 7200000], ["m2", 7200000]]));

    const result = await rollPriceIsFreightConductor({ allianceId: "ally-1", date: "2026-06-10", rule: { kind: "price_is_freight", board: "weekday" } });
    expect(result.memberId).toBe("m2");
    expect(result.wheelCandidates?.map((candidate) => candidate.memberId)).toEqual(["m2"]);
    if (!weighted) {
      expect(result.wheelCandidates?.[0]?.priorDayVsScore).toBe(7_200_000);
    }
    expect(mocks.loadTimeOffAvailability).toHaveBeenCalledWith("ally-1", "2026-06-10");
  });

  it("filters Saturday max-ticket overrides while preserving the configured list", async () => {
    const candidates = [{ memberId: "m1", memberName: "Alpha" }, { memberId: "m2", memberName: "Beta" }];
    mocks.buildHeavyHitterPoolCandidates.mockResolvedValue(candidates);
    mocks.filterMemberIdsByConductorMinimums.mockResolvedValue(null);
    mocks.loadTimeOffAvailability.mockResolvedValue({ awayMemberIds: new Set(["m1"]) });
    const result = await rollPriceIsFreightConductor({ allianceId: "ally-1", date: "2026-06-13", rule: { kind: "price_is_freight", board: "heavy_hitter" } });
    expect(result.memberId).toBe("m2");
    expect(result.wheelCandidates).toEqual([candidates[1]]);
    expect(candidates).toHaveLength(2);
  });

  it("passes paint and lead time into conductor minimums filtering", async () => {
    await loadPriceIsFreightR3Candidates({
      allianceId: "ally-1",
      date: "2026-06-10",
      rule: { kind: "price_is_freight", board: "weekday" },
      leadDays: 1,
    });

    expect(mocks.filterMemberIdsByConductorMinimums).toHaveBeenCalledWith(
      "ally-1",
      "2026-06-10",
      ["m1", "m2"],
      { rule: { kind: "price_is_freight", board: "weekday" }, leadDays: 1 },
    );
  });

  it("draws a paired VIP from the weekday VS Save Days list when requested", async () => {
    mocks.filterMemberIdsByConductorMinimums.mockResolvedValue(null);
    mocks.loadPriceIsRightTicketSettings.mockResolvedValue({
      weightingEnabled: false,
      maxTicketMemberIds: [],
    });
    mocks.fetchAlliancePriorDayVsScoresByMember.mockResolvedValue(
      new Map([
        ["m1", 7200000],
        ["m2", 7200000],
      ]),
    );
    vi.spyOn(Math, "random").mockReturnValue(0);

    const result = await rollPriceIsFreightConductor({
      allianceId: "ally-1",
      date: "2026-06-10",
      rule: { kind: "price_is_freight", board: "weekday" },
      drawPairedVip: true,
    });

    expect(result.memberId).not.toBe(result.pairedVip?.memberId);
    expect(result.pairedVip?.wheelCandidates?.map((row) => row.memberId)).not.toContain(
      result.memberId,
    );
    vi.restoreAllMocks();
  });

  it("returns minimum-qualified R3 candidates", async () => {
    const candidates = await loadPriceIsFreightR3Candidates({
      allianceId: "ally-1",
      date: "2026-06-10",
      rule: { kind: "price_is_freight", board: "weekday" },
      leadDays: 1,
    });

    expect(candidates).toEqual([
      { memberId: "m1", memberName: "Alpha", allianceRank: 3 },
    ]);
  });
});
