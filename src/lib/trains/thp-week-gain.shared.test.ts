import { describe, expect, it } from "vitest";

import {
  rankThpWeekGainBoard,
  rankThpWeekPctGainBoard,
  selectThpPctTopN,
  thpWeekGain,
  thpWeekPctGain,
  topThpGainCandidates,
} from "@/lib/trains/thp-week-gain.shared";

describe("thpWeekGain", () => {
  it("is the last in-week total minus the last total before the week", () => {
    expect(thpWeekGain({ lastInWeek: 1_500, lastBefore: 1_000 })).toBe(500);
  });

  it("is null when either snapshot is missing or unusable", () => {
    expect(thpWeekGain({ lastInWeek: 1_500 })).toBeNull();
    expect(thpWeekGain({ lastBefore: 1_000 })).toBeNull();
    expect(thpWeekGain(null)).toBeNull();
    expect(
      thpWeekGain({ lastInWeek: Number.NaN, lastBefore: 1_000 }),
    ).toBeNull();
  });

  it("keeps a flat or negative week as a real (non-positive) gain", () => {
    expect(thpWeekGain({ lastInWeek: 1_000, lastBefore: 1_000 })).toBe(0);
    expect(thpWeekGain({ lastInWeek: 900, lastBefore: 1_000 })).toBe(-100);
  });
});

describe("rankThpWeekGainBoard", () => {
  it("ranks by gain and omits members without both snapshots", () => {
    const board = rankThpWeekGainBoard([
      {
        memberId: "a",
        memberName: "Alpha",
        snapshots: { lastInWeek: 1_200, lastBefore: 1_000 },
      },
      {
        memberId: "b",
        memberName: "Bravo",
        snapshots: { lastInWeek: 2_000, lastBefore: 1_000 },
      },
      {
        memberId: "new",
        memberName: "New member",
        snapshots: { lastInWeek: 5_000 },
      },
      { memberId: "none", memberName: "No data", snapshots: null },
    ]);
    expect(board.map((row) => [row.memberId, row.thpWeekGain])).toEqual([
      ["b", 1_000],
      ["a", 200],
    ]);
  });
});

describe("topThpGainCandidates", () => {
  const entry = (memberId: string, memberName: string, gain: number) => ({
    memberId,
    memberName,
    snapshots: { lastInWeek: 1_000 + gain, lastBefore: 1_000 },
  });

  it("returns the single highest gainer", () => {
    const board = rankThpWeekGainBoard([
      entry("a", "Alpha", 100),
      entry("b", "Bravo", 300),
    ]);
    expect(topThpGainCandidates(board).map((row) => row.memberId)).toEqual([
      "b",
    ]);
  });

  it("returns every member tied at the top so the wheel can break the tie", () => {
    const board = rankThpWeekGainBoard([
      entry("a", "Alpha", 300),
      entry("b", "Bravo", 300),
      entry("c", "Charlie", 100),
    ]);
    expect(topThpGainCandidates(board).map((row) => row.memberId)).toEqual([
      "a",
      "b",
    ]);
  });

  it("returns nobody when the best gain is not positive", () => {
    expect(topThpGainCandidates([])).toEqual([]);
    expect(
      topThpGainCandidates(
        rankThpWeekGainBoard([entry("a", "Alpha", 0), entry("b", "Bravo", -5)]),
      ),
    ).toEqual([]);
  });
});

describe("thpWeekPctGain", () => {
  it("is the relative gain when the baseline is positive", () => {
    expect(thpWeekPctGain({ lastInWeek: 1_500, lastBefore: 1_000 })).toBe(0.5);
  });

  it("excludes a missing side, a non-positive baseline, and a non-positive gain", () => {
    expect(thpWeekPctGain({ lastInWeek: 1_500 })).toBeNull();
    expect(thpWeekPctGain({ lastInWeek: 100, lastBefore: 0 })).toBeNull();
    expect(thpWeekPctGain({ lastInWeek: 900, lastBefore: 1_000 })).toBeNull();
  });
});

describe("rankThpWeekPctGainBoard", () => {
  it("ranks by percentage, then absolute gain, and leaves non-growers off", () => {
    const board = rankThpWeekPctGainBoard([
      {
        memberId: "slow",
        memberName: "Slow",
        snapshots: { lastInWeek: 2_000, lastBefore: 1_000 },
      },
      {
        memberId: "fast",
        memberName: "Fast",
        snapshots: { lastInWeek: 300, lastBefore: 100 },
      },
      {
        memberId: "flat",
        memberName: "Flat",
        snapshots: { lastInWeek: 1_000, lastBefore: 1_000 },
      },
      {
        memberId: "new",
        memberName: "New",
        snapshots: { lastInWeek: 9_000, lastBefore: 0 },
      },
    ]);
    expect(board.map((row) => row.memberId)).toEqual(["fast", "slow"]);
    expect(board[0]?.thpWeekPctGain).toBe(2);
  });

  it("takes the top slice and drops the conductor and time off", () => {
    const board = rankThpWeekPctGainBoard([
      {
        memberId: "a",
        memberName: "A",
        snapshots: { lastInWeek: 400, lastBefore: 100 },
      },
      {
        memberId: "b",
        memberName: "B",
        snapshots: { lastInWeek: 300, lastBefore: 100 },
      },
      {
        memberId: "c",
        memberName: "C",
        snapshots: { lastInWeek: 200, lastBefore: 100 },
      },
    ]);
    const { available } = selectThpPctTopN({
      board,
      topN: 3,
      excludeMemberId: "a",
      awayMemberIds: new Set(["c"]),
    });
    expect(available.map((row) => row.memberId)).toEqual(["b"]);
  });
});
