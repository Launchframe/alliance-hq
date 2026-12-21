import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getEffectiveSeasonForAlliance: vi.fn(),
  resolveRollDayConfig: vi.fn(),
  getConductorRecord: vi.fn(),
  upsertConductorDraft: vi.fn(),
  upsertTrainRecognitionCommendation: vi.fn(),
  getMemberRankAsOf: vi.fn(),
  memberIdsEligibleForPoolType: vi.fn(),
  resolvePoolGenerationForDate: vi.fn(),
  getCurrentPoolGeneration: vi.fn(),
  listPoolEntriesInGeneration: vi.fn(),
  markPoolMemberSelectedForDate: vi.fn(),
  movePoolSelectionForDate: vi.fn(),
  releasePoolSelectionForDate: vi.fn(),
  ensureConductorPoolSeeded: vi.fn(),
  writeAuditLog: vi.fn(),
}));

vi.mock("@/lib/game-season/sync", () => ({
  getEffectiveSeasonForAlliance: mocks.getEffectiveSeasonForAlliance,
}));

vi.mock("@/lib/trains/day-config-resolve.server", () => ({
  resolveRollDayConfig: mocks.resolveRollDayConfig,
}));

vi.mock("@/lib/trains/repository", () => ({
  getConductorRecord: mocks.getConductorRecord,
  upsertConductorDraft: mocks.upsertConductorDraft,
  upsertTrainRecognitionCommendation: mocks.upsertTrainRecognitionCommendation,
}));

vi.mock("@/lib/trains/rank-history", () => ({
  getMemberRankAsOf: mocks.getMemberRankAsOf,
  memberIdsEligibleForPoolType: mocks.memberIdsEligibleForPoolType,
}));

vi.mock("@/lib/trains/pool", () => ({
  resolvePoolGenerationForDate: mocks.resolvePoolGenerationForDate,
  getCurrentPoolGeneration: mocks.getCurrentPoolGeneration,
  listPoolEntriesInGeneration: mocks.listPoolEntriesInGeneration,
  markPoolMemberSelectedForDate: mocks.markPoolMemberSelectedForDate,
  movePoolSelectionForDate: mocks.movePoolSelectionForDate,
  releasePoolSelectionForDate: mocks.releasePoolSelectionForDate,
}));

vi.mock("@/lib/trains/service", () => ({
  ensureConductorPoolSeeded: mocks.ensureConductorPoolSeeded,
}));

vi.mock("@/lib/bff/audit", () => ({
  writeAuditLog: mocks.writeAuditLog,
}));

vi.mock("@/lib/trains/conductor-pool-claim-lock.server", () => ({
  withConductorPoolClaimLock: vi.fn(
    async (_key: unknown, run: () => Promise<unknown>) => run(),
  ),
}));

import { applyManualConductorDraft } from "@/lib/trains/manual-conductor-draft.server";
import { ManualPickEligibilityError } from "@/lib/trains/depleting-manual-pick.shared";

function mockGenerationPool(
  unselectedMemberIds: string[],
  poolMemberIds: string[],
  generation = 1,
  selectedForDateByMember: Record<string, string> = {},
) {
  mocks.resolvePoolGenerationForDate.mockResolvedValue(generation);
  mocks.getCurrentPoolGeneration.mockResolvedValue(generation);
  mocks.listPoolEntriesInGeneration.mockImplementation(
    async (
      _allianceId: string,
      _poolType: string,
      _generation: number,
      options?: { unselectedOnly?: boolean },
    ) =>
      (options?.unselectedOnly ? unselectedMemberIds : poolMemberIds).map(
        (memberId) => ({
          memberId,
          selectedForDate: options?.unselectedOnly
            ? null
            : (selectedForDateByMember[memberId] ?? null),
          selectedAt: options?.unselectedOnly
            ? null
            : selectedForDateByMember[memberId]
              ? new Date("2026-07-01T00:00:00Z")
              : null,
        }),
      ),
  );
}

describe("applyManualConductorDraft", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getEffectiveSeasonForAlliance.mockResolvedValue({ seasonKey: "S1" });
    mocks.getConductorRecord.mockResolvedValue(null);
    mocks.getMemberRankAsOf.mockResolvedValue({ id: "rank-1" });
    mocks.upsertConductorDraft.mockResolvedValue({
      id: "rec-1",
      conductorMemberId: "m-alice",
      lockedAt: null,
    });
    mocks.ensureConductorPoolSeeded.mockResolvedValue(undefined);
    mocks.resolvePoolGenerationForDate.mockResolvedValue(1);
    mocks.getCurrentPoolGeneration.mockResolvedValue(1);
    mocks.listPoolEntriesInGeneration.mockResolvedValue([]);
    mocks.markPoolMemberSelectedForDate.mockResolvedValue(true);
    mocks.releasePoolSelectionForDate.mockResolvedValue(undefined);
    mocks.writeAuditLog.mockResolvedValue(undefined);
    mocks.memberIdsEligibleForPoolType.mockImplementation(
      async (
        _allianceId: string,
        _poolType: string,
        _date: string,
        memberIds: string[],
      ) => new Set(memberIds),
    );
  });

  it("consumes a depleting r3 pool slot on Discord/web manual draft", async () => {
    mocks.resolveRollDayConfig.mockResolvedValue({
      conductorRule: { kind: "rank_pool", pool: "r3", draw: "wheel" },
      vipRule: null,
      dayConfigId: "dc-1",
    });
    mockGenerationPool(["m-alice", "m-bob"], ["m-alice", "m-bob"]);

    await applyManualConductorDraft({
      allianceId: "ally-1",
      date: "2026-07-27",
      memberId: "m-alice",
      memberName: "Alice",
    });

    expect(mocks.ensureConductorPoolSeeded).toHaveBeenCalledWith(
      expect.objectContaining({
        hqAllianceId: "ally-1",
        poolType: "r3",
        date: "2026-07-27",
      }),
    );
    expect(mocks.markPoolMemberSelectedForDate).not.toHaveBeenCalled();
    expect(mocks.upsertConductorDraft).toHaveBeenCalledWith(expect.objectContaining({ allianceId: "ally-1", poolClaim: "r3", poolClaimGeneration: 1, conductorMemberId: "m-alice", date: "2026-07-27" }));
    expect(mocks.upsertConductorDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        conductorMemberId: "m-alice",
        conductorMechanism: "r3_lottery",
        conductorEligibilityOverridden: 0,
        conductorEligibilityOverriddenAt: null,
        conductorEligibilityOverriddenByHqUserId: null,
      }),
    );
    expect(mocks.writeAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "trains.conductor_pick",
        severity: "routine",
      }),
    );
  });

  it("rejects re-awarding a member already selected in the current generation", async () => {
    mocks.resolveRollDayConfig.mockResolvedValue({
      conductorRule: { kind: "rank_pool", pool: "r3", draw: "wheel" },
      vipRule: null,
      dayConfigId: "dc-1",
    });
    mockGenerationPool(["m-bob"], ["m-alice", "m-bob"]);

    await expect(
      applyManualConductorDraft({
        allianceId: "ally-1",
        date: "2026-07-27",
        memberId: "m-alice",
        memberName: "Alice",
      }),
    ).rejects.toSatisfy((error: unknown) => {
      expect(error).toBeInstanceOf(ManualPickEligibilityError);
      expect((error as ManualPickEligibilityError).reason).toBe(
        "already_awarded",
      );
      return true;
    });

    expect(mocks.markPoolMemberSelectedForDate).not.toHaveBeenCalled();
    expect(mocks.upsertConductorDraft).not.toHaveBeenCalled();
  });

  it("rejects manual picks when current roster rank is ineligible for the pool", async () => {
    mocks.resolveRollDayConfig.mockResolvedValue({
      conductorRule: { kind: "rank_pool", pool: "r3", draw: "wheel" },
      vipRule: null,
      dayConfigId: "dc-1",
    });
    mocks.memberIdsEligibleForPoolType.mockResolvedValue(new Set());

    await expect(
      applyManualConductorDraft({
        allianceId: "ally-1",
        date: "2026-07-27",
        memberId: "m-alice",
        memberName: "Alice",
      }),
    ).rejects.toSatisfy((error: unknown) => {
      expect(error).toBeInstanceOf(ManualPickEligibilityError);
      expect((error as ManualPickEligibilityError).reason).toBe(
        "rank_ineligible",
      );
      return true;
    });

    expect(mocks.ensureConductorPoolSeeded).not.toHaveBeenCalled();
    expect(mocks.markPoolMemberSelectedForDate).not.toHaveBeenCalled();
    expect(mocks.upsertConductorDraft).not.toHaveBeenCalled();
  });

  it("rejects Recognition picks when the member is not R3", async () => {
    mocks.resolveRollDayConfig.mockResolvedValue({
      conductorRule: { kind: "recognition" },
      vipRule: null,
      dayConfigId: "dc-1",
    });
    mocks.memberIdsEligibleForPoolType.mockResolvedValue(new Set());

    await expect(
      applyManualConductorDraft({
        allianceId: "ally-1",
        date: "2026-07-27",
        memberId: "m-alice",
        memberName: "Alice",
      }),
    ).rejects.toSatisfy((error: unknown) => {
      expect(error).toBeInstanceOf(ManualPickEligibilityError);
      expect((error as ManualPickEligibilityError).reason).toBe(
        "rank_ineligible",
      );
      return true;
    });

    expect(mocks.memberIdsEligibleForPoolType).toHaveBeenCalledWith(
      "ally-1",
      "r3",
      "2026-07-27",
      ["m-alice"],
    );
    expect(mocks.upsertConductorDraft).not.toHaveBeenCalled();
  });

  it("transfers an already-awarded pool stamp when the officer confirms the pick", async () => {
    mocks.resolveRollDayConfig.mockResolvedValue({
      conductorRule: { kind: "rank_pool", pool: "r3", draw: "wheel" },
      vipRule: null,
      dayConfigId: "dc-1",
    });
    mockGenerationPool(["m-bob"], ["m-alice", "m-bob"], 1, {
      "m-alice": "2026-07-20",
    });
    mocks.movePoolSelectionForDate.mockResolvedValue(undefined);

    await applyManualConductorDraft({
      allianceId: "ally-1",
      date: "2026-07-27",
      memberId: "m-alice",
      memberName: "Alice",
      allowSameGenerationReuse: true,
      hqUserId: "hq-officer",
      sessionId: "sess-1",
    });

    expect(mocks.movePoolSelectionForDate).toHaveBeenCalledWith(
      "ally-1",
      "m-alice",
      "2026-07-20",
      "2026-07-27",
      undefined,
    );
    expect(mocks.markPoolMemberSelectedForDate).not.toHaveBeenCalled();
    expect(mocks.upsertConductorDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        conductorMemberId: "m-alice",
        poolClaim: undefined,
        poolClaimGeneration: undefined,
        conductorEligibilityOverridden: 0,
        conductorEligibilityOverriddenByHqUserId: null,
        conductorEligibilityOverriddenAt: null,
      }),
    );
    expect(mocks.writeAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "trains.conductor_pick",
        hqUserId: "hq-officer",
        sessionId: "sess-1",
        resourceId: "rec-1",
      }),
    );
  });

  it("claims the date's generation when the member is still unselected", async () => {
    mocks.resolveRollDayConfig.mockResolvedValue({
      conductorRule: { kind: "rank_pool", pool: "r4_plus", draw: "wheel" },
      vipRule: null,
      dayConfigId: "dc-1",
    });
    mockGenerationPool(["m-boggle"], ["m-boggle", "m-bob"], 2);

    await applyManualConductorDraft({
      allianceId: "ally-1",
      date: "2026-09-09",
      memberId: "m-boggle",
      memberName: "BOGGLE",
    });

    expect(mocks.upsertConductorDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        conductorMemberId: "m-boggle",
        poolClaim: "r4_plus",
        poolClaimGeneration: 2,
        conductorEligibilityOverridden: 0,
      }),
    );
  });

  it("consumes the live R4 slot on first click when historically awarded", async () => {
    mocks.resolveRollDayConfig.mockResolvedValue({
      conductorRule: { kind: "rank_pool", pool: "r4_plus", draw: "wheel" },
      vipRule: null,
      dayConfigId: "dc-1",
    });
    mocks.resolvePoolGenerationForDate.mockResolvedValue(1);
    mocks.getCurrentPoolGeneration.mockResolvedValue(2);
    mocks.listPoolEntriesInGeneration.mockImplementation(
      async (
        _allianceId: string,
        _poolType: string,
        generation: number,
        options?: { unselectedOnly?: boolean },
      ) => {
        if (generation === 2) {
          const ids = options?.unselectedOnly
            ? ["m-boggle"]
            : ["m-boggle", "m-bob"];
          return ids.map((memberId) => ({ memberId }));
        }
        const ids = options?.unselectedOnly ? [] : ["m-boggle", "m-bob"];
        return ids.map((memberId) => ({ memberId }));
      },
    );

    await applyManualConductorDraft({
      allianceId: "ally-1",
      date: "2026-09-09",
      memberId: "m-boggle",
      memberName: "BOGGLE",
    });

    expect(mocks.upsertConductorDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        conductorMemberId: "m-boggle",
        poolClaim: "r4_plus",
        poolClaimGeneration: 2,
        conductorEligibilityOverridden: 0,
      }),
    );
  });

  it("does not consume another slot when the live generation has no open row", async () => {
    mocks.resolveRollDayConfig.mockResolvedValue({
      conductorRule: { kind: "rank_pool", pool: "r3", draw: "wheel" },
      vipRule: null,
      dayConfigId: "dc-1",
    });
    mockGenerationPool([], ["m-alice", "m-bob"], 1);

    await applyManualConductorDraft({
      allianceId: "ally-1",
      date: "2026-06-10",
      memberId: "m-alice",
      memberName: "Alice",
      allowEligibilityOverride: true,
      hqUserId: "hq-officer",
    });

    expect(mocks.resolvePoolGenerationForDate).toHaveBeenCalledWith(
      "ally-1",
      "r3",
      "2026-06-10",
    );
    expect(mocks.upsertConductorDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        conductorMemberId: "m-alice",
        poolClaim: undefined,
        poolClaimGeneration: undefined,
        conductorEligibilityOverridden: 1,
      }),
    );
  });

  it("drafts a member missing from the pool when the officer confirms override", async () => {
    mocks.resolveRollDayConfig.mockResolvedValue({
      conductorRule: { kind: "rank_pool", pool: "r4_plus", draw: "wheel" },
      vipRule: null,
      dayConfigId: "dc-1",
    });
    mockGenerationPool(["m-bob"], ["m-bob"]);

    await applyManualConductorDraft({
      allianceId: "ally-1",
      date: "2026-08-16",
      memberId: "m-shera",
      memberName: "SheRa",
      allowEligibilityOverride: true,
      hqUserId: "hq-officer",
    });

    expect(mocks.markPoolMemberSelectedForDate).not.toHaveBeenCalled();
    expect(mocks.upsertConductorDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        conductorMemberId: "m-shera",
        poolClaim: undefined,
        conductorEligibilityOverridden: 1,
        conductorEligibilityOverriddenByHqUserId: "hq-officer",
        conductorEligibilityOverriddenAt: expect.any(Date),
      }),
    );
  });

  it("drafts a rank-ineligible member when the officer confirms override", async () => {
    mocks.resolveRollDayConfig.mockResolvedValue({
      conductorRule: { kind: "rank_pool", pool: "r3", draw: "wheel" },
      vipRule: null,
      dayConfigId: "dc-1",
    });
    mocks.memberIdsEligibleForPoolType.mockResolvedValue(new Set());
    mockGenerationPool(["m-bob"], ["m-bob"]);

    await applyManualConductorDraft({
      allianceId: "ally-1",
      date: "2026-07-27",
      memberId: "m-alice",
      memberName: "Alice",
      allowEligibilityOverride: true,
      hqUserId: "hq-officer",
    });

    expect(mocks.markPoolMemberSelectedForDate).not.toHaveBeenCalled();
    expect(mocks.upsertConductorDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        conductorMemberId: "m-alice",
        poolClaim: undefined,
        conductorEligibilityOverridden: 1,
        conductorEligibilityOverriddenByHqUserId: "hq-officer",
        conductorEligibilityOverriddenAt: expect.any(Date),
      }),
    );
  });

  it("consumes an r4_plus pool slot on an R4 rotation day with an event VIP", async () => {
    mocks.resolveRollDayConfig.mockResolvedValue({
      conductorRule: { kind: "rank_pool", pool: "r4_plus", draw: "wheel" },
      vipRule: { kind: "event_top_x", eventKey: "capitol_war", topN: 10 },
      dayConfigId: "dc-1",
    });
    mockGenerationPool(["m-aline", "m-bob"], ["m-aline", "m-bob"]);

    await applyManualConductorDraft({
      allianceId: "ally-1",
      date: "2026-08-16",
      memberId: "m-aline",
      memberName: "Aline the slayer",
    });

    expect(mocks.ensureConductorPoolSeeded).toHaveBeenCalledWith(
      expect.objectContaining({
        poolType: "r4_plus",
        useSequence: true,
      }),
    );
    expect(mocks.markPoolMemberSelectedForDate).not.toHaveBeenCalled();
    expect(mocks.upsertConductorDraft).toHaveBeenCalledWith(expect.objectContaining({ allianceId: "ally-1", poolClaim: "r4_plus", poolClaimGeneration: 1, conductorMemberId: "m-aline", date: "2026-08-16" }));
    expect(mocks.upsertConductorDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        conductorMechanism: "r4_sequence",
      }),
    );
  });

  it("does not mark depleting pools for Price Is Freight rules", async () => {
    mocks.resolveRollDayConfig.mockResolvedValue({
      conductorRule: { kind: "price_is_freight", board: "weekday" },
      vipRule: null,
      dayConfigId: "dc-1",
    });

    await applyManualConductorDraft({
      allianceId: "ally-1",
      date: "2026-07-27",
      memberId: "m-alice",
      memberName: "Alice",
    });

    expect(mocks.ensureConductorPoolSeeded).not.toHaveBeenCalled();
    expect(mocks.markPoolMemberSelectedForDate).not.toHaveBeenCalled();
    expect(mocks.upsertConductorDraft).toHaveBeenCalled();
  });

  it("snapshots today's rule so a re-pick is still the conductor after GET", async () => {
    mocks.getConductorRecord.mockResolvedValue({
      id: "rec-1",
      conductorMemberId: "m-caipira",
      conductorMemberName: "CAIPIRA",
      conductorRule: { kind: "rank_pool", pool: "r4_plus", draw: "wheel" },
      lockedAt: null,
    });
    mocks.resolveRollDayConfig.mockResolvedValue({
      conductorRule: { kind: "price_is_freight", board: "weekday" },
      vipRule: null,
      dayConfigId: "dc-1",
    });

    await applyManualConductorDraft({
      allianceId: "ally-1",
      date: "2026-09-22",
      memberId: "m-caipira",
      memberName: "CAIPIRA",
    });

    expect(mocks.upsertConductorDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        conductorMemberId: "m-caipira",
        conductorRule: { kind: "price_is_freight", board: "weekday" },
        vipRule: null,
        conductorMechanism: "r3_lottery",
      }),
    );
    expect(mocks.upsertTrainRecognitionCommendation).not.toHaveBeenCalled();
  });

  describe("Recognition rule", () => {
    beforeEach(() => {
      mocks.resolveRollDayConfig.mockResolvedValue({
        conductorRule: { kind: "recognition" },
        vipRule: null,
        dayConfigId: "dc-rec",
      });
      mocks.upsertTrainRecognitionCommendation.mockResolvedValue(undefined);
    });

    it("records a commendation with the officer's trimmed note", async () => {
      await applyManualConductorDraft({
        allianceId: "ally-1",
        date: "2026-07-27",
        memberId: "m-alice",
        memberName: "Alice",
        recognitionNote: "  Carried the push  ",
      });

      expect(mocks.upsertConductorDraft).toHaveBeenCalledWith(
        expect.objectContaining({
          conductorMemberId: "m-alice",
          conductorMechanism: "officer_pick",
          conductorRule: { kind: "recognition" },
        }),
      );
      expect(mocks.upsertTrainRecognitionCommendation).toHaveBeenCalledWith({
        allianceId: "ally-1",
        recordId: "rec-1",
        ashedMemberId: "m-alice",
        memberName: "Alice",
        recordedDate: "2026-07-27",
        notes: "Carried the push",
      });
      expect(mocks.ensureConductorPoolSeeded).not.toHaveBeenCalled();
      expect(mocks.writeAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          metadata: expect.objectContaining({ recognition: true }),
        }),
      );
    });

    it("clears the note for a new conductor and keeps it when re-saving the same one", async () => {
      await applyManualConductorDraft({
        allianceId: "ally-1",
        date: "2026-07-27",
        memberId: "m-alice",
        memberName: "Alice",
      });
      expect(mocks.upsertTrainRecognitionCommendation).toHaveBeenLastCalledWith(
        expect.objectContaining({ notes: null }),
      );

      mocks.getConductorRecord.mockResolvedValue({
        id: "rec-1",
        conductorMemberId: "m-alice",
        conductorMemberName: "Alice",
        lockedAt: null,
      });
      await applyManualConductorDraft({
        allianceId: "ally-1",
        date: "2026-07-27",
        memberId: "m-alice",
        memberName: "Alice",
      });
      expect(mocks.upsertTrainRecognitionCommendation).toHaveBeenLastCalledWith(
        expect.objectContaining({ notes: undefined }),
      );
    });
  });
});
