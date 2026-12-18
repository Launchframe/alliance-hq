import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  seasonPhase: "season" as string | null,
  weekRole: null as string | null,
  weekStartsRead: [] as unknown[],
  reads: { alliances: 0, trainWeekSchedules: 0 },
}));

vi.mock("@/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db")>();
  const { schema } = actual;
  return {
    ...actual,
    getDb: () => ({
      select: () => ({
        from: (table: unknown) => {
          const rows =
            table === schema.alliances
              ? (state.reads.alliances++,
                [{ phase: state.seasonPhase }])
              : table === schema.trainWeekSchedules
                ? (state.reads.trainWeekSchedules++,
                  [{ weekRole: state.weekRole }])
                : [];
          return { where: () => ({ limit: async () => rows }) };
        },
      }),
    }),
  };
});

import {
  normalizeTrainSeasonPhase,
  normalizeTrainWeekRole,
  resolveRuleBranchesForDate,
} from "@/lib/trains/rules/resolve-context.server";

const constructionBranch = {
  kind: "week_role_branch",
  push: { kind: "thp_week_gain" },
  economy: { kind: "recognition" },
} as const;

describe("normalizers", () => {
  it("defaults unknown season phases to season", () => {
    expect(normalizeTrainSeasonPhase("off_season")).toBe("off_season");
    expect(normalizeTrainSeasonPhase("season")).toBe("season");
    expect(normalizeTrainSeasonPhase("bogus")).toBe("season");
    expect(normalizeTrainSeasonPhase(null)).toBe("season");
  });

  it("accepts only push and economy as week roles", () => {
    expect(normalizeTrainWeekRole("push")).toBe("push");
    expect(normalizeTrainWeekRole("economy")).toBe("economy");
    expect(normalizeTrainWeekRole("bogus")).toBeNull();
    expect(normalizeTrainWeekRole(undefined)).toBeNull();
  });
});

describe("resolveRuleBranchesForDate", () => {
  beforeEach(() => {
    state.seasonPhase = "season";
    state.weekRole = null;
    state.reads.alliances = 0;
    state.reads.trainWeekSchedules = 0;
  });

  it("does not touch the database for plain rules", async () => {
    const resolved = await resolveRuleBranchesForDate({
      allianceId: "a1",
      date: "2099-06-20",
      conductorRule: { kind: "donations_top" },
      vipRule: { kind: "donations_second" },
    });

    expect(resolved).toEqual({
      conductorRule: { kind: "donations_top" },
      vipRule: { kind: "donations_second" },
      conductorBranchUnresolved: false,
    });
    expect(state.reads).toEqual({ alliances: 0, trainWeekSchedules: 0 });
  });

  it("resolves a week-role branch from the previous week's stamped role", async () => {
    state.weekRole = "push";

    const resolved = await resolveRuleBranchesForDate({
      allianceId: "a1",
      date: "2099-06-20",
      conductorRule: constructionBranch,
      vipRule: null,
    });

    expect(resolved.conductorRule).toEqual({ kind: "thp_week_gain" });
    expect(resolved.conductorBranchUnresolved).toBe(false);
    expect(state.reads.trainWeekSchedules).toBe(1);
    expect(state.reads.alliances).toBe(0);
  });

  it("flags an unmarked previous week instead of guessing", async () => {
    state.weekRole = null;

    const resolved = await resolveRuleBranchesForDate({
      allianceId: "a1",
      date: "2099-06-20",
      conductorRule: constructionBranch,
      vipRule: null,
    });

    expect(resolved.conductorRule).toBeNull();
    expect(resolved.conductorBranchUnresolved).toBe(true);
  });

  it("treats a stored role outside push/economy as unmarked", async () => {
    state.weekRole = "mystery";

    const resolved = await resolveRuleBranchesForDate({
      allianceId: "a1",
      date: "2099-06-20",
      conductorRule: constructionBranch,
      vipRule: null,
    });

    expect(resolved.conductorBranchUnresolved).toBe(true);
  });

  it("resolves season-phase branches for conductor and VIP from the alliance phase", async () => {
    state.seasonPhase = "off_season";

    const resolved = await resolveRuleBranchesForDate({
      allianceId: "a1",
      date: "2099-06-20",
      conductorRule: {
        kind: "season_phase_branch",
        season: { kind: "recognition" },
        offSeason: { kind: "donations_top" },
      },
      vipRule: {
        kind: "season_phase_branch",
        season: null,
        offSeason: { kind: "donations_second" },
      },
    });

    expect(resolved.conductorRule).toEqual({ kind: "donations_top" });
    expect(resolved.vipRule).toEqual({ kind: "donations_second" });
    expect(resolved.conductorBranchUnresolved).toBe(false);
    expect(state.reads.alliances).toBe(1);
    expect(state.reads.trainWeekSchedules).toBe(0);
  });
});
