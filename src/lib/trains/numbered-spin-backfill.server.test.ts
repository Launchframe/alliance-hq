import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  selectRows: [] as Array<Record<string, unknown>>,
  updateCalls: [] as Array<Record<string, unknown>>,
  updateReturningCount: 1,
  loadAllianceRow: vi.fn(),
  fetchVsTop: vi.fn(),
  fetchVrTop: vi.fn(),
  previewEvent: vi.fn(),
  listMembers: vi.fn(),
  listVr: vi.fn(),
  assertDutyCoverage: vi.fn(),
}));

function queryResult(rows: Array<Record<string, unknown>>) {
  const promise = Promise.resolve(rows) as Promise<Array<Record<string, unknown>>> & {
    for: () => Promise<Array<Record<string, unknown>>>;
  };
  promise.for = async () => rows;
  return promise;
}

const dbMock: {
  select: () => {
    from: () => { where: () => ReturnType<typeof queryResult> };
  };
  update: () => {
    set: (values: Record<string, unknown>) => {
      where: () => { returning: () => Promise<Array<{ id: string }>> };
    };
  };
  insert: () => {
    values: () => { returning: () => Promise<Array<{ id: string }>> };
  };
  execute: () => Promise<undefined>;
  transaction: (
    fn: (tx: typeof dbMock) => Promise<unknown>,
  ) => Promise<unknown>;
} = {
  select: () => ({
    from: () => ({
      where: () => queryResult(mocks.selectRows),
    }),
  }),
  update: () => ({
    set: (values: Record<string, unknown>) => ({
      where: () => ({
        returning: async () => {
          mocks.updateCalls.push(values);
          if (mocks.updateReturningCount > 0 && mocks.selectRows[0]) {
            Object.assign(mocks.selectRows[0], values);
          }
          return mocks.updateReturningCount > 0 ? [{ id: "rec-1" }] : [];
        },
      }),
    }),
  }),
  insert: () => ({
    values: () => ({
      returning: async () => [{ id: "draw-1" }],
    }),
  }),
  execute: async () => undefined,
  transaction: async (fn) => fn(dbMock),
};

vi.mock("@/lib/db", () => ({
  getDb: () => dbMock,
  schema: {
    trainConductorRecords: {
      id: "id",
      allianceId: "alliance_id",
      conductorMemberId: "conductor_member_id",
      conductorNumberedRank: "conductor_numbered_rank",
      conductorNumberedPoolSize: "conductor_numbered_pool_size",
      vipMemberId: "vip_member_id",
      vipNumberedRank: "vip_numbered_rank",
      vipNumberedPoolSize: "vip_numbered_pool_size",
      noVip: "no_vip",
    },
    trainEventDraws: {
      id: "id",
    },
  },
}));

vi.mock("@/lib/members/game-roster", () => ({
  loadAllianceRow: mocks.loadAllianceRow,
}));

vi.mock("@/lib/members/roster.server", () => ({
  listActiveAllianceMembersForPool: mocks.listMembers,
}));

vi.mock("@/lib/vr/repository", () => ({
  listAllianceSeasonVrForLeaderboard: mocks.listVr,
}));

vi.mock("@/lib/time-off/availability.server", () => ({
  lockAllianceAvailability: vi.fn(async () => undefined),
}));

vi.mock("@/lib/time-off/coverage.server", () => ({
  assertDutyCoverage: mocks.assertDutyCoverage,
  CoverageConflictError: class CoverageConflictError extends Error {},
}));

vi.mock("@/lib/trains/vs-scores.server", () => ({
  fetchAllianceVsTopScorersForTrainDate: mocks.fetchVsTop,
}));

vi.mock("@/lib/trains/native-scores.server", () => ({
  fetchNativeVrTopScorers: mocks.fetchVrTop,
}));

vi.mock("@/lib/trains/event-eligibility.server", () => ({
  previewEventEligibility: mocks.previewEvent,
}));

import { backfillNumberedSpinsForScoreSource } from "@/lib/trains/numbered-spin-backfill.server";

describe("backfillNumberedSpinsForScoreSource", () => {
  beforeEach(() => {
    mocks.selectRows = [];
    mocks.updateCalls = [];
    mocks.updateReturningCount = 1;
    mocks.loadAllianceRow.mockReset();
    mocks.fetchVsTop.mockReset();
    mocks.fetchVrTop.mockReset();
    mocks.previewEvent.mockReset();
    mocks.listMembers.mockReset();
    mocks.listVr.mockReset();
    mocks.assertDutyCoverage.mockReset();
    mocks.assertDutyCoverage.mockResolvedValue(undefined);
  });

  it("backfills VS conductor and VIP (excluding conductor) when VS scores arrive", async () => {
    mocks.loadAllianceRow.mockResolvedValue({ trainConductorLeadTimeDays: 0 });
    mocks.selectRows = [
      {
        id: "rec-1",
        allianceId: "a1",
        date: "2026-11-24",
        track: 1,
        seasonKey: "1",
        conductorMemberId: null,
        conductorNumberedRank: 1,
        conductorNumberedPoolSize: 3,
        conductorRule: { kind: "vs_top_n", topN: 3 },
        vipMemberId: null,
        vipNumberedRank: 1,
        vipNumberedPoolSize: 3,
        vipRule: { kind: "vs_top_n", topN: 3 },
        noVip: 0,
        lockedAt: null,
      },
    ];
    mocks.fetchVsTop.mockResolvedValue([
      { memberId: "m1", memberName: "Alice" },
      { memberId: "m2", memberName: "Bob" },
      { memberId: "m3", memberName: "Cara" },
      { memberId: "m4", memberName: "Dan" },
    ]);

    const res = await backfillNumberedSpinsForScoreSource({
      allianceId: "a1",
      source: "vs",
      vsRecordedDate: "2026-11-23",
    });

    expect(res).toEqual({ conductorBackfilled: 1, vipBackfilled: 1 });
    expect(mocks.updateCalls[0]).toMatchObject({
      conductorMemberId: "m1",
      conductorMemberName: "Alice",
    });
    expect(mocks.updateCalls[1]).toMatchObject({
      vipMemberId: "m2",
      vipMemberName: "Bob",
    });
  });

  it("does not backfill VR until every active member has a season score", async () => {
    mocks.selectRows = [
      {
        id: "rec-2",
        allianceId: "a1",
        date: "2026-11-24",
        track: 1,
        seasonKey: "1",
        conductorMemberId: null,
        conductorNumberedRank: 2,
        conductorNumberedPoolSize: 3,
        conductorRule: { kind: "vr_top_n", topN: 3 },
        vipMemberId: null,
        vipNumberedRank: null,
        vipNumberedPoolSize: null,
        vipRule: null,
        noVip: 0,
        lockedAt: null,
      },
    ];
    mocks.listMembers.mockResolvedValue([
      { ashedMemberId: "m1" },
      { ashedMemberId: "m2" },
      { ashedMemberId: "m3" },
    ]);
    mocks.listVr.mockResolvedValue([
      { ashedMemberId: "m1", highestBaseVr: 100 },
    ]);

    const res = await backfillNumberedSpinsForScoreSource({
      allianceId: "a1",
      source: "vr",
    });

    expect(res).toEqual({ conductorBackfilled: 0, vipBackfilled: 0 });
    expect(mocks.updateCalls).toHaveLength(0);
  });

  it("backfills VR conductor when the season leaderboard is complete", async () => {
    mocks.selectRows = [
      {
        id: "rec-2",
        allianceId: "a1",
        date: "2026-11-24",
        track: 1,
        seasonKey: "1",
        conductorMemberId: null,
        conductorNumberedRank: 2,
        conductorNumberedPoolSize: 3,
        conductorRule: { kind: "vr_top_n", topN: 3 },
        vipMemberId: null,
        vipNumberedRank: null,
        vipNumberedPoolSize: null,
        vipRule: null,
        noVip: 0,
        lockedAt: null,
      },
    ];
    mocks.listMembers.mockResolvedValue([
      { ashedMemberId: "m1" },
      { ashedMemberId: "m2" },
      { ashedMemberId: "m3" },
    ]);
    mocks.listVr.mockResolvedValue([
      { ashedMemberId: "m1", highestBaseVr: 300 },
      { ashedMemberId: "m2", highestBaseVr: 200 },
      { ashedMemberId: "m3", highestBaseVr: 100 },
    ]);
    mocks.fetchVrTop.mockResolvedValue([
      { memberId: "m1", memberName: "Alice" },
      { memberId: "m2", memberName: "Bob" },
      { memberId: "m3", memberName: "Cara" },
    ]);

    const res = await backfillNumberedSpinsForScoreSource({
      allianceId: "a1",
      source: "vr",
    });

    expect(res).toEqual({ conductorBackfilled: 1, vipBackfilled: 0 });
    expect(mocks.fetchVrTop).toHaveBeenCalledWith("a1", 3, "1");
    expect(mocks.updateCalls[0]).toMatchObject({
      conductorMemberId: "m2",
      conductorMemberName: "Bob",
    });
  });

  it("backfills event_scores conductor by score rank and writes a draw receipt", async () => {
    mocks.selectRows = [
      {
        id: "rec-3",
        allianceId: "a1",
        date: "2026-11-24",
        track: 2,
        seasonKey: "1",
        conductorMemberId: null,
        conductorNumberedRank: 1,
        conductorNumberedPoolSize: 5,
        conductorRule: {
          kind: "event_scores",
          source: {
            target: "warzone-duel",
            seriesId: "s1",
            occurrenceId: "occ-1",
            boardKey: null,
            teamScope: null,
          },
          eligibility: "scored",
          topN: 5,
          fallback: "none",
        },
        vipMemberId: null,
        vipNumberedRank: null,
        vipNumberedPoolSize: null,
        vipRule: null,
        noVip: 0,
        lockedAt: null,
      },
    ];
    mocks.previewEvent.mockResolvedValue({
      fingerprint: "fp-1",
      boardRevisions: [],
      sourceIdentity: { occurrenceId: "occ-1" },
      eligibility: {
        ok: true,
        candidates: [
          {
            memberId: "m-low",
            memberName: "Low",
            eventScore: "10",
            stage: null,
            evidenceKind: "real",
          },
          {
            memberId: "m9",
            memberName: "Zed",
            eventScore: "90",
            stage: null,
            evidenceKind: "real",
          },
        ],
      },
    });

    const res = await backfillNumberedSpinsForScoreSource({
      allianceId: "a1",
      source: "event",
      occurrenceId: "occ-1",
    });

    expect(res).toEqual({ conductorBackfilled: 1, vipBackfilled: 0 });
    expect(mocks.previewEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ track: 2 }),
    );
    expect(mocks.updateCalls[0]).toMatchObject({
      conductorMemberId: "m9",
      conductorMemberName: "Zed",
      conductorEventDrawId: "draw-1",
    });
  });

  it("is idempotent when CAS update returns 0 rows (already assigned)", async () => {
    mocks.updateReturningCount = 0;
    mocks.selectRows = [
      {
        id: "rec-4",
        allianceId: "a1",
        date: "2026-11-24",
        track: 1,
        seasonKey: "1",
        conductorMemberId: null,
        conductorNumberedRank: 1,
        conductorNumberedPoolSize: 3,
        conductorRule: { kind: "vr_top_n", topN: 3 },
        vipMemberId: null,
        vipNumberedRank: null,
        vipNumberedPoolSize: null,
        vipRule: null,
        noVip: 0,
        lockedAt: null,
      },
    ];
    mocks.listMembers.mockResolvedValue([{ ashedMemberId: "m1" }]);
    mocks.listVr.mockResolvedValue([{ ashedMemberId: "m1", highestBaseVr: 10 }]);
    mocks.fetchVrTop.mockResolvedValue([{ memberId: "m1", memberName: "Alice" }]);

    const res = await backfillNumberedSpinsForScoreSource({
      allianceId: "a1",
      source: "vr",
    });

    expect(res).toEqual({ conductorBackfilled: 0, vipBackfilled: 0 });
  });
});
