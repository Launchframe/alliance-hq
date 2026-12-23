import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveRollDayConfig: vi.fn(),
  getConductorRecord: vi.fn(),
  upsertConductorDraft: vi.fn(),
  assertNumberedSpinFallbackAllowed: vi.fn(),
  dbUpdateReturning: [] as Array<{ id: string }>,
}));

vi.mock("@/lib/trains/day-config-resolve.server", () => ({
  resolveRollDayConfig: mocks.resolveRollDayConfig,
}));

vi.mock("@/lib/trains/numbered-spin-eligibility.server", () => ({
  assertNumberedSpinFallbackAllowed: mocks.assertNumberedSpinFallbackAllowed,
}));

vi.mock("@/lib/trains/repository", () => ({
  getConductorRecord: mocks.getConductorRecord,
  upsertConductorDraft: mocks.upsertConductorDraft,
}));

vi.mock("@/lib/db", () => ({
  getDb: () => ({
    update: () => ({
      set: () => ({
        where: () => ({
          returning: async () => mocks.dbUpdateReturning,
        }),
      }),
    }),
  }),
  schema: {
    trainConductorRecords: {
      id: "id",
      vipMemberId: "vip_member_id",
      noVip: "no_vip",
    },
  },
}));

import { rollNumberedForTrain } from "@/lib/trains/numbered-spin.server";

const VS_TOP3 = { kind: "vs_top_n" as const, topN: 3 as const };

describe("rollNumberedForTrain", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.dbUpdateReturning = [{ id: "rec-1" }];
    mocks.resolveRollDayConfig.mockResolvedValue({
      conductorRule: VS_TOP3,
      vipRule: VS_TOP3,
      dayConfigId: "dc-1",
    });
    mocks.upsertConductorDraft.mockResolvedValue(undefined);
    mocks.assertNumberedSpinFallbackAllowed.mockResolvedValue(undefined);
  });

  it("rejects when a real conductor is already assigned", async () => {
    mocks.getConductorRecord.mockResolvedValue({
      id: "rec-1",
      conductorMemberId: "m-alice",
      lockedAt: null,
    });

    await expect(
      rollNumberedForTrain({
        allianceId: "a1",
        date: "2026-11-24",
        role: "conductor",
        seasonKey: "S1",
        drawRank: () => 1,
      }),
    ).rejects.toMatchObject({ details: { code: "NO_WHEEL_CANDIDATES" } });
    expect(mocks.upsertConductorDraft).not.toHaveBeenCalled();
  });

  it("rejects VIP numbered spin when VIP is already assigned on a locked train", async () => {
    mocks.getConductorRecord.mockResolvedValue({
      id: "rec-1",
      conductorMemberId: "m-alice",
      lockedAt: new Date(),
      vipMemberId: "m-bob",
      noVip: 0,
    });

    await expect(
      rollNumberedForTrain({
        allianceId: "a1",
        date: "2026-11-24",
        role: "vip",
        seasonKey: "S1",
        drawRank: () => 1,
      }),
    ).rejects.toMatchObject({ details: { code: "NO_WHEEL_CANDIDATES" } });
  });

  it("rejects VIP numbered spin when the train is marked without a VIP", async () => {
    mocks.getConductorRecord.mockResolvedValue({
      id: "rec-1",
      conductorMemberId: "m-alice",
      lockedAt: null,
      vipMemberId: null,
      noVip: 1,
    });

    await expect(
      rollNumberedForTrain({
        allianceId: "a1",
        date: "2026-11-24",
        role: "vip",
        seasonKey: "S1",
        drawRank: () => 1,
      }),
    ).rejects.toMatchObject({ details: { code: "NO_WHEEL_CANDIDATES" } });
    expect(mocks.upsertConductorDraft).not.toHaveBeenCalled();
  });

  it("persists a pending numbered conductor draft without a real member id", async () => {
    mocks.getConductorRecord.mockResolvedValue({
      id: "rec-1",
      conductorMemberId: null,
      lockedAt: null,
    });

    const result = await rollNumberedForTrain({
      allianceId: "a1",
      date: "2026-11-24",
      role: "conductor",
      seasonKey: "S1",
      drawRank: () => 2,
    });

    expect(result.numberedRank).toBe(2);
    expect(result.numberedPoolSize).toBe(3);
    expect(mocks.upsertConductorDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        conductorMemberId: null,
        conductorMemberName: null,
        conductorNumberedRank: 2,
        conductorNumberedPoolSize: 3,
      }),
    );
  });

  it("fails locked VIP CAS when vipMemberId was set concurrently", async () => {
    mocks.getConductorRecord.mockResolvedValue({
      id: "rec-1",
      conductorMemberId: "m-alice",
      lockedAt: new Date(),
      vipMemberId: null,
      noVip: 0,
    });
    mocks.dbUpdateReturning = [];

    await expect(
      rollNumberedForTrain({
        allianceId: "a1",
        date: "2026-11-24",
        role: "vip",
        seasonKey: "S1",
        drawRank: () => 2,
      }),
    ).rejects.toMatchObject({ details: { code: "NO_WHEEL_CANDIDATES" } });
  });
});